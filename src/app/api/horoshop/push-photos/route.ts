import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { productImages } from "@/lib/images";
import { hsGetImages, hsSetImages, isHoroshopConfigured } from "@/lib/horoshop";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Відправити в Хорошоп фото всіх товарів, де є фото, завантажені в додаток (/img/…). Лише адміністратор. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  if (!isHoroshopConfigured()) return Response.json({ error: "Не задано HOROSHOP_LOGIN / HOROSHOP_PASSWORD у Vercel" }, { status: 400 });
  // ?check=<артикул> — лише подивитися, які фото в товару зараз у Хорошопі
  const check = new URL(req.url).searchParams.get("check");
  if (check) {
    try {
      return Response.json(await hsGetImages(check));
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
    }
  }
  const prods = await db.product.findMany({ where: { sdId: { not: null }, images: { contains: "/img/" }, deletedAt: null }, select: { sdId: true, images: true } });
  const items = prods.map((p) => ({ article: p.sdId!, urls: productImages(p.images) })).filter((i) => i.urls.length);
  try {
    const r = await hsSetImages(items);
    return Response.json({ products: items.length, ok: r.ok, errors: r.errors.slice(0, 50) });
  } catch (e) {
    return Response.json({ products: items.length, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
