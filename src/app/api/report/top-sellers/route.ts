import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ua } from "@/lib/names";
import { promCommissions } from "@/lib/commission";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Найпродаваніші товари за N робочих днів (за кількістю): ціна, собівартість, маржа, комісія Прому. JSON, лише читання, адмін. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const days = Math.min(365, Math.max(7, Number(sp.get("days")) || 90));
  const limit = Math.min(200, Math.max(5, Number(sp.get("limit")) || 40));
  const { salesByBase } = await import("@/lib/demand");
  const sales = await salesByBase(days);
  const ids = [...sales.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, limit).map(([id]) => id);
  const products = await db.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, nameTranslate: true, sku: true, price: true, cost: true, manufacturer: true, categoryName: true, stocks: { select: { qty: true } } },
  });
  const prom = (await promCommissions(ids)).byProduct;
  const byId = new Map(products.map((p) => [p.id, p]));
  const out = ids.map((id) => {
    const p = byId.get(id)!;
    const s = sales.get(id)!;
    return {
      id,
      sku: p?.sku ?? null,
      name: p ? ua(p) : String(id),
      brand: p?.manufacturer ?? null,
      cat: p?.categoryName ?? null,
      price: p?.price ?? 0,
      cost: p?.cost ?? 0,
      marginPct: p && p.price > 0 && p.cost > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : null,
      promPct: prom.get(id)?.pct ?? null,
      sold: Math.round(s.qty),
      avgSalePrice: s.qty ? Math.round(s.revenue / s.qty) : 0,
      profit: Math.round(s.profit),
      stock: p ? p.stocks.reduce((a, x) => a + x.qty, 0) : 0,
    };
  });
  return Response.json({ days, rows: out });
}
