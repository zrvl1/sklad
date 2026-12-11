import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ua } from "@/lib/names";
import { promCommissions } from "@/lib/commission";
import { raiseSuggestion } from "@/lib/repricing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Кандидати на підвищення ціни (як «Переоцінка» → «кандидати на підвищення»), JSON. Лише читання, адмін. */
export async function GET() {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const { salesByBase } = await import("@/lib/demand");
  const [products, sales] = await Promise.all([
    db.product.findMany({
      where: { deletedAt: null, baseProductId: null },
      select: { id: true, name: true, nameTranslate: true, sku: true, price: true, cost: true, manufacturer: true, stocks: { select: { qty: true } } },
    }),
    salesByBase(90),
  ]);
  const prom = (await promCommissions(products.map((p) => p.id))).byProduct;
  const out: { id: number; sku: string | null; name: string; brand: string | null; price: number; cost: number; promPct: number | null; sold: number; stock: number; suggest: number; reason: string }[] = [];
  for (const p of products) {
    const pct = prom.get(p.id)?.pct ?? null;
    const m = p.price > 0 && p.cost > 0 ? ((p.price - p.cost) / p.price) * 100 : null;
    const worst = m !== null && pct ? ((p.price - p.cost - (p.price * pct) / 100) / p.price) * 100 : m;
    const sold = Math.round(sales.get(p.id)?.qty ?? 0);
    const s = raiseSuggestion({ price: p.price, cost: p.cost, promPct: pct, worst, sold });
    if (!s) continue;
    out.push({ id: p.id, sku: p.sku, name: ua(p), brand: p.manufacturer, price: p.price, cost: p.cost, promPct: pct, sold, stock: p.stocks.reduce((a, x) => a + x.qty, 0), suggest: s.price, reason: s.reason });
  }
  out.sort((a, b) => b.sold * (b.suggest - b.price) - a.sold * (a.suggest - a.price));
  return Response.json(out);
}
