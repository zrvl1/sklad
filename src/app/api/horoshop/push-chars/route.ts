import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { charsFor, pushCharsToHoroshop } from "@/lib/hsChars";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Характеристики (моделі ✓, марки, двигуни, розміри) → Хорошоп. Лише адміністратор.
 * ?ids=1,2 — конкретні товари; без ids — усі, у яких є перевірені моделі або розміри зірок/ланцюгів.
 * &dry=1 — лише показати, що піде.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  let ids = (sp.get("ids") ?? "").split(",").map(Number).filter(Boolean);
  if (!ids.length) {
    const withFits = (await db.vehiclePart.findMany({ where: { verified: true, productId: { not: null } }, select: { productId: true }, distinct: ["productId"] })).map((x) => x.productId!);
    const withParams = (
      await db.product.findMany({
        where: { deletedAt: null, OR: [{ params: { contains: "Крок ланцюга" } }, { params: { contains: "Кількість шліців" } }] },
        select: { id: true },
      })
    ).map((p) => p.id);
    const baseIds = [...new Set([...withFits, ...withParams])];
    const kits = (await db.product.findMany({ where: { deletedAt: null, baseProductId: { in: baseIds } }, select: { id: true } })).map((k) => k.id);
    ids = [...new Set([...baseIds, ...kits])];
  }
  if (sp.get("dry") === "1") return Response.json({ products: ids.length, sample: (await charsFor(ids)).slice(0, 10) });
  let err = "";
  for (let i = 0; i < ids.length; i += 200) err = err || (await pushCharsToHoroshop(ids.slice(i, i + 200)));
  return Response.json({ products: ids.length, ok: !err, error: err || undefined });
}
