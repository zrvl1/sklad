import { db } from "@/lib/db";
import type { Fits } from "@/lib/stdNames";

/**
 * Перевірені (✓) моделі й двигуни для товарів — з базового товару (картки-комплекти беруть сумісність основного).
 * Ключ — id товару, як його передали.
 */
export async function verifiedFits(products: { id: number; baseProductId: number | null }[]): Promise<Map<number, Fits>> {
  const baseOf = new Map(products.map((p) => [p.id, p.baseProductId ?? p.id]));
  const links = await db.vehiclePart.findMany({
    where: { productId: { in: [...new Set(baseOf.values())] }, verified: true },
    select: { productId: true, vehicle: { select: { kind: true, brand: true, model: true } } },
  });
  const byBase = new Map<number, Fits>();
  for (const l of links) {
    const f = byBase.get(l.productId!) ?? { models: [], engines: [] };
    const isEngine = l.vehicle.kind === "платформа";
    const label = isEngine && /^двигун$/i.test(l.vehicle.brand) ? l.vehicle.model : `${l.vehicle.brand} ${l.vehicle.model}`;
    const arr = isEngine ? f.engines : f.models;
    if (!arr.includes(label)) arr.push(label);
    byBase.set(l.productId!, f);
  }
  const coll = new Intl.Collator("uk", { numeric: true });
  for (const f of byBase.values()) {
    f.models.sort(coll.compare);
    f.engines.sort(coll.compare);
  }
  return new Map(products.map((p) => [p.id, byBase.get(baseOf.get(p.id)!) ?? { models: [], engines: [] }]));
}
