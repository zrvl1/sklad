import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { logAction } from "@/lib/util";
import { internalEan13 } from "@/lib/barcode";
import { isSalesDriveConfigured, productToSd, sdUpdateProducts } from "@/lib/salesdrive";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Prom не приймає штрихкод (gtin) довжиною не 8/12/13/14 символів і через це не завантажує товар.
 * У карток-комплектів штрихкодом стоїть ID SalesDrive (10 цифр) — замінюємо на внутрішній EAN-13 (200…).
 * Чіпаємо лише штрихкоди, що дорівнюють ID SalesDrive (фізично їх ніхто не сканує). ?dry=1 — лише показати.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const all = await db.product.findMany({ where: { deletedAt: null, barcode: { not: null }, sdId: { not: null } } });
  const bad = all.filter((p) => p.barcode === String(p.sdId) && ![8, 12, 13, 14].includes(p.barcode!.length));
  const taken = new Set(all.map((p) => p.barcode));
  const plan = bad
    .map((p) => ({ ...p, barcode: internalEan13(p.id) }))
    .filter((p) => !taken.has(p.barcode));
  const sample = plan.slice(0, 10).map((p) => `${p.sku}: ${p.sdId} → ${p.barcode}`);
  if (dry) return Response.json({ dry: true, bad: bad.length, willFix: plan.length, sample });
  if (plan.length && isSalesDriveConfigured()) {
    for (let i = 0; i < plan.length; i += 100) await sdUpdateProducts(plan.slice(i, i + 100).map((p) => productToSd(p, null, {})));
  }
  const now = new Date();
  await db.$transaction(plan.map((p) => db.product.update({ where: { id: p.id }, data: { barcode: p.barcode, ...(isSalesDriveConfigured() ? { syncedAt: now } : {}) } })));
  // старий код лишається додатковим — якщо десь уже наклеєна етикетка, сканер і далі знайде товар
  await db.productCode.createMany({ data: bad.filter((b) => plan.some((p) => p.id === b.id)).map((b) => ({ productId: b.id, code: b.barcode!, type: "barcode" })), skipDuplicates: true });
  await logAction(u.id, "fix-barcodes", "products", null, { count: plan.length });
  return Response.json({ ok: true, fixed: plan.length, sample });
}
