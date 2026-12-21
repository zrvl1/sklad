import { db } from "@/lib/db";
import { parseParams, type ProductParam } from "@/lib/salesdrive";
import { productPartType, sizeLine } from "@/lib/partParams";
import { mainImage } from "@/lib/images";
import { ua } from "@/lib/names";
import type { ProdLite, VehLite } from "@/lib/findSearch";
import type { CardData } from "./Card";

export type FP = ProdLite & {
  id: number;
  label: string;
  price: number;
  qty: number;
  img: string | null;
  size: string;
  fits: { vehicleId: number; verified: boolean }[];
};

/** Усі базові опубліковані товари для підбору (картки-комплекти не дублюємо: сумісність живе на базовому) */
export async function loadFindProducts(where: { id?: { in: number[] } } = {}): Promise<FP[]> {
  const ps = await db.product.findMany({
    where: { deletedAt: null, baseProductId: null, draft: false, ...where },
    select: {
      id: true,
      name: true,
      nameTranslate: true,
      partType: true,
      params: true,
      sku: true,
      barcode: true,
      price: true,
      images: true,
      categoryName: true,
      manufacturer: true,
      codes: { select: { code: true } },
      stocks: { select: { qty: true } },
      vehicleParts: { select: { vehicleId: true, verified: true } },
    },
  });
  return ps.map((p) => {
    const params: ProductParam[] = parseParams(p.params);
    const type = productPartType(p);
    return {
      id: p.id,
      name: p.name,
      nameTranslate: p.nameTranslate,
      label: ua(p),
      sku: p.sku,
      barcode: p.barcode,
      categoryName: p.categoryName,
      manufacturer: p.manufacturer,
      codes: p.codes.map((c) => c.code),
      type,
      params,
      price: p.price,
      qty: p.stocks.reduce((s, x) => s + x.qty, 0),
      img: mainImage(p.images),
      size: sizeLine(type, params),
      fits: p.vehicleParts,
    };
  });
}

export async function loadFindVehicles(): Promise<VehLite[]> {
  return db.vehicleModel.findMany({
    select: { id: true, brand: true, model: true, aliases: true, engine: true, kind: true, platformId: true },
    orderBy: [{ brand: "asc" }, { model: "asc" }],
  });
}

/** Комірки з товаром (лише для тих, хто збирає замовлення) */
export async function cellsOf(ids: number[]) {
  const rows = ids.length
    ? await db.productCell.findMany({ where: { productId: { in: ids }, qty: { gt: 0 } }, select: { productId: true, cell: { select: { code: true } } } })
    : [];
  const m = new Map<number, string[]>();
  for (const r of rows) m.set(r.productId, [...(m.get(r.productId) ?? []), r.cell.code]);
  return m;
}

export function toCard(p: FP, opts: { scope?: Set<number>; cells?: Map<number, string[]>; near?: boolean } = {}): CardData {
  let fit: CardData["fit"] = null;
  if (opts.scope) {
    const f = p.fits.filter((x) => opts.scope!.has(x.vehicleId));
    if (f.length) fit = f.some((x) => x.verified) ? "v" : "q";
  }
  return { id: p.id, label: p.label, sku: p.sku, type: p.type, size: p.size, img: p.img, qty: p.qty, price: p.price, cells: opts.cells?.get(p.id), fit, near: opts.near };
}

export const vehLabel = (v: { brand: string; model: string; kind?: string }) => `${v.kind === "платформа" ? "платформа " : ""}${v.brand} ${v.model}`.trim();
