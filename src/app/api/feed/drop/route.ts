import crypto from "node:crypto";
import { getSetting } from "@/lib/util";
import { dropYml } from "@/lib/drop";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** YML для імпорту товарів на дроп-сайт (Horoshop / Prom): товари постачальника з вибраних категорій з нашими цінами. Доступ за секретним ключем. */
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const expected = (await getSetting("dropFeedKey")) ?? "";
  if (expected.length < 20 || key.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(expected))) {
    return new Response("forbidden", { status: 403 });
  }
  return new Response(await dropYml(), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
