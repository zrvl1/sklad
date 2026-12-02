// Кандидати на прямий імпорт: що стабільно продається, з якою маржею, скільки відмов, у який сезон
import { db } from "./db";
import { saleStatusFilter } from "./finance";
import { sinceWorkingDays, stockByProduct } from "./demand";

export const SEASONS = {
  all: { name: "Увесь рік", months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  spring: { name: "Весна (лют–трав)", months: [2, 3, 4, 5] },
  summer: { name: "Літо (черв–серп)", months: [6, 7, 8] },
  autumn: { name: "Осінь (вер–лист)", months: [9, 10, 11] },
  winter: { name: "Зима (груд–січ)", months: [12, 1] },
} as const;
export type Season = keyof typeof SEASONS;

export type ImportRow = {
  id: number;
  name: string;
  category: string;
  supplier: string;
  sold: number;
  refused: number;
  refusePct: number;
  revenue: number;
  profit: number;
  marginPct: number;
  avgPrice: number;
  avgCost: number;
  stock: number;
  bySeason: Record<"spring" | "summer" | "autumn" | "winter", number>;
  gainAt55: number; // додатковий валовий прибуток, якби маржа була 55% (прямий імпорт)
};

const seasonOf = (m: number): "spring" | "summer" | "autumn" | "winter" =>
  m >= 2 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter";

export async function importRows(opts: { days: number; season: Season; q: string }) {
  const since = await sinceWorkingDays(opts.days);
  const saleF = await saleStatusFilter();
  const saleIds: number[] = "statusId" in saleF ? (saleF.statusId as { in: number[] }).in : [];
  const st = await db.setting.findUnique({ where: { key: "sdStatuses" } });
  const all: { id: number; name: string }[] = st?.value ? JSON.parse(st.value) : [];
  const serviceRe = /дублік|дублик|тест|скасов|отмен|не вдалося|не удалось|спам|помилк/i;
  const refusedIds = all.filter((s) => /відмов|поверн|отказ|возврат/i.test(s.name) && !serviceRe.test(s.name)).map((s) => s.id);

  const lines = await db.sdOrderLine.findMany({
    where: { productId: { not: null }, order: { orderTime: { gte: since }, statusId: { in: [...saleIds, ...refusedIds] } } },
    select: {
      qty: true,
      price: true,
      costPrice: true,
      productId: true,
      product: { select: { baseProductId: true, kitQty: true } },
      order: { select: { statusId: true, orderTime: true, ttns: { select: { ttn: true }, take: 1 } } },
    },
  });
  const months: readonly number[] = SEASONS[opts.season].months;
  const agg = new Map<number, Omit<ImportRow, "id" | "name" | "category" | "supplier" | "refusePct" | "marginPct" | "avgPrice" | "avgCost" | "stock" | "gainAt55">>();
  for (const l of lines) {
    const id = l.product?.baseProductId ?? l.productId!;
    const mult = l.product?.baseProductId ? l.product.kitQty || 1 : 1;
    const m = new Date(l.order.orderTime).getMonth() + 1;
    const r = agg.get(id) ?? { sold: 0, refused: 0, revenue: 0, profit: 0, bySeason: { spring: 0, summer: 0, autumn: 0, winter: 0 } };
    if (refusedIds.includes(l.order.statusId)) {
      if (l.order.ttns.length && months.includes(m)) r.refused += l.qty * mult;
    } else {
      r.bySeason[seasonOf(m)] += l.qty * mult;
      if (months.includes(m)) {
        r.sold += l.qty * mult;
        r.revenue += l.qty * l.price;
        r.profit += l.qty * (l.price - l.costPrice);
      }
    }
    agg.set(id, r);
  }
  const ids = [...agg.keys()];
  const [prods, stock] = await Promise.all([
    db.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, nameTranslate: true, categoryName: true, supplierName: true } }),
    stockByProduct(),
  ]);
  const q = opts.q.trim().toLowerCase();
  const out: ImportRow[] = [];
  for (const p of prods) {
    const a = agg.get(p.id)!;
    if (a.sold <= 0) continue;
    const name = p.nameTranslate || p.name;
    const category = p.categoryName ?? "";
    if (q && !`${name} ${category}`.toLowerCase().includes(q)) continue;
    const marginPct = a.revenue > 0 ? (a.profit / a.revenue) * 100 : 0;
    out.push({
      id: p.id,
      name,
      category,
      supplier: p.supplierName ?? "",
      ...a,
      refusePct: a.sold + a.refused > 0 ? (a.refused / (a.sold + a.refused)) * 100 : 0,
      marginPct,
      avgPrice: a.revenue / a.sold,
      avgCost: (a.revenue - a.profit) / a.sold,
      stock: stock.get(p.id) ?? 0,
      gainAt55: Math.max(0, a.revenue * 0.55 - a.profit),
    });
  }
  return out.sort((x, y) => y.sold - x.sold);
}
