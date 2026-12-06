import { db } from "@/lib/db";
import { abcRows } from "@/lib/demand";

/** Вид запису, який означає не конкретну модель, а платформу (двигун/рама) — її деталі підходять усім моделям на ній */
export const PLATFORM_KIND = "платформа";

export type GroupModel = { id: number; brand: string; model: string; platform: boolean };
export type PartGroup = {
  key: string;
  firstId: number;
  type: string;
  params: string;
  oem: string[];
  verified: number;
  photos: number;
  /** платформи та моделі, яким підходить деталь (моделі платформи розгорнуто) */
  models: GroupModel[];
  /** кількість саме моделей (без записів-платформ) */
  modelCount: number;
  products: { id: number; label: string; sku: string | null; price: number }[];
  /** продажі за період по всіх прив'язаних товарах */
  qty: number;
  profit: number;
  stock: number;
  cost: number;
  /** скільки дозамовити, щоб вистачило на cover днів */
  needQty: number;
  needSum: number;
};

export type GroupFilter = {
  /** марка / модель / двигун */
  m?: string;
  /** параметри / маркування / тип словами */
  q?: string;
  type?: string;
  only?: string;
  sort?: string;
  cover?: number;
  days?: number;
};

const words = (s: string | undefined) =>
  (s ?? "")
    .toLowerCase()
    .split(/[\s,;/×хx*]+/)
    .map((w) => w.trim())
    .filter(Boolean);

/**
 * Деталі, зведені за «тип + параметри», з урахуванням платформ:
 * пошук за моделлю/двигуном знаходить і деталі її платформи, а деталь платформи показує всі моделі на ній.
 */
export async function partGroups(f: GroupFilter) {
  const days = f.days ?? 90;
  const cover = Math.min(Math.max(f.cover ?? 90, 7), 365);

  type V = { id: number; brand: string; model: string; engine: string | null; kind: string; platformId: number | null };
  const vehicles: V[] = await db.vehicleModel.findMany({
    select: { id: true, brand: true, model: true, engine: true, kind: true, platformId: true },
  });
  const byId = new Map<number, V>(vehicles.map((v) => [v.id, v]));
  const members = new Map<number, V[]>();
  for (const v of vehicles) if (v.platformId) members.set(v.platformId, [...(members.get(v.platformId) ?? []), v]);

  // фільтр за моделлю/двигуном: знайдені моделі + їхні платформи (+ платформи, знайдені напряму)
  const mw = words(f.m);
  let vehicleIds: number[] | null = null;
  if (mw.length) {
    const hit = vehicles.filter((v) => {
      const hay = `${v.brand} ${v.model} ${v.engine ?? ""} ${v.kind}`.toLowerCase();
      return mw.every((w) => hay.includes(w));
    });
    const set = new Set<number>();
    for (const v of hit) {
      set.add(v.id);
      if (v.platformId) set.add(v.platformId);
    }
    vehicleIds = [...set];
  }

  const qw = words(f.q).slice(0, 8);
  const parts = await db.vehiclePart.findMany({
    where: {
      ...(f.type ? { type: f.type } : {}),
      ...(vehicleIds ? { vehicleId: { in: vehicleIds } } : {}),
      AND: qw.map((w) => ({
        OR: [
          { params: { contains: w, mode: "insensitive" as const } },
          { oem: { contains: w, mode: "insensitive" as const } },
          { type: { contains: w, mode: "insensitive" as const } },
        ],
      })),
    },
    include: {
      product: { select: { id: true, baseProductId: true, name: true, nameTranslate: true, sku: true, price: true } },
      _count: { select: { photos: true } },
    },
    orderBy: [{ type: "asc" }, { paramsKey: "asc" }],
  });

  // продажі й залишки за ABC (варіанти/комплекти рахуються на базовий товар)
  const abc = new Map((await abcRows(days)).map((r) => [r.id, r]));

  type Acc = PartGroup & { _prod: Set<number>; _stat: Set<number>; _models: Set<number> };
  const groups = new Map<string, Acc>();
  for (const p of parts) {
    const key = `${p.type}|${p.paramsKey ?? `#${p.id}`}`;
    const g: Acc =
      groups.get(key) ??
      ({
        key,
        firstId: p.id,
        type: p.type,
        params: p.params ?? "",
        oem: [],
        verified: 0,
        photos: 0,
        models: [],
        modelCount: 0,
        products: [],
        qty: 0,
        profit: 0,
        stock: 0,
        cost: 0,
        needQty: 0,
        needSum: 0,
        _prod: new Set<number>(),
        _stat: new Set<number>(),
        _models: new Set<number>(),
      } as Acc);
    const v = byId.get(p.vehicleId);
    if (v) {
      const add = (x: V) => {
        if (g._models.has(x.id)) return;
        g._models.add(x.id);
        g.models.push({ id: x.id, brand: x.brand, model: x.model, platform: x.kind === PLATFORM_KIND });
      };
      add(v);
      if (v.kind === PLATFORM_KIND) for (const m of members.get(v.id) ?? []) add(m);
    }
    if (p.oem && !g.oem.includes(p.oem)) g.oem.push(p.oem);
    if (p.verified) g.verified++;
    g.photos += p._count.photos;
    if (p.product && !g._prod.has(p.product.id)) {
      g._prod.add(p.product.id);
      g.products.push({ id: p.product.id, label: p.product.nameTranslate || p.product.name, sku: p.product.sku, price: p.product.price });
      const statId = p.product.baseProductId ?? p.product.id;
      const r = abc.get(statId);
      if (r && !g._stat.has(statId)) {
        g._stat.add(statId);
        g.qty += r.qty;
        g.profit += r.profit;
        g.stock += Math.max(0, r.stock);
        if (!g.cost && r.cost) g.cost = r.cost;
      }
    }
    groups.set(key, g);
  }

  let list: PartGroup[] = [...groups.values()].map(({ _prod, _stat, _models, ...g }) => {
    void _prod;
    void _stat;
    void _models;
    const modelCount = g.models.filter((m) => !m.platform).length;
    const needQty = g.qty > 0 ? Math.max(0, Math.ceil((g.qty / days) * cover) - g.stock) : 0;
    return { ...g, modelCount, needQty, needSum: needQty * g.cost };
  });

  if (f.only === "shared") list = list.filter((g) => g.modelCount > 1);
  else if (f.only === "nostock") list = list.filter((g) => !g.products.length);
  else if (f.only === "zero") list = list.filter((g) => g.products.length && g.stock <= 0);
  else if (f.only === "need") list = list.filter((g) => g.needQty > 0);

  const sorters: Record<string, (a: PartGroup, b: PartGroup) => number> = {
    models: (a, b) => b.modelCount - a.modelCount || b.qty - a.qty,
    qty: (a, b) => b.qty - a.qty || b.modelCount - a.modelCount,
    profit: (a, b) => b.profit - a.profit || b.qty - a.qty,
    need: (a, b) => b.needSum - a.needSum || b.needQty - a.needQty,
    type: (a, b) => a.type.localeCompare(b.type, "uk") || a.params.localeCompare(b.params, "uk"),
  };
  list.sort(sorters[f.sort ?? ""] ?? sorters.models);

  return { list, days, cover, vehicleIds, matchedModels: vehicleIds ? vehicleIds.flatMap((id) => { const x = byId.get(id); return x ? [x] : []; }) : [] };
}

/** «Lifan KP150, KP200; Kovi Lite 250» — платформи не включаємо, лише моделі */
export function modelsLine(ms: GroupModel[]) {
  const byBrand = new Map<string, string[]>();
  for (const m of ms.filter((x) => !x.platform)) byBrand.set(m.brand, [...(byBrand.get(m.brand) ?? []), m.model]);
  return [...byBrand.entries()].map(([b, arr]) => `${b} ${arr.join(", ")}`).join("; ");
}
