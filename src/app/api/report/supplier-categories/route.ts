import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Огляд фіду постачальника по категоріях (для підбору асортименту). Лише читання, адмін.
 * ?s=tata — частина назви постачальника (без s — список постачальників з кількістю товарів).
 * ?s=tata&cat=мотоблок;генератор — товари з категорій, що містять ці слова (через «;»), дорожчі першими.
 * &limit=40 — скільки товарів на кожне слово (до 200), &av=1 — лише в наявності.
 */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user || user.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const s = (sp.get("s") ?? "").trim();

  const suppliers = await db.supplier.findMany({
    select: { id: true, name: true, _count: { select: { items: true } } },
    orderBy: { name: "asc" },
  });
  if (!s) return Response.json(suppliers.map((x) => ({ s: x.name, n: x._count.items })));

  const sup = suppliers.filter((x) => x.name.toLowerCase().includes(s.toLowerCase()));
  if (!sup.length) return Response.json({ error: "no supplier", suppliers: suppliers.map((x) => x.name) });
  const ids = sup.map((x) => x.id);
  const onlyAv = sp.get("av") === "1";

  const linked = new Set(
    (await db.product.findMany({ where: { deletedAt: null, supplierCode: { not: null } }, select: { supplierCode: true } })).map((p) => p.supplierCode!)
  );

  const cats = (sp.get("cat") ?? "").split(";").map((c) => c.trim()).filter(Boolean).slice(0, 30);
  if (cats.length) {
    const limit = Math.min(Number(sp.get("limit") ?? 40) || 40, 200);
    const out: Record<string, unknown[]> = {};
    for (const c of cats) {
      const items = await db.supplierItem.findMany({
        where: {
          supplierId: { in: ids },
          ...(onlyAv ? { available: true } : {}),
          OR: [
            { category: { contains: c, mode: "insensitive" as const } },
            { name: { contains: c, mode: "insensitive" as const } },
          ],
        },
        select: { code: true, name: true, price: true, currency: true, available: true, category: true, brand: true },
        orderBy: [{ available: "desc" }, { price: "desc" }],
        take: limit,
      });
      out[c] = items.map((i) => ({ code: i.code, n: i.name, p: i.price, cur: i.currency, av: i.available ? 1 : 0, cat: i.category, br: i.brand, have: linked.has(i.code) ? 1 : 0 }));
    }
    return Response.json(out);
  }

  // Зведення по категоріях: кількість, у наявності, ціни (мін / медіана / макс), скільки вже додано в каталог
  const items = await db.supplierItem.findMany({
    where: { supplierId: { in: ids } },
    select: { code: true, price: true, currency: true, available: true, category: true },
  });
  const by = new Map<string, { n: number; av: number; have: number; prices: number[]; cur: string }>();
  for (const i of items) {
    const k = i.category || "—";
    const e = by.get(k) ?? { n: 0, av: 0, have: 0, prices: [] as number[], cur: i.currency };
    e.n++;
    if (i.available) e.av++;
    if (linked.has(i.code)) e.have++;
    if (i.price > 0) e.prices.push(i.price);
    by.set(k, e);
  }
  const rows = [...by.entries()].map(([cat, e]) => {
    const p = e.prices.sort((a, b) => a - b);
    return { cat, n: e.n, av: e.av, have: e.have, min: p.at(0) ?? 0, med: p.length ? p[Math.floor(p.length / 2)] : 0, max: p.at(-1) ?? 0, cur: e.cur };
  });
  rows.sort((a, b) => b.n - a.n);
  return Response.json({ suppliers: sup.map((x) => x.name), total: items.length, cats: rows });
}
