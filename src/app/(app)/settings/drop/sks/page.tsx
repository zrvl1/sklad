import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { money } from "@/lib/util";
import { getRates } from "@/lib/currency";
import { priceFromRrp } from "@/lib/supplierFeed";
import { dropCfg, extraItems, inCats, supplierCats } from "@/lib/drop";
import { saveDropSks } from "../actions";

export default async function DropSksPage({ searchParams }: { searchParams: Promise<{ msg?: string; q?: string }> }) {
  await requirePerm("settings");
  const sp = await searchParams;
  const [cfg, suppliers, rates] = await Promise.all([
    dropCfg(),
    db.supplier.findMany({ where: { feedUrl: { not: null } }, select: { id: true, name: true, feedPriceType: true }, orderBy: { name: "asc" } }),
    getRates(),
  ]);
  const x = cfg.extra;
  const supId = x.supplierId ?? suppliers.find((s) => /sks/i.test(s.name))?.id ?? null;
  const cats = supId ? await supplierCats(supId) : [];
  const items = await extraItems({ ...x, supplierId: supId }, rates);
  const low = supId && x.cats.length
    ? await db.supplierItem.count({ where: { supplierId: supId, available: true, qty: { lt: x.minQty } } })
    : 0;
  const q = (sp.q ?? "").toLowerCase();
  const shownCats = q ? cats.filter((c) => c.path.toLowerCase().includes(q)) : cats.filter((c) => c.depth <= 1 || inCats(c.path, x.cats));
  const sample = [...items].sort((a, b) => a.price - b.price).filter((_, k, arr) => k % Math.max(1, Math.floor(arr.length / 15)) === 0).slice(0, 15);
  const hidden = (
    <>
      <input type="hidden" name="supplierId" value={supId ?? ""} />
      <input type="hidden" name="tiers" value={x.tiers} />
      <input type="hidden" name="fixed" value={x.fixed} />
      <input type="hidden" name="roundTo" value={x.roundTo} />
      <input type="hidden" name="minQty" value={x.minQty} />
      <input type="hidden" name="minPrice" value={x.minPrice} />
      <input type="hidden" name="footerUa" value={x.footerUa} />
      <input type="hidden" name="footerRu" value={x.footerRu} />
    </>
  );
  return (
    <>
      <p>
        <Link href="/settings/drop">← Дроп-сайт</Link>
      </p>
      <h1>Дроп-сайт: другий постачальник (SKS)</h1>
      {sp.msg && <div className="msg">{sp.msg}</div>}
      <p className="muted small">
        Товари SKS ідуть у той самий YML дроп-сайту, що й TATA (id з префіксом «S»). SKS не відправляє клієнтам — товар їде до вас, тому в описі інший текст
        доставки: «відправка через 2–3 робочі дні». Ціна = закупівля × курс × (1 + націнка за діапазоном) + доставка до вас, округлено вгору. На Crane-Moto й
        Prom це не впливає.
      </p>

      <div className="stats">
        <div className="stat">
          Товарів SKS на сайті<b>{items.length}</b>
        </div>
        <div className="stat">
          Вибрано категорій<b>{x.cats.length}</b>
        </div>
        <div className="stat">
          Відсіяно (менше {x.minQty} шт)<b>{low}</b>
        </div>
      </div>

      <form action={saveDropSks} className="panel">
        <h2 style={{ marginTop: 0 }}>Ціни й умови</h2>
        <div className="grid2">
          <label>
            Постачальник
            <select name="supplierId" defaultValue={supId ?? ""}>
              <option value="">— вимкнено —</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.feedPriceType === "cost" ? "у фіді закупівля" : "у фіді РРЦ"})
                </option>
              ))}
            </select>
          </label>
          <label>
            Націнка за діапазонами закупівлі (грн:%)
            <input name="tiers" defaultValue={x.tiers} placeholder="200:70, 800:40, *:25" />
          </label>
          <label>
            Доставка до вас, грн на товар
            <input name="fixed" defaultValue={x.fixed} inputMode="decimal" />
          </label>
          <label>
            Округлення вгору, грн
            <input name="roundTo" defaultValue={x.roundTo} inputMode="numeric" />
          </label>
          <label>
            Не виставляти, якщо в SKS менше, шт
            <input name="minQty" defaultValue={x.minQty} inputMode="numeric" />
          </label>
          <label>
            Не показувати дешевше, грн
            <input name="minPrice" defaultValue={x.minPrice} inputMode="decimal" />
          </label>
        </div>
        <p className="small muted">
          «200:70, 800:40, *:25» означає: закупівля до 200 грн — +70%, до 800 грн — +40%, дорожче — +25%. Якщо почати зі знака «$» («$ 1:100, 5:70, *:25») — межі в доларах, як у кабінеті SKS. Курс USD: {rates.USD ?? "—"}.
        </p>
        <label>
          Текст у кінці опису товарів SKS (UA)
          <textarea name="footerUa" rows={6} defaultValue={x.footerUa} style={{ width: "100%" }} />
        </label>
        <label>
          Те саме RU
          <textarea name="footerRu" rows={4} defaultValue={x.footerRu} style={{ width: "100%" }} />
        </label>
        <button className="btn primary">Зберегти</button>
      </form>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Категорії SKS</h2>
        <form className="toolbar" method="get">
          <input name="q" defaultValue={sp.q ?? ""} placeholder="пошук категорії: мотоблок, скутер, ланцюг…" style={{ width: 320 }} />
          <button className="btn sm">Знайти</button>
          {sp.q && (
            <Link className="btn sm" href="/settings/drop/sks">
              Скинути
            </Link>
          )}
        </form>
        <form action={saveDropSks}>
          <input type="hidden" name="catsForm" value="1" />
          {hidden}
          {x.cats
            .filter((c) => !shownCats.some((s) => s.path === c))
            .map((c) => (
              <input key={c} type="hidden" name="cat" value={c} />
            ))}
          <table className="small">
            <thead>
              <tr>
                <th></th>
                <th>Категорія</th>
                <th className="num">Усього</th>
                <th className="num">В наявності</th>
              </tr>
            </thead>
            <tbody>
              {shownCats.map((c) => (
                <tr key={c.path}>
                  <td>
                    <input type="checkbox" name="cat" value={c.path} defaultChecked={x.cats.includes(c.path)} />
                  </td>
                  <td style={{ paddingLeft: 8 + c.depth * 16 }}>
                    {inCats(c.path, x.cats) && !x.cats.includes(c.path) ? "✓ " : ""}
                    {c.path.split(" › ").pop()}
                  </td>
                  <td className="num">{c.total}</td>
                  <td className="num">{c.avail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">Галочка включає й підкатегорії. Показано 1–2 рівні й вибрані — глибші через пошук.</p>
          <button className="btn primary">Зберегти категорії</button>
        </form>
      </div>

      {sample.length > 0 && (
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Приклад цін</h2>
          <table className="small">
            <thead>
              <tr>
                <th>Товар</th>
                <th className="num">В SKS, шт</th>
                <th className="num">Закупівля</th>
                <th className="num">На сайті</th>
                <th className="num">Націнка</th>
              </tr>
            </thead>
            <tbody>
              {sample.map((i) => {
                const cost = priceFromRrp(i.price, i.currency, rates, 1) ?? 0;
                return (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    <td className="num">{i.qty ?? "—"}</td>
                    <td className="num">
                      {i.price} {i.currency} · {money(cost)}
                    </td>
                    <td className="num">
                      <b>{money(i.sale ?? 0)}</b>
                    </td>
                    <td className="num">{cost ? Math.round(((i.sale ?? 0) / cost - 1) * 100) + "%" : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
