import { getUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Фото з іншого сайту через наш домен — щоб редактор розмітки міг його домалювати й зберегти (лише для користувачів додатку) */
export async function GET(req: Request) {
  if (!(await getUser())) return new Response("unauthorized", { status: 401 });
  const u = new URL(req.url).searchParams.get("u") ?? "";
  if (!/^https?:\/\//i.test(u)) return new Response("bad url", { status: 400 });
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  const type = r.headers.get("content-type") ?? "";
  if (!r.ok || !type.startsWith("image/")) return new Response("not an image", { status: 400 });
  const buf = await r.arrayBuffer();
  if (buf.byteLength > 10 * 1024 * 1024) return new Response("too big", { status: 400 });
  return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=600" } });
}
