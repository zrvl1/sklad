import Link from "next/link";
import { requirePerm } from "@/lib/auth";
import { money } from "@/lib/util";
import { importRows, SEASONS, type Season } from "@/lib/importReport";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ q?: string; season?: string; days?: string; min?: string; ref?: string }> }) {
  await requirePerm("reports");
  await requirePerm("costs");
  const sp = await searchParams;
  const season = (sp.season && sp.season in SEASONS ? sp.season : "all") as Season;
  const days = Math.min(730, Math.max(30, Number(sp.days) || 365));
  const min = Math.max(1, Number(sp.min) || 3);
  const maxRef = Math.min(100, Math.max(0, Number(sp.ref) || 20));
  const all = await importRows({ days, season, q: sp.q ?? "" });
  const rows = all.filter((r) => r.sold >= min && r.refusePct <= maxRef);
  const gain = rows.reduce((t, r) => t + r.gainAt55, 0);
  const n0 = (v: number) => Math.round(v).toLocaleString("uk-UA");
  return (
    <>
      <h1>Кандидати на прямий імпорт</h1>
      <p className="muted small">
        Товари, що стабільно продаються (статус «Продаж»), з маржею, відмовами (лише відправлені — з ТТН) і продажами по сезонах. «+ при 55%» — скільки
        валового прибутку додалося б за цей період, якби закупівля була напряму з Китаю й маржа сягнула ~55% (як у партіях по 100–200 шт.). Перерва в роботі
        1.09–20.11.2026 не рахується.
      </p>
      <form className="toolbar" method="get" style={{ flexWrap: "wrap" }}>
        <input name="q" defaultValue={sp.q ?? ""} placeholder="фільтр: мотоблок, зірка, трос, колодки…" style={{ width: 260 }} />
        <select name="season" defaultValue={season}>
          {Object.entries(SEASONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.name}
            </option>
          ))}
        </select>
        <select name="days" defaultValue={String(days)}>
          <option value="180">за 180 робочих днів</option>
          <option value="365">за рік</option>
          <option value="730">за 2 роки</option>
        </select>
        <label className="small">
          продано від <input name="min" defaultValue={min} style={{ width: 50 }} /> шт
        </label>
        <label className="small">
          відмов до <input name="ref" defaultValue={maxRef} style={{ width: 50 }} /> %
        </label>
        <button className="btn sm primary">Показати</button>
      </form>
      <div className="stats">
        <div className="stat">
          Товарів<b>{rows.length}</b>
        </div>
        <div className="stat">
          Продано, шт<b>{n0(rows.reduce((t, r) => t + r.sold, 0))}</b>
        </div>
        <div className="stat">
          Виручка<b>{money(rows.reduce((t, r) => t + r.revenue, 0))}</b>
        </div>
        <div className="stat">
          + прибутку при маржі 55%<b>{money(gain)}</b>
        </div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="small">
          <thead>
            <tr>
              <th>Товар</th>
              <th>Постачальник</th>
              <th className="num">Продано</th>
              <th className="num">Відмов</th>
              <th className="num">Сер. ціна</th>
              <th className="num">Сер. закупівля</th>
              <th className="num">Маржа</th>
              <th className="num" title="Продано шт по сезонах за період (весна/літо/осінь/зима)">
                В / Л / О / З
              </th>
              <th className="num">Залишок</th>
              <th className="num">+ при 55%</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/products/${r.id}`}>{r.name}</Link>
                  <div className="muted">{r.category.split(" › ").slice(-2).join(" › ")}</div>
                </td>
                <td className="muted">{r.supplier}</td>
                <td className="num">
                  <b>{n0(r.sold)}</b>
                </td>
                <td className="num" style={{ color: r.refusePct >= 15 ? "#dc2626" : undefined }}>
                  {Math.round(r.refusePct)}%
                </td>
                <td className="num">{money(r.avgPrice)}</td>
                <td className="num">{money(r.avgCost)}</td>
                <td className="num" style={{ color: r.marginPct < 30 ? "#b45309" : undefined }}>
                  {Math.round(r.marginPct)}%
                </td>
                <td className="num muted">
                  {n0(r.bySeason.spring)} / {n0(r.bySeason.summer)} / {n0(r.bySeason.autumn)} / {n0(r.bySeason.winter)}
                </td>
                <td className="num">{n0(r.stock)}</td>
                <td className="num">
                  <b>{money(r.gainAt55)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Як обирати для імпорту: продається регулярно, відмов менше 10–15%, легке й компактне (доставка з Китаю за кг), без плутанини у варіантах. Спершу
        зразки авіа по 1 шт, потім партія 100–200 шт на позицію. Для осіннього сезону мотоблоків замовляйте в червні–липні, для весняного — у грудні–січні.
      </p>
    </>
  );
}
