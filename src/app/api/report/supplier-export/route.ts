import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Повне вивантаження фіду постачальника (і, за ?own=1, власних товарів) для аналізу прайсів інших оптовиків.
 * Лише читання, адмін. ?supplier=TATA — частина назви постачальника.
 */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user || user.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const sup = (sp.get("supplier") ?? "").trim();
  const items = sup
    ? await db.supplierItem.findMany({
        where: { supplier: { name: { contains: sup, mode: "insensitive" } } },
        select: { code: true, article: true, name: true, price: true, currency: true, available: true, qty: true, category: true, brand: true, supplier: { select: { name: true } } },
        orderBy: { code: "asc" },
      })
    : [];
  const own =
    sp.get("own") === "1"
      ? await db.product.findMany({
          where: { deletedAt: null, baseProductId: null },
          select: { id: true, sku: true, name: true, nameTranslate: true, categoryName: true, price: true, cost: true, costCurrency: true, costOriginal: true, manufacturer: true, supplierName: true, supplierCode: true },
          orderBy: { id: "asc" },
        })
      : [];
  return Response.json({
    items: items.map((i) => ({ s: i.supplier.name, code: i.code, art: i.article, n: i.name, p: i.price, cur: i.currency, av: i.available ? 1 : 0, q: i.qty, cat: i.category, br: i.brand })),
    own,
  });
}
