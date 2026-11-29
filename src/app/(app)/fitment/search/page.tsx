import Link from "next/link";
import { db } from "@/lib/db";
import { can, requirePerm } from "@/lib/auth";
import { getRates } from "@/lib/currency";
import { ua } from "@/lib/names";
import { money } from "@/lib/util";

// «428x15» → ["428","15"]: параметри в постачальників записані по-різному (428-15T, 428*15, 428×15)
const tokensOf = (q: string) =>
  q
    .toLowerCase()
    .split(/[\s,;/×хx*\-–]+/)
    .map((t) => t.replace(/[^\p{L}\p{N}.]/gu, ""))
    .filter((t) => t.length >= 2 || /^\d+$/.test(t));

// Пошук деталі за параметрами в усіх фідах постачальників і в нашому каталозі — де дешевше
export default async function FitmentSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; av?: string }> }) {
  const user = await requirePerm("products.edit");
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const tokens = tokensOf(q).slice(0, 8);
  const onlyAv = sp.av === "1";

  const [items, ours, rates] = tokens.length
    ? await Promise.all([
        db.supplierItem.findMany({
          where: {
            ...(onlyAv ? { available: true } : {}),
            AND: tokens.map((t) => ({
              OR: [
                { name: { contains: t, mode: "insensitive" as const } },
                { code: { contains: t, mode: "insensitive" as const } },
                { article: { contains: t, mode: "insensitive" as const } },
              ],
            })),
          },
          include: { supplier: { select: { id: true, name: true } } },
          take: 300,
        }),
        db.product.findMany({
          where: {
            deletedAt: null,
            AND: tokens.map((t) => ({
              OR: [
                { name: { contains: t, mode: "insensitive" as const } },
                { nameTranslate: { contains: t, mode: "insensitive" as const } },
                { sku: { contains: t, mode: "insensitive" as const } },
              ],
            })),
          },
          include: { stocks: true },
          take: 50,
        }),
        getRates(),
      ])
    : [[], [], {} as Record<string, number>];

  const uah = (p: number, cur: string) => (cur === "UAH" ? p : p * (rates[cur] ?? 0));
  const sorted = items
    .map((i) => ({ ...i, uah: uah(i.price, i.currency) }))
    .sort((a, b) => Number(b.available) - Number(a.available) || a.uah - b.uah)
    .slice(0, 100);
  const showCost = can(user, "costs");

  return (
    <>
      <div className="toolbar">
        <Link href="/fitment">← Моделі</Link>
        <h1 style={{ margin: 0 }}>Пошук деталі в постачальників</h1>
      </div>
      <form className="row" style={{ marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Зірка 428x15, Колодки Lifan KP200, D8TC…" style={{ minWidth: 320 }} autoFocus />
        <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <input type="checkbox" name="av" value="1" defaultChecked={onlyAv} /> лише в наявності
        </label>
        <button className="btn primary">Знайти</button>
      </form>
      <p className="small muted">
        Шукає всі слова й числа з запиту (428x15 = «428» і «15») у назвах і кодах товарів усіх постачальників. Ціни у валюті перераховано в гривні за поточним
        курсом. Ціна у фіді може бути роздрібною (РРЦ), а не закупівельною — дивіться налаштування постачальника.
      </p>

      {q && (
        <>
          <h3>У постачальників ({items.length >= 300 ? "300+" : items.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Постачальник</th>
                <th>Код</th>
                <th>Назва</th>
                <th style={{ textAlign: "right" }}>Ціна у фіді</th>
                <th style={{ textAlign: "right" }}>≈ грн</th>
                <th>Наявність</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((i) => (
                <tr key={i.id}>
                  <td className="small">
                    <Link href={`/suppliers/${i.supplier.id}?q=${encodeURIComponent(i.code)}`}>{i.supplier.name}</Link>
                  </td>
                  <td className="small">{i.code}</td>
                  <td className="small">
                    {i.name}
                    {i.category && <div className="muted">{i.category}</div>}
                  </td>
                  <td className="small" style={{ textAlign: "right" }}>
                    {money(i.price)} {i.currency}
                  </td>
                  <td style={{ textAlign: "right" }}>{money(i.uah)}</td>
                  <td>{i.available ? <span className="badge ok">є</span> : <span className="badge">немає</span>}</td>
                </tr>
              ))}
              {!sorted.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    Нічого не знайдено. Спробуйте коротше: лише тип і параметри («Зірка 428 15»).
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <h3 style={{ marginTop: 20 }}>У нашому каталозі ({ours.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Товар</th>
                <th>Артикул</th>
                <th style={{ textAlign: "right" }}>Ціна</th>
                {showCost && <th style={{ textAlign: "right" }}>Собівартість</th>}
                <th style={{ textAlign: "right" }}>Залишок</th>
              </tr>
            </thead>
            <tbody>
              {ours.map((p) => (
                <tr key={p.id}>
                  <td className="small">
                    <Link href={`/products/${p.id}`}>{ua(p)}</Link>
                  </td>
                  <td className="small">{p.sku ?? "—"}</td>
                  <td style={{ textAlign: "right" }}>{money(p.price)}</td>
                  {showCost && <td style={{ textAlign: "right" }}>{money(p.cost)}</td>}
                  <td style={{ textAlign: "right" }}>{p.stocks.reduce((s, x) => s + x.qty, 0)}</td>
                </tr>
              ))}
              {!ours.length && (
                <tr>
                  <td colSpan={showCost ? 5 : 4} className="muted">
                    У нас такого ще немає.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
