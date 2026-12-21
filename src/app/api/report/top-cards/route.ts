import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ua } from "@/lib/names";
import { promCommissions } from "@/lib/commission";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Топ товарів за N робочих днів, розкладений по картках: основна картка й комплекти (×2, ×4…) —
 * скільки замовлень і штук саме по кожній картці, ціна, залишок основного товару. JSON, лише читання, адмін.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const days = Math.min(365, Math.max(7, Number(sp.get("days")) || 90));
  const limit = Math.min(100, Math.max(5, Number(sp.get("limit")) || 30));
  const { salesByBase, sinceWorkingDays } = await import("@/lib/demand");
  const { saleStatusFilter } = await import("@/lib/finance");
  const sales = await salesByBase(days);
  const baseIds = [...sales.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, limit).map(([id]) => id);
  const since = await sinceWorkingDays(days);
  const statusFilter = await saleStatusFilter();
  const cards = await db.product.findMany({
    where: { deletedAt: null, OR: [{ id: { in: baseIds } }, { baseProductId: { in: baseIds } }] },
    select: { id: true, baseProductId: true, kitQty: true, sku: true, name: true, nameTranslate: true, price: true, cost: true, draft: true, stocks: { select: { qty: true } } },
  });
  const lines = await db.sdOrderLine.findMany({
    where: { productId: { in: cards.map((c) => c.id) }, order: { orderTime: { gte: since }, ...statusFilter } },
    select: { productId: true, qty: true, price: true, orderId: true },
  });
  const per = new Map<number, { orders: Set<number>; qty: number; revenue: number }>();
  for (const l of lines) {
    const r = per.get(l.productId!) ?? { orders: new Set<number>(), qty: 0, revenue: 0 };
    r.orders.add(l.orderId);
    r.qty += l.qty;
    r.revenue += l.qty * l.price;
    per.set(l.productId!, r);
  }
  const prom = (await promCommissions(cards.map((c) => c.id))).byProduct;
  const rows = baseIds.map((bid, i) => {
    const base = cards.find((c) => c.id === bid);
    const stock = base ? base.stocks.reduce((a, x) => a + x.qty, 0) : 0;
    const group = cards
      .filter((c) => c.id === bid || c.baseProductId === bid)
      .map((c) => {
        const s = per.get(c.id);
        return {
          id: c.id,
          sku: c.sku,
          name: ua(c),
          kit: c.baseProductId ? c.kitQty || 1 : 1,
          price: c.price,
          cost: Math.round(c.baseProductId ? (base?.cost ?? 0) * (c.kitQty || 1) : c.cost),
          promPct: prom.get(c.id)?.pct ?? null,
          orders: s?.orders.size ?? 0,
          qty: Math.round(s?.qty ?? 0),
          avgPrice: s && s.qty ? Math.round(s.revenue / s.qty) : null,
          draft: c.draft,
        };
      })
      .sort((a, b) => a.kit - b.kit);
    return { rank: i + 1, baseId: bid, units: Math.round(sales.get(bid)!.qty), stock, cards: group };
  });
  return Response.json({ days, rows });
}
