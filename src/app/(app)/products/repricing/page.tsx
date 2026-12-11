import Link from "next/link";
import { requirePerm } from "@/lib/auth";
import { db } from "@/lib/db";
import { mainImage } from "@/lib/images";
import { ua } from "@/lib/names";
import { promCommissions } from "@/lib/commission";
import { searchWords } from "@/lib/util";
import RepricingTable from "./RepricingTable";

type SP = Promise<{ q?: string; cat?: string; low?: string; prom?: string; page?: string; up?: string }>;

const roundUp = (v: number) => (v >= 100 ? Math.ceil(v / 10) * 10 : Math.ceil(v));

/**
 * Кандидати на підвищення ціни (лише пропозиція — ціну міняє власник):
 *  • ходовий: продано ≥ 5 шт за 90 роб. днів → +10%;
 *  • дешевий: ціна до 200 грн і є продажі → +10%, але не менше +10 грн;
 *  • низька маржа: < 25% (з комісією Prom) і є продажі → до 30%.
 * Береться найбільша з пропозицій, не більше +25% до поточної ціни. Без продажів за 90 днів — не підвищуємо.
 */
function raiseSuggestion(r: { price: number; cost: number; promPct: number | null; worst: number | null; sold: number }) {
  if (!(r.price > 0) || r.sold <= 0) return null;
  const why: string[] = [];
  let best = r.price;
  if (r.sold >= 5) {
    best = Math.max(best, r.price * 1.1);
    why.push(`ходовий (${r.sold} шт за 90 дн)`);
  }
  if (r.price < 200) {
    best = Math.max(best, r.price * 1.1, r.price + 10);
    why.push("дешевий, до 200 грн");
  }
  if (r.worst !== null && r.worst < 25 && r.cost > 0) {
    const k = 1 - 0.3 - (r.promPct ?? 0) / 100;
    if (k > 0) best = Math.max(best, r.cost / k);
    why.push(`маржа ${Math.round(r.worst)}%`);
  }
  if (!why.length) return null;
  const price = roundUp(Math.min(best, r.price * 1.25));
  return price > r.price ? { price, reason: why.join(" · ") } : null;
}
const PAGE = 100;

export default async function RepricingPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("costs");
  await requirePerm("products.edit");
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const low = Number(sp.low) || 0; // показати лише з маржею нижче X%
  const up = !!sp.up;
  const { salesByBase } = await import("@/lib/demand");
  const [products, cats, sales] = await Promise.all([
    db.product.findMany({
      where: { deletedAt: null, baseProductId: null, ...(q ? searchWords(q) : {}), ...(sp.cat ? { categoryName: sp.cat } : {}) },
      select: { id: true, name: true, nameTranslate: true, sku: true, images: true, price: true, cost: true, categoryName: true, stocks: { select: { qty: true } } },
      orderBy: { name: "asc" },
    }),
    db.product.findMany({ where: { deletedAt: null, categoryName: { not: null } }, distinct: ["categoryName"], select: { categoryName: true }, orderBy: { categoryName: "asc" } }),
    salesByBase(90),
  ]);
  const prom = (await promCommissions(products.map((p) => p.id))).byProduct;
  let rows = products.map((p) => {
    const pct = prom.get(p.id)?.pct ?? null;
    const m = p.price > 0 && p.cost > 0 ? ((p.price - p.cost) / p.price) * 100 : null;
    const mp = m !== null && pct ? ((p.price - p.cost - (p.price * pct) / 100) / p.price) * 100 : m;
    return {
      id: p.id,
      name: ua(p),
      sku: p.sku,
      image: mainImage(p.images),
      category: p.categoryName,
      stock: p.stocks.reduce((s, x) => s + x.qty, 0),
      price: p.price,
      cost: p.cost,
      promPct: pct,
      worst: mp, // гірша з двох маржа (з Prom, якщо є)
      sold: Math.round(sales.get(p.id)?.qty ?? 0),
    };
  });
  if (sp.prom) rows = rows.filter((r) => r.promPct);
  if (low) rows = rows.filter((r) => r.worst !== null && r.worst < low);
  if (low) rows.sort((a, b) => (a.worst ?? 0) - (b.worst ?? 0));
  let withSug = rows.map((r) => ({ ...r, suggest: up ? raiseSuggestion(r) : null }));
  if (up) {
    withSug = withSug.filter((r) => r.suggest);
    // спершу ті, що дають найбільше: продажі × приріст ціни
    withSug.sort((a, b) => b.sold * (b.suggest!.price - b.price) - a.sold * (a.suggest!.price - a.price));
  }
  const page = Math.max(1, Number(sp.page) || 1);
  const pages = Math.max(1, Math.ceil(withSug.length / PAGE));
  const shown = withSug.slice((page - 1) * PAGE, page * PAGE);
  // 90 робочих днів ≈ 4,2 місяця (≈ 21,5 робочих дня на місяць)
  const extraPerMonth = up ? withSug.reduce((s, r) => s + ((r.suggest!.price - r.price) * r.sold) / (90 / 21.5), 0) : 0;
  const qs = (p: number) => {
    const s = new URLSearchParams();
    if (q) s.set("q", q);
    if (sp.cat) s.set("cat", sp.cat);
    if (low) s.set("low", String(low));
    if (sp.prom) s.set("prom", "1");
    if (up) s.set("up", "1");
    s.set("page", String(p));
    return `?${s}`;
  };

  return (
    <>
      <h1>Переоцінка</h1>
      <p className="muted small">
        Маржа = (ціна − собівартість) / ціна. «Prom» — якщо продати через Prom, з комісією за категорією (
        <Link href="/settings/prom-commission">ставки</Link>). Впишіть нову ціну — маржа перерахується одразу; «Зберегти» передасть ціни в SalesDrive, а
        звідти — на сайт і Prom.
      </p>
      <form className="panel toolbar" style={{ flexWrap: "wrap" }}>
        <input name="q" defaultValue={q} placeholder="Назва, SKU…" style={{ minWidth: 220 }} />
        <select name="cat" defaultValue={sp.cat ?? ""}>
          <option value="">Усі категорії</option>
          {cats.map((c) => (
            <option key={c.categoryName} value={c.categoryName!}>
              {c.categoryName}
            </option>
          ))}
        </select>
        <select name="low" defaultValue={sp.low ?? ""}>
          <option value="">Будь-яка маржа</option>
          <option value="15">Маржа нижче 15%</option>
          <option value="25">Маржа нижче 25%</option>
          <option value="35">Маржа нижче 35%</option>
        </select>
        <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <input type="checkbox" name="prom" value="1" defaultChecked={!!sp.prom} /> лише з комісією Prom
        </label>
        <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }} title="Ходові (≥ 5 шт за 90 днів), дешеві до 200 грн і з маржею нижче 25% — з пропозицією нової ціни">
          <input type="checkbox" name="up" value="1" defaultChecked={up} /> кандидати на підвищення
        </label>
        <button className="btn">Показати</button>
        <span className="small muted">знайдено: {withSug.length}</span>
      </form>
      {up && (
        <p className="panel small" style={{ marginTop: 0 }}>
          <b>Кандидати на підвищення</b> — лише товари з продажами за 90 днів: ходові (≥ 5 шт) +10%; дешеві до 200 грн +10% (мінімум +10 грн); з маржею нижче 25% — до
          30%. Не більше ≈ +25% за раз (після заокруглення вгору до 10 грн може бути +26%). Товари без продажів тут не показуються — їх не підвищуємо. Якщо продажі збережуться, це приблизно{" "}
          <b>+{Math.round(extraPerMonth).toLocaleString("uk-UA")} грн</b> прибутку на місяць. Ціни міняються лише після «Зберегти».
        </p>
      )}
      <RepricingTable key={qs(page)} rows={shown} showSuggest={up} />
      {pages > 1 && (
        <div className="toolbar">
          {page > 1 && (
            <Link className="btn sm" href={qs(page - 1)}>
              ← Назад
            </Link>
          )}
          <span className="small">
            Сторінка {page} з {pages}
          </span>
          {page < pages && (
            <Link className="btn sm" href={qs(page + 1)}>
              Далі →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
