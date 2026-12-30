import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Дані для масового покращення карток (назви, описи, ключові) по групах товарів.
 * ?re=зірк|звезд — регулярний вираз по назві/категорії/типу; &mode=stats — лише статистика;
 * &mode=list&offset=0&limit=40 — компактний список (назва UA/RU, категорія, тип, характеристики, перевірені моделі).
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const re = new RegExp(sp.get("re") || "зірк|звезд", "i");
  const all = await db.product.findMany({
    where: { deletedAt: null, draft: false },
    select: {
      id: true,
      sku: true,
      name: true,
      nameTranslate: true,
      categoryName: true,
      partType: true,
      params: true,
      description: true,
      descriptionTranslate: true,
      keywords: true,
      keywordsUa: true,
      baseProductId: true,
      manufacturer: true,
      price: true,
    },
  });
  const ps = all.filter((p) => re.test(`${p.nameTranslate ?? ""} ${p.name} ${p.categoryName ?? ""} ${p.partType ?? ""}`));
  if (sp.get("mode") === "stats") {
    const cats = new Map<string, number>();
    const types = new Map<string, number>();
    const params = new Map<string, number>();
    let withDesc = 0;
    let kits = 0;
    for (const p of ps) {
      cats.set(p.categoryName ?? "—", (cats.get(p.categoryName ?? "—") ?? 0) + 1);
      types.set(p.partType ?? "—", (types.get(p.partType ?? "—") ?? 0) + 1);
      for (const x of parseParams(p.params)) if (x.value.trim()) params.set(x.name, (params.get(x.name) ?? 0) + 1);
      if ((p.descriptionTranslate ?? "").length > 200) withDesc++;
      if (p.baseProductId) kits++;
    }
    const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`);
    return Response.json({ total: ps.length, kits, withDesc, cats: top(cats), types: top(types), params: top(params) });
  }
  const offset = Number(sp.get("offset")) || 0;
  const limit = Math.min(100, Number(sp.get("limit")) || 40);
  const page = ps.sort((a, b) => (a.sku ?? "").localeCompare(b.sku ?? "")).slice(offset, offset + limit);
  const fits = await db.vehiclePart.findMany({
    where: { productId: { in: page.map((p) => p.id) }, verified: true },
    select: { productId: true, vehicle: { select: { brand: true, model: true, engine: true, aliases: true } } },
  });
  const fm = new Map<number, string[]>();
  for (const f of fits) {
    const v = f.vehicle;
    fm.set(f.productId!, [...(fm.get(f.productId!) ?? []), `${v.brand} ${v.model}${v.engine ? ` [${v.engine}]` : ""}${v.aliases ? ` (${v.aliases})` : ""}`]);
  }
  return Response.json({
    total: ps.length,
    items: page.map((p) => ({
      id: p.id,
      sku: p.sku,
      kitOf: p.baseProductId,
      ua: p.nameTranslate,
      ru: p.name,
      cat: p.categoryName,
      type: p.partType,
      brand: p.manufacturer,
      price: p.price,
      params: parseParams(p.params)
        .filter((x) => x.value.trim())
        .map((x) => `${x.name}=${x.value}`)
        .join("; "),
      fits: fm.get(p.id) ?? [],
      descUaLen: (p.descriptionTranslate ?? "").length,
      kw: (p.keywordsUa || p.keywords || "").slice(0, 200),
    })),
  });
}
