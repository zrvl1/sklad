import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { productContext, saveDrafts } from "@/lib/cardgen";

export const dynamic = "force-dynamic";

/** GET ?top=30 або ?ids=1,2 — дані товарів для генерації карток (лише адміністратор) */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  let ids = (sp.get("ids") ?? "").split(",").map(Number).filter(Boolean);
  if (!ids.length) {
    const top = Math.min(60, Number(sp.get("top")) || 30);
    const skip = Math.max(0, Number(sp.get("skip")) || 0);
    const since = new Date(Date.now() - 365 * 864e5);
    const sold = await db.sdOrderLine.groupBy({
      by: ["productId"],
      where: { productId: { not: null }, order: { orderTime: { gte: since } } },
      _sum: { qty: true },
      orderBy: { _sum: { qty: "desc" } },
      take: 400,
    });
    const has = new Set((await db.cardDraft.findMany({ select: { productId: true } })).map((d) => d.productId));
    const alive = new Set(
      (await db.product.findMany({ where: { id: { in: sold.map((s) => s.productId as number) }, deletedAt: null, baseProductId: null, sdId: { not: null } }, select: { id: true } })).map((p) => p.id),
    );
    ids = sold.map((s) => s.productId as number).filter((id) => alive.has(id) && !has.has(id)).slice(skip, skip + top);
  }
  return Response.json(await productContext(ids));
}

/** POST [{id, nameUa, nameRu, kwUa, kwRu, seoTitleUa, seoTitleRu, seoDescUa, seoDescRu, note}] — зберегти чернетки */
export async function POST(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body)) return Response.json({ error: "очікується масив" }, { status: 400 });
  return Response.json({ saved: await saveDrafts(body.slice(0, 100)) });
}
