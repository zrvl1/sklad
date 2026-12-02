import { getUser } from "@/lib/auth";
import { getSetting } from "@/lib/util";

export const dynamic = "force-dynamic";

/** Діагностика API SKS: зразок сирих даних останнього завантаження (лише адміністратор) */
export async function GET() {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  return new Response((await getSetting("sksSample")) ?? "null", { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
