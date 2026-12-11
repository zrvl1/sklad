import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ua } from "@/lib/names";
import { promCommissions } from "@/lib/commission";
import { saleStatusFilter } from "@/lib/finance";
import { sinceWorkingDays, stockByProduct } from "@/lib/demand";
import { getSetting } from "@/lib/util";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Для вибору режиму ProSale: товари з продажами (усього і з Prom) за ?days= робочих днів, ціна, собівартість, категорія й комісія Prom. JSON, лише читання, адмін. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const days = Math.min(365, Math.max(30, Number(new URL(req.url).searchParams.get("days")) || 180));
  const since = await sinceWorkingDays(days);
  const statusFilter = await saleStatusFilter();
  const siteNames: Record<string, string> = JSON.parse((await getSetting("siteNames")) || "{}");
  const promSites = new Set(Object.entries(siteNames).filter(([, n]) => /prom/i.test(n)).map(([id]) => id));
  const lines = await db.sdOrderLine.findMany({
    where: { productId: { not: null }, order: { orderTime: { gte: since }, ...statusFilter } },
    select: { productId: true, qty: true, price: true, costPrice: true, order: { select: { site: true } }, product: { select: { baseProductId: true, kitQty: true } } },
  });
  const agg = new Map<number, { qty: number; rev: number; promQty: number; promRev: number }>();
  for (const l of lines) {
    const base = l.product?.baseProductId ?? l.productId!;
    const mult = l.product?.baseProductId ? l.product.kitQty || 1 : 1;
    const a = agg.get(base) ?? { qty: 0, rev: 0, promQty: 0, promRev: 0 };
    a.qty += l.qty * mult;
    a.rev += l.qty * l.price;
    if (l.order.site && promSites.has(l.order.site)) {
      a.promQty += l.qty * mult;
      a.promRev += l.qty * l.price;
    }
    agg.set(base, a);
  }
  const products = await db.product.findMany({
    where: { deletedAt: null, baseProductId: null },
    select: { id: true, name: true, nameTranslate: true, sku: true, price: true, cost: true, manufacturer: true, categoryName: true, supplierCode: true },
  });
  const prom = (await promCommissions(products.map((p) => p.id))).byProduct;
  const stock = await stockByProduct();
  return Response.json({
    days,
    since,
    promSites: [...promSites],
    products: products.map((p) => {
      const a = agg.get(p.id);
      return {
        id: p.id, sku: p.sku, name: ua(p), brand: p.manufacturer, group: p.categoryName, code: p.supplierCode,
        price: p.price, cost: p.cost, stock: stock.get(p.id) ?? 0,
        promCat: prom.get(p.id)?.catName ?? null, promPct: prom.get(p.id)?.pct ?? null,
        sold: Math.round(a?.qty ?? 0), rev: Math.round(a?.rev ?? 0), promSold: Math.round(a?.promQty ?? 0), promRev: Math.round(a?.promRev ?? 0),
      };
    }),
  });
}
