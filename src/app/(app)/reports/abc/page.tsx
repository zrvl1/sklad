import Link from "next/link";
import { Fragment } from "react";
import { requirePerm } from "@/lib/auth";
import { abcRows, type AbcRow } from "@/lib/demand";
import { ua } from "@/lib/names";
import { mainImage } from "@/lib/images";
import { money } from "@/lib/util";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type SP = Promise<{ days?: string; cls?: string; stock?: string; sort?: string; dir?: string; q?: string; cover?: string; fit?: string; cat?: string }>;
const COLORS: Record<string, string> = { A: "#e5f4e4", B: "#f9eeda", C: "#f0efec" };

const SORTS = {
  cat: "Категорія, далі продано шт",
  profit: "Прибуток",
  qty: "Продано, шт",
  revenue: "Виручка",
  stock: "Залишок",
  days: "Вистачить на, днів",
  need: "Дозамовити, грн",
  value: "На складі, грн",
  name: "Назва",
} as const;
type SortKey = keyof typeof SORTS;

const STOCKS = { "": "Будь-який залишок", "0": "Залишок 0", le1: "Залишок 0–1", has: "Є на складі", short: "Не вистачить на N днів" } as const;
type StockKey = keyof typeof STOCKS;

// ABC-аналіз: які товари дають прибуток, а які лише займають гроші на полиці
export default async function AbcPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("reports");
  const sp = await searchParams;
  const days = [30, 90, 180, 365].includes(Number(sp.days)) ? Number(sp.days) : 90;
  const cls = sp.cls === "A" || sp.cls === "B" || sp.cls === "C" || sp.cls === "dead" ? sp.cls : "";
  const stockF: StockKey = (sp.stock && sp.stock in STOCKS ? sp.stock : "") as StockKey;
  const sort: SortKey = (sp.sort && sp.sort in SORTS ? sp.sort : cls === "dead" ? "value" : "profit") as SortKey;
  const dir = sp.dir === "asc" ? "asc" : "desc";
  const text = (sp.q ?? "").trim().toLowerCase();
  const cover = Math.min(Math.max(Number(sp.cover) || 30, 7), 180);

  const fit = sp.fit === "none" || sp.fit === "has" ? sp.fit : "";
  const cat = (sp.cat ?? "").trim();
  const catOf = (r: AbcRow) => r.categoryName?.trim() || "Без категорії";
  const [rows, linked] = await Promise.all([
    abcRows(days),
    fit ? db.vehiclePart.findMany({ where: { productId: { not: null } }, select: { product: { select: { id: true, baseProductId: true } } } }) : Promise.resolve([]),
  ]);
  const fitIds = new Set(linked.flatMap((l) => (l.product ? [l.product.baseProductId ?? l.product.id] : [])));
  const sum = (c: string) => {
    const r = rows.filter((x) => x.cls === c);
    return { n: r.length, profit: r.reduce((s, x) => s + x.profit, 0), stockValue: r.reduce((s, x) => s + x.stockValue, 0) };
  };
  const dead = rows.filter((x) => x.qty === 0 && x.stock > 0);
  const deadValue = dead.reduce((s, x) => s + x.stockValue, 0);

  // темп продажів (шт/день за робочі дні), на скільки днів вистачить залишку і скільки дозамовити на N днів
  const calc = (r: AbcRow) => {
    const rate = r.qty / days;
    const left = rate > 0 ? r.stock / rate : Infinity;
    const needQty = rate > 0 ? Math.max(0, Math.ceil(rate * cover) - Math.max(0, r.stock)) : 0;
    return { rate, left, needQty, needSum: needQty * (r.cost || 0) };
  };
  const out0 = rows.filter((x) => x.qty > 0 && x.stock <= 0);

  let list = cls === "dead" ? dead : cls ? rows.filter((x) => x.cls === cls) : rows;
  if (stockF === "0") list = list.filter((x) => x.stock <= 0);
  else if (stockF === "le1") list = list.filter((x) => x.stock <= 1);
  else if (stockF === "has") list = list.filter((x) => x.stock > 0);
  else if (stockF === "short") list = list.filter((x) => calc(x).needQty > 0);
  if (fit === "none") list = list.filter((x) => !fitIds.has(x.id));
  else if (fit === "has") list = list.filter((x) => fitIds.has(x.id));
  if (text) list = list.filter((x) => `${x.name} ${x.nameTranslate ?? ""} ${x.sku ?? ""}`.toLowerCase().includes(text));
  // категорії для фільтра — з урахуванням інших фільтрів, крім самої категорії
  const catCounts = new Map<string, number>();
  for (const x of list) catCounts.set(catOf(x), (catCounts.get(catOf(x)) ?? 0) + 1);
  const catOptions = [...catCounts.entries()].sort((a, b) => a[0].localeCompare(b[0], "uk"));
  if (cat) list = list.filter((x) => catOf(x) === cat);

  const key = (r: AbcRow): number | string => {
    const c = calc(r);
    switch (sort) {
      case "qty":
        return r.qty;
      case "revenue":
        return r.revenue;
      case "stock":
        return r.stock;
      case "days":
        return c.left === Infinity ? 1e9 : c.left;
      case "need":
        return c.needSum;
      case "value":
        return r.stockValue;
      case "name":
        return ua(r).toLowerCase();
      default:
        return r.profit;
    }
  };
  list = [...list].sort((a, b) => {
    // за категорією (А→Я), усередині — що більше продається, то вище
    if (sort === "cat") return catOf(a).localeCompare(catOf(b), "uk") * (dir === "asc" ? -1 : 1) || b.qty - a.qty || calc(b).needSum - calc(a).needSum;
    const ka = key(a),
      kb = key(b);
    const d = typeof ka === "string" ? ka.localeCompare(String(kb), "uk") : ka - (kb as number);
    return (dir === "asc" ? d : -d) || b.profit - a.profit;
  });

  const tot = list.reduce(
    (s, r) => {
      const c = calc(r);
      return { qty: s.qty + r.qty, profit: s.profit + r.profit, revenue: s.revenue + r.revenue, value: s.value + r.stockValue, need: s.need + c.needSum, needN: s.needN + (c.needQty > 0 ? 1 : 0) };
    },
    { qty: 0, profit: 0, revenue: 0, value: 0, need: 0, needN: 0 }
  );

  // підсумки по категоріях для заголовків груп
  const catTot = new Map<string, { n: number; qty: number; needN: number; need: number }>();
  for (const r of list) {
    const c = calc(r);
    const t = catTot.get(catOf(r)) ?? { n: 0, qty: 0, needN: 0, need: 0 };
    t.n++;
    t.qty += r.qty;
    if (c.needQty > 0) {
      t.needN++;
      t.need += c.needSum;
    }
    catTot.set(catOf(r), t);
  }
  const shown = list.slice(0, sort === "cat" ? 2000 : 500);

  const base = { days: String(days), ...(cls ? { cls } : {}) };
  const keep = { ...(stockF ? { stock: stockF } : {}), ...(sp.sort ? { sort } : {}), ...(sp.dir ? { dir } : {}), ...(text ? { q: sp.q ?? "" } : {}), ...(sp.cover ? { cover: String(cover) } : {}), ...(fit ? { fit } : {}), ...(cat ? { cat } : {}) };
  const href = (o: Record<string, string>) => `/reports/abc?${new URLSearchParams({ ...base, ...keep, ...o })}`;
  const sortLink = (k: SortKey) => href({ sort: k, dir: sort === k && dir === "desc" ? "asc" : "desc" });
  const arrow = (k: SortKey) => (sort === k ? (dir === "desc" ? " ↓" : " ↑") : "");

  return (
    <>
      <h1>ABC-аналіз</h1>
      <p className="muted small">
        За валовим прибутком (ціна продажу − собівартість у заявці SalesDrive, без комісій і реклами) за {days} робочих днів (перерви в
        продажах пропускаються). A — товари, що дають перші 80% прибутку, B — наступні 15%, C — решта й товари без продажів. Продажі
        карток-комплектів зараховано основному товару.
      </p>
      <div className="toolbar">
        {[30, 90, 180, 365].map((d) => (
          <Link key={d} className={`btn sm ${d === days ? "primary" : ""}`} href={`/reports/abc?${new URLSearchParams({ ...keep, days: String(d), ...(cls ? { cls } : {}) })}`}>
            {d} днів
          </Link>
        ))}
      </div>
      <div className="stats">
        {(["A", "B", "C"] as const).map((c) => {
          const s = sum(c);
          return (
            <Link key={c} className="stat" href={`/reports/abc?days=${days}&cls=${c}`} style={{ background: COLORS[c] }}>
              Клас {c}
              <b>{s.n} тов.</b>
              <span className="muted small">
                прибуток {money(s.profit)} · на складі {money(s.stockValue)}
              </span>
            </Link>
          );
        })}
        <Link className="stat" href={`/reports/abc?days=${days}&cls=dead`}>
          Без продажів, але є на складі
          <b>{dead.length} тов.</b>
          <span className="muted small">заморожено {money(deadValue)}</span>
        </Link>
        <Link className="stat" href={`/reports/abc?days=${days}&stock=0&sort=qty`} style={{ background: "#fde8e8" }}>
          Продавались, а залишок 0
          <b>{out0.length} тов.</b>
          <span className="muted small">прибуток за період {money(out0.reduce((s, x) => s + x.profit, 0))}</span>
        </Link>
      </div>
      <p className="small">
        Що робити: <b>A</b> — завжди в наявності, мінімальний залишок, реклама в першу чергу. <b>B</b> — тримати 1–2 шт. <b>C</b> — не
        дозамовляти без потреби. <b>Без продажів</b> — знижка, відео, реклама або розпродаж, щоб звільнити гроші.
      </p>
      <div className="toolbar">
        <Link className={`btn sm ${cls === "" ? "primary" : ""}`} href={`/reports/abc?${new URLSearchParams({ days: String(days), ...keep })}`}>
          Усі
        </Link>
        {(["A", "B", "C", "dead"] as const).map((c) => (
          <Link key={c} className={`btn sm ${cls === c ? "primary" : ""}`} href={`/reports/abc?${new URLSearchParams({ days: String(days), cls: c, ...keep })}`}>
            {c === "dead" ? "Без продажів" : `Клас ${c}`}
          </Link>
        ))}
      </div>
      <form method="get" action="/reports/abc" className="toolbar" style={{ flexWrap: "wrap", gap: 8, alignItems: "end" }}>
        <input type="hidden" name="days" value={days} />
        {cls ? <input type="hidden" name="cls" value={cls} /> : null}
        <label className="small">
          Пошук
          <br />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="назва або артикул" style={{ width: 200 }} />
        </label>
        <label className="small">
          Залишок
          <br />
          <select name="stock" defaultValue={stockF}>
            {(Object.keys(STOCKS) as StockKey[]).map((k) => (
              <option key={k} value={k}>
                {STOCKS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          Сумісність
          <br />
          <select name="fit" defaultValue={fit}>
            <option value="">Будь-яка</option>
            <option value="none">Ще не прив&apos;язано до моделей</option>
            <option value="has">Є в базі сумісності</option>
          </select>
        </label>
        <label className="small">
          Категорія
          <br />
          <select name="cat" defaultValue={cat} style={{ maxWidth: 240 }}>
            <option value="">Усі категорії</option>
            {cat && !catCounts.has(cat) ? <option value={cat}>{cat}</option> : null}
            {catOptions.map(([c, n]) => (
              <option key={c} value={c}>
                {c} ({n})
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          Сортувати
          <br />
          <select name="sort" defaultValue={sort}>
            {(Object.keys(SORTS) as SortKey[]).map((k) => (
              <option key={k} value={k}>
                {SORTS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          Порядок
          <br />
          <select name="dir" defaultValue={dir}>
            <option value="desc">Від більшого</option>
            <option value="asc">Від меншого</option>
          </select>
        </label>
        <label className="small">
          Запас на, днів
          <br />
          <input name="cover" type="number" min={7} max={180} defaultValue={cover} style={{ width: 70 }} />
        </label>
        <button className="btn sm primary">Показати</button>
        <Link className="btn sm" href={`/reports/abc?days=${days}${cls ? `&cls=${cls}` : ""}`}>
          Скинути
        </Link>
      </form>
      <p className="small">
        Показано <b>{list.length}</b> тов. · продано {tot.qty} шт · виручка {money(tot.revenue)} · прибуток {money(tot.profit)} · на складі{" "}
        {money(tot.value)}
        {tot.needN > 0 ? (
          <>
            {" "}
            · <b>щоб вистачило на {cover} днів, дозамовити {tot.needN} тов. на {money(tot.need)}</b> (за собівартістю)
          </>
        ) : null}
      </p>
      <table>
        <thead>
          <tr>
            <th>Клас</th>
            <th style={{ width: 56 }}>Фото</th>
            <th>
              <Link href={sortLink("name")}>Товар{arrow("name")}</Link>
            </th>
            <th className="num">
              <Link href={sortLink("qty")}>Продано, шт{arrow("qty")}</Link>
            </th>
            <th className="num">
              <Link href={sortLink("revenue")}>Виручка{arrow("revenue")}</Link>
            </th>
            <th className="num">
              <Link href={sortLink("profit")}>Прибуток{arrow("profit")}</Link>
            </th>
            <th className="num">Частка / накопич.</th>
            <th className="num">
              <Link href={sortLink("stock")}>Залишок{arrow("stock")}</Link>
            </th>
            <th className="num">
              <Link href={sortLink("days")}>Вистачить на, днів{arrow("days")}</Link>
            </th>
            <th className="num">
              <Link href={sortLink("need")}>
                Дозамовити на {cover} дн.{arrow("need")}
              </Link>
            </th>
            <th className="num">
              <Link href={sortLink("value")}>На складі, грн{arrow("value")}</Link>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => {
            const img = mainImage(r.images);
            const c = calc(r);
            const groupStart = sort === "cat" && (i === 0 || catOf(shown[i - 1]) !== catOf(r));
            const gt = catTot.get(catOf(r));
            return (
              <Fragment key={r.id}>
              {groupStart && gt ? (
                <tr>
                  <td colSpan={11} style={{ background: "#eef2f7", fontWeight: 600 }}>
                    <Link href={href({ cat: catOf(r) })}>{catOf(r)}</Link>
                    <span className="muted small" style={{ fontWeight: 400 }}>
                      {" "}
                      · {gt.n} тов. · продано {gt.qty} шт
                      {gt.needN > 0 ? ` · дозамовити ${gt.needN} тов. на ${money(gt.need)}` : ""}
                    </span>
                  </td>
                </tr>
              ) : null}
              <tr>
                <td style={{ background: COLORS[r.cls], textAlign: "center" }}>
                  <b>{r.cls}</b>
                </td>
                <td>{img ? <img src={img} alt="" loading="lazy" style={{ width: 40, height: 40, objectFit: "contain", background: "#fff", borderRadius: 6 }} /> : null}</td>
                <td>
                  <Link href={`/products/${r.id}`}>{ua(r)}</Link>
                  <div className="muted small">
                    {r.sku}
                    {sort !== "cat" && r.categoryName ? ` · ${r.categoryName}` : ""}
                  </div>
                </td>
                <td className="num">{r.qty}</td>
                <td className="num">{money(r.revenue)}</td>
                <td className="num">{money(r.profit)}</td>
                <td className="num">
                  {r.share.toFixed(1)}% / {Math.min(100, r.cum).toFixed(0)}%
                </td>
                <td className="num" style={r.stock <= 0 && r.qty > 0 ? { color: "#c0392b", fontWeight: 600 } : undefined}>
                  {r.stock}
                </td>
                <td className="num">{c.left === Infinity ? "—" : Math.floor(c.left)}</td>
                <td className="num">
                  {c.needQty > 0 ? (
                    <>
                      {c.needQty} шт
                      <div className="muted small">{money(c.needSum)}</div>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="num">{money(r.stockValue)}</td>
              </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {list.length > shown.length ? <p className="muted small">Показано перші {shown.length} із {list.length}.</p> : null}
    </>
  );
}
