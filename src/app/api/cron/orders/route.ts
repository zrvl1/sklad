import crypto from "node:crypto";
import { backfillOrders, backfillState } from "@/lib/orders";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Розклад (vercel.json, UTC): 8–17 за Києвом кожні 10 хв, 17–23 — кожні 5 хв (вечірні замовлення й автосмс), уночі кожні 30 хв —
// щоб база Neon могла «засинати» (безкоштовний ліміт 100 CU-год/міс).
// Якщо йде фонове завантаження заявок — ще одна порція (8 сторінок по 100).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || secret.length < 16 || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new Response("unauthorized", { status: 401 });
  }
  // Нові заявки в неробочий час → статус «Новий СМС» (автоSMS у SalesDrive)
  // Добовий ліміт SalesDrive — 1000 запитів списку заявок: тому не кожні 2 хв, а рідше
  const kyiv = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Kyiv" }));
  const minute = kyiv.getMinutes();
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
    // робочий час 8–21 — раз на 10 хв (між оновленнями заявки приходять вебхуком SalesDrive, якщо він налаштований)
    if (kyiv.getHours() >= 8 && kyiv.getHours() < 21 && minute % 10 < 2) messages = await refreshMessageOrders();
  } catch (e) {
    messages = { error: e instanceof Error ? e.message : String(e) };
  }
  // Характеристики новим товарам, яких ще не було на Хорошопі, — раз на годину вдень
  let hsChars: unknown = null;
  try {
    if (kyiv.getHours() >= 8 && kyiv.getHours() < 21 && minute < 10) {
      const { retryPendingHsChars } = await import("@/lib/hsChars");
      const { retryRenamedToHoroshop } = await import("@/lib/hsTexts");
      hsChars = { chars: await retryPendingHsChars(), names: await retryRenamedToHoroshop() };
    }
  } catch (e) {
    hsChars = { error: e instanceof Error ? e.message : String(e) };
  }
  if (!(await backfillState())) return Response.json({ ok: true, idle: true, afterHours, messages, hsChars });
  // Велике фонове завантаження заявок — лише вночі (22:00–07:00 за Києвом): вдень ліміт SalesDrive (10 запитів/хв)
  // потрібен для роботи — «Повідомлення клієнту», збирання, синхронізація.
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "Europe/Kyiv", hour: "numeric", hour12: false }));
  if (h >= 7 && h < 22) return Response.json({ ok: true, backfill: "paused until 22:00", afterHours, messages });
  try {
    return Response.json({ ok: true, ...(await backfillOrders()) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
