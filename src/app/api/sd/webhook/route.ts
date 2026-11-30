import { db } from "@/lib/db";
import { fieldOptions, cachedStatuses } from "@/lib/orders";
import { listStatusIds, parseOrder } from "@/lib/messages";
import { getSetting, setSetting } from "@/lib/util";

export const dynamic = "force-dynamic";

/**
 * Вебхук SalesDrive (нова заявка / зміна заявки / зміна статусу): оновлює список «Повідомлення клієнту»
 * без запитів до API SalesDrive (у SalesDrive добовий ліміт 1000 запитів списку заявок).
 * Адреса з секретним ключем: /api/sd/webhook?key=… (ключ — у «Повідомлення клієнту → Шаблони й контакти»).
 */
export async function POST(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const saved = await getSetting("sdWebhookKey");
  if (!saved || key.length < 16 || key !== saved) return new Response("forbidden", { status: 403 });

  let body: unknown = null;
  const text = await req.text();
  try {
    body = JSON.parse(text);
  } catch {
    // інколи вебхуки приходять як form-urlencoded з полем data=JSON
    const f = new URLSearchParams(text);
    try {
      body = JSON.parse(f.get("data") ?? f.get("json") ?? "null");
    } catch {
      body = null;
    }
  }
  const b = (body ?? {}) as Record<string, unknown>;
  let o = (b.data ?? b.order ?? b) as Record<string, unknown> | Record<string, unknown>[];
  if (Array.isArray(o)) o = o[0] ?? {};
  const order = o as Record<string, unknown>;
  // для діагностики — лише назви полів і подія, без даних клієнта
  await setSetting(
    "sdWebhookLast",
    JSON.stringify({ at: new Date().toISOString(), keys: Object.keys(b).slice(0, 20), orderKeys: Object.keys(order).slice(0, 40), info: b.info ?? null })
  );
  const id = Number(order.id);
  if (!id) return Response.json({ ok: true, skipped: "no order id" });

  const ids = await listStatusIds(await cachedStatuses());
  const info = parseOrder(order, await fieldOptions());
  if (info.statusId && ids.includes(info.statusId)) {
    await db.messageOrder.upsert({
      where: { id },
      create: { id, statusId: info.statusId, time: info.time, info },
      update: { statusId: info.statusId, time: info.time, info },
    });
  } else if (info.statusId) {
    await db.messageOrder.deleteMany({ where: { id } });
  }
  return Response.json({ ok: true });
}
