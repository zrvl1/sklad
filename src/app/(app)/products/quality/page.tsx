import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";
import { verifiedFits } from "@/lib/fitsText";
import { cardIssues, ISSUE_GROUPS, type Issue } from "@/lib/cardQuality";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SP = Promise<{ g?: string; q?: string; page?: string; top?: string }>;
const PAGE = 100;

// Якість карток: що покращити в назвах, описах, фото, характеристиках — під Google/Facebook/TikTok, SEO й AI-пошук
export default async function QualityPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const g = sp.g && ISSUE_GROUPS[sp.g] ? sp.g : "";
  const q = (sp.q ?? "").trim().toLowerCase();
  const onlyTop = sp.top === "1";
  const ps = await db.product.findMany({
    where: { deletedAt: null, draft: false },
    select: {
      id: true, baseProductId: true, kitQty: true, sku: true, name: true, nameTranslate: true, description: true, descriptionTranslate: true,
      keywords: true, keywordsUa: true, manufacturer: true, categoryName: true, price: true, images: true, partType: true, params: true,
      stocks: { select: { qty: true } },
    },
  });
  const { salesByBase } = await import("@/lib/demand");
  const [sales, fits] = await Promise.all([salesByBase(90), verifiedFits(ps)]);
  const byId = new Map(ps.map((p) => [p.id, p]));
  // однакові описи в межах групи карток
  const descKey = (p: (typeof ps)[number]) => (p.descriptionTranslate ?? "").replace(/\s+/g, " ").trim();
  const groupDesc = new Map<number, Map<string, number>>();
  for (const p of ps) {
    const b = p.baseProductId ?? p.id;
    const k = descKey(p);
    if (!k) continue;
    const m = groupDesc.get(b) ?? new Map<string, number>();
    m.set(k, (m.get(k) ?? 0) + 1);
    groupDesc.set(b, m);
  }
  const rows = ps.map((p) => {
    const base = p.baseProductId ?? p.id;
    const sold = Math.round(sales.get(base)?.qty ?? 0);
    const issues = cardIssues({
      ...p,
      params: parseParams(p.params),
      stock: p.stocks.reduce((s, x) => s + x.qty, 0),
      sold90: sold,
      fits: fits.get(p.id) ?? { models: [], engines: [] },
      basePrice: p.baseProductId ? byId.get(p.baseProductId)?.price ?? null : null,
      sameDescAsSibling: (groupDesc.get(base)?.get(descKey(p)) ?? 0) > 1,
    });
    const score = issues.reduce((s, i) => s + i.w, 0);
    return { p, sold, issues, score, prio: score * (1 + sold) };
  });
  const counts: Record<string, number> = {};
  for (const r of rows) for (const c of new Set(r.issues.map((i) => i.code))) counts[c] = (counts[c] ?? 0) + 1;
  const total = rows.length;
  const clean = rows.filter((r) => !r.issues.length).length;
  let shown = rows.filter((r) => r.issues.length);
  if (g) shown = shown.filter((r) => r.issues.some((i) => i.code === g));
  if (q) shown = shown.filter((r) => `${r.p.sku ?? ""} ${r.p.nameTranslate ?? ""} ${r.p.name}`.toLowerCase().includes(q));
  if (onlyTop) shown = shown.filter((r) => r.sold >= 3);
  shown.sort((a, b) => b.prio - a.prio || b.score - a.score);
  const page = Math.max(1, Number(sp.page) || 1);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const list = shown.slice((page - 1) * PAGE, page * PAGE);
  const qs = (o: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    const m = { g, q: sp.q, top: onlyTop ? "1" : undefined, ...o };
    for (const [k, v] of Object.entries(m)) if (v) s.set(k, v);
    return `/products/quality?${s}`;
  };
  const avg = total ? Math.round((clean / total) * 100) : 0;

  return (
    <>
      <h1>Якість карток</h1>
      <p className="small muted">
        Що покращити в товарах, щоб їх більше показували Google Покупки й реклама (PMax), каталоги Facebook і TikTok, звичайний пошук і AI-пошук (Google AI, ChatGPT). Зверху —
        товари, де виправлення дасть найбільше: багато проблем × добре продаються. Перевіряйте раз на тиждень.
      </p>
      <div className="toolbar" style={{ flexWrap: "wrap" }}>
        <Link className={`btn sm ${!g ? "primary" : ""}`} href={qs({ g: undefined, page: undefined })}>
          Усі проблеми · {total - clean}
        </Link>
        {Object.entries(ISSUE_GROUPS).map(([k, label]) => (
          <Link key={k} className={`btn sm ${g === k ? "primary" : ""}`} href={qs({ g: k, page: undefined })}>
            {label} · {counts[k] ?? 0}
          </Link>
        ))}
      </div>
      <form className="toolbar">
        {g && <input type="hidden" name="g" value={g} />}
        <input name="q" defaultValue={sp.q ?? ""} placeholder="SKU або назва" />
        <label className="small">
          <input type="checkbox" name="top" value="1" defaultChecked={onlyTop} /> лише ті, що продаються (3+ шт за 90 днів)
        </label>
        <button className="btn sm">Показати</button>
        <span className="small muted">
          Без зауважень: {clean} з {total} ({avg}%) · у списку: {shown.length}
        </span>
      </form>
      <table>
        <thead>
          <tr>
            <th>Товар</th>
            <th>Продано за 90 дн.</th>
            <th>Що покращити</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.p.id}>
              <td style={{ maxWidth: 360 }}>
                <Link href={`/products/${r.p.id}`}>{r.p.nameTranslate || r.p.name}</Link>
                <div className="small muted">
                  {r.p.sku ?? ""} {r.p.baseProductId ? "· картка" : ""} · бали {r.score}
                </div>
              </td>
              <td>{r.sold || "—"}</td>
              <td className="small">
                <ul style={{ margin: 0, paddingLeft: 16 }}>
                  {r.issues.map((i: Issue, k) => (
                    <li key={k} style={{ color: i.w >= 6 ? "var(--err)" : i.w >= 4 ? "var(--warn)" : undefined }}>
                      {i.text}
                    </li>
                  ))}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="toolbar">
          {page > 1 && (
            <Link className="btn sm" href={qs({ page: String(page - 1) })}>
              ← Назад
            </Link>
          )}
          <span className="small">
            Сторінка {page} з {pages}
          </span>
          {page < pages && (
            <Link className="btn sm" href={qs({ page: String(page + 1) })}>
              Далі →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
