import crypto from "node:crypto";
import { backfillOrders, backfillState } from "@/lib/orders";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Кожні 2 хвилини: якщо йде фонове завантаження заявок — ще одна порція (8 сторінок по 100)
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || secret.length < 16 || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new Response("unauthorized", { status: 401 });
  }
  // Нові заявки в неробочий час → статус «Новий СМС» (автоSMS у SalesDrive)
  let afterHours: unknown = null;
  try {
    const { afterHoursCfg, nowAfterHours, runAfterHours } = await import("@/lib/afterHours");
    if ((await afterHoursCfg()).enabled && (await nowAfterHours())) afterHours = await runAfterHours();
  } catch (e) {
    afterHours = { error: e instanceof Error ? e.message : String(e) };
  }
  // Кеш заявок для «Повідомлення клієнту» — щоб список відкривався миттєво
  let messages: unknown = null;
  try {
    const { refreshMessageOrders } = await import("@/lib/messages");
    messages = await refreshMessageOrders();
  } catch (e) {
    messages = { error: e instanceof Error ? e.message : String(e) };
  }
  if (!(await backfillState())) return Response.json({ ok: true, idle: true, afterHours, messages });
  try {
    return Response.json({ ok: true, ...(await backfillOrders()) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
