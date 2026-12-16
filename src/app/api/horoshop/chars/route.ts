import { getUser } from "@/lib/auth";
import { hsGetProduct, hsSetCharacteristics, isHoroshopConfigured } from "@/lib/horoshop";

export const dynamic = "force-dynamic";

/** Перевірка запису характеристик у Хорошоп. POST {article, characteristics} → лог імпорту і що тепер у товарі. Лише адміністратор. */
export async function POST(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  if (!isHoroshopConfigured()) return Response.json({ error: "Хорошоп API не налаштовано" }, { status: 400 });
  const b = (await req.json()) as { article?: string; characteristics?: Record<string, unknown> };
  if (!b.article || !b.characteristics) return Response.json({ error: "потрібні article і characteristics" }, { status: 400 });
  try {
    const r = await hsSetCharacteristics([{ article: b.article, characteristics: b.characteristics }]);
    const p = await hsGetProduct(b.article);
    return Response.json({ ...r, now: p?.characteristics });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
