import { getUser } from "@/lib/auth";
import { getSetting } from "@/lib/util";
import { sksCall } from "@/lib/sks";

export const dynamic = "force-dynamic";

/** Діагностика API SKS: зразок сирих даних останнього завантаження (лише адміністратор) */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  // ?q=слова — пошук у SKS (не частіше разу на хвилину), сирі дані перших 3 товарів
  const q = new URL(req.url).searchParams.get("q");
  if (q) {
    try {
      const j = await sksCall("keywordSearch", { keywords: q });
      return Response.json({ keys: Object.keys(j), sample: ((j.products ?? []) as unknown[]).slice(0, 3) });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
    }
  }
  return new Response((await getSetting("sksSample")) ?? "null", { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
