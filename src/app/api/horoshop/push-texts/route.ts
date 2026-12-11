import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { pushTextsToHoroshop } from "@/lib/hsTexts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Назви, описи й бренди → Хорошоп через API. Лише адміністратор.
 * ?ids=1,2,3 — конкретні товари; ?hours=6 — усі, чиї тексти змінювали за останні N годин.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  let ids = (sp.get("ids") ?? "").split(",").map(Number).filter(Boolean);
  if (!ids.length) {
    const hours = Math.min(24 * 30, Number(sp.get("hours")) || 6);
    ids = (
      await db.product.findMany({ where: { deletedAt: null, textEditedAt: { gte: new Date(Date.now() - hours * 3600e3) } }, select: { id: true } })
    ).map((p) => p.id);
  }
  const err = await pushTextsToHoroshop(ids, { name: true, description: true });
  return Response.json({ products: ids.length, ok: !err, error: err || undefined });
}
