import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { logAction } from "@/lib/util";
import { isSalesDriveConfigured, productToSd, sdUpdateProducts } from "@/lib/salesdrive";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const CATEGORY = "Доставка товару від постачальника";

/**
 * Разовий перерахунок: доставка старих проведених приходів була розкладена в собівартість товарів.
 * Прибираємо цю частку із собівартості (тим самим способом, що й «Виправити курс»: частка приходу в поточному
 * залишку = к-сть у приході / max(к-сть у приході, залишок)) і записуємо доставку окремою витратою на дату приходу.
 * ?dry=1 — лише показати, що зміниться. Лише адміністратор.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";

  const done = new Set(
    (await db.expense.findMany({ where: { category: CATEGORY, note: { contains: "(#" } }, select: { note: true } }))
      .map((e) => Number(/\(#(\d+)\)/.exec(e.note ?? "")?.[1]))
      .filter(Boolean),
  );
  const receipts = (
    await db.receipt.findMany({
      where: { status: "posted", deliveryCost: { gt: 0 } },
      include: { lines: true },
      orderBy: { postedAt: "asc" },
    })
  ).filter((r) => !done.has(r.id));
  if (!receipts.length) return Response.json({ receipts: 0, note: "Немає приходів з доставкою в собівартості" });

  const costMethod = ((await db.setting.findUnique({ where: { key: "costMethod" } }))?.value ?? "avg") as "avg" | "last";
  const ids = [...new Set(receipts.flatMap((r) => r.lines.map((l) => l.productId)))];
  const [products, stocks] = await Promise.all([
    db.product.findMany({ where: { id: { in: ids } } }),
    db.stockBalance.groupBy({ by: ["productId"], where: { productId: { in: ids } }, _sum: { qty: true } }),
  ]);
  const stockNow = new Map<number, number>(stocks.map((x) => [x.productId, Math.max(0, Number(x._sum.qty ?? 0))]));
  const cost = new Map<number, number>(products.map((p) => [p.id, p.cost]));

  const report: { number: string; date: string; delivery: number; products: number }[] = [];
  for (const r of receipts) {
    const rate = r.currency === "UAH" ? 1 : r.rate || 1;
    const goodsUah = r.lines.reduce((s, l) => s + l.qty * l.cost * rate, 0);
    if (goodsUah <= 0) continue;
    const perUah = r.deliveryCost / goodsUah;
    const agg = new Map<number, { qty: number; share: number }>();
    for (const l of r.lines) {
      const a = agg.get(l.productId) ?? { qty: 0, share: 0 };
      a.qty += l.qty;
      a.share += l.qty * l.cost * rate * perUah; // частка доставки на всю к-сть рядка, грн
      agg.set(l.productId, a);
    }
    for (const [pid, a] of agg) {
      const c = cost.get(pid);
      if (c === undefined || c <= 0 || a.qty <= 0) continue;
      const div = costMethod === "last" ? a.qty : Math.max(a.qty, stockNow.get(pid) ?? 0);
      cost.set(pid, Math.max(0, Math.round((c - a.share / div) * 100) / 100));
    }
    report.push({ number: r.number, date: r.date.toISOString().slice(0, 10), delivery: r.deliveryCost, products: agg.size });
  }

  const changed = products.filter((p) => Math.abs((cost.get(p.id) ?? p.cost) - p.cost) >= 0.01).map((p) => ({ ...p, cost: cost.get(p.id)! }));
  const totalDelivery = Math.round(receipts.reduce((s, r) => s + r.deliveryCost, 0) * 100) / 100;
  const sample = changed.slice(0, 15).map((p) => ({ sku: p.sku, was: products.find((x) => x.id === p.id)!.cost, now: p.cost }));
  if (dry) return Response.json({ dry: true, receipts: report, totalDelivery, productsChanged: changed.length, sample });

  if (changed.length && isSalesDriveConfigured()) {
    for (let i = 0; i < changed.length; i += 100) await sdUpdateProducts(changed.slice(i, i + 100).map((p) => productToSd(p, null, { withCost: true })));
  }
  const now = new Date();
  await db.$transaction([
    ...changed.map((p) => db.product.update({ where: { id: p.id }, data: { cost: p.cost, ...(isSalesDriveConfigured() ? { syncedAt: now } : {}) } })),
    ...receipts.map((r) =>
      db.expense.create({
        data: {
          date: r.date,
          kind: "expense",
          category: CATEGORY,
          amount: r.deliveryCost,
          warehouseId: r.warehouseId,
          note: `Прихід ${r.number}${r.invoiceNo ? `, накладна ${r.invoiceNo}` : ""} (#${r.id})`,
          createdById: u.id,
        },
      }),
    ),
    db.setting.upsert({ where: { key: "deliveryMode" }, update: { value: "expense" }, create: { key: "deliveryMode", value: "expense" } }),
  ]);
  await logAction(u.id, "delivery-to-expense", "receipts", null, { receipts: receipts.length, totalDelivery, products: changed.length });
  return Response.json({ ok: true, receipts: report, totalDelivery, productsChanged: changed.length, sample });
}
