import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ua } from "@/lib/names";
import { promCommissions } from "@/lib/commission";
import { getRates } from "@/lib/currency";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Товари постачальника (?s=частина назви, напр. tata) з кодами, ціною, РРЦ, собівартістю, продажами. JSON, лише читання, адмін. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const s = (new URL(req.url).searchParams.get("s") ?? "").trim();
  if (!s) return new Response("?s= потрібен", { status: 400 });
  const sups = await db.supplier.findMany({ where: { name: { contains: s, mode: "insensitive" } }, select: { id: true, name: true, roundTo: true, currency: true } });
  const ids = sups.map((x) => x.id);
  const products = await db.product.findMany({
    where: {
      deletedAt: null,
      baseProductId: null,
      OR: [{ supplierId: { in: ids } }, { supplierName: { contains: s, mode: "insensitive" } }, { codes: { some: { supplierId: { in: ids } } } }],
    },
    select: {
      id: true, name: true, nameTranslate: true, sku: true, price: true, cost: true, rrp: true, rrpCurrency: true, priceLocked: true,
      supplierCode: true, supplierName: true, supplierId: true, manufacturer: true, categoryName: true,
      codes: { where: { type: "supplier" }, select: { code: true, supplierId: true } },
      stocks: { select: { qty: true } },
    },
  });
  const { salesByBase } = await import("@/lib/demand");
  const sales = await salesByBase(90);
  const prom = (await promCommissions(products.map((p) => p.id))).byProduct;
  const rates = await getRates();
  return Response.json({
    suppliers: sups,
    rates,
    products: products.map((p) => ({
      id: p.id, sku: p.sku, name: ua(p), brand: p.manufacturer, category: p.categoryName,
      codes: [...new Set([p.supplierCode, ...p.codes.map((c) => c.code)].filter(Boolean))],
      price: p.price, cost: p.cost, rrp: p.rrp, rrpCurrency: p.rrpCurrency, priceLocked: p.priceLocked,
      promPct: prom.get(p.id)?.pct ?? null,
      sold: Math.round(sales.get(p.id)?.qty ?? 0),
      stock: p.stocks.reduce((a, x) => a + x.qty, 0),
    })),
  });
}
