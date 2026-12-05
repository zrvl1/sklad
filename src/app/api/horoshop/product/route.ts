import { getUser } from "@/lib/auth";
import { hsGetProduct, isHoroshopConfigured } from "@/lib/horoshop";

export const dynamic = "force-dynamic";

/** ?article=<ID SalesDrive> — подивитися товар у Хорошопі (назва, SEO, посилання). Лише адміністратор. */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  if (!isHoroshopConfigured()) return Response.json({ error: "Хорошоп API не налаштовано" }, { status: 400 });
  const article = new URL(req.url).searchParams.get("article") ?? "";
  try {
    return Response.json(await hsGetProduct(article));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
