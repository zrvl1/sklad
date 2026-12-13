import { getUser } from "@/lib/auth";
import { fetchOrdersPageLive } from "@/lib/orders";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Лише ці поля доставки віддаємо: місто, область, відділення-тип, статуси і дати. ПІБ/телефони/адреси — ні.
const SAFE = /(city|area|region|oblast|district|settlement|status|date|time|created|delivery_?type|provider|service|warehouse_?type|cost|weight|payer|redelivery|cod)/i;
const DENY = /(name|phone|fio|street|house|flat|address|recipient_?(contact|full)|email|comment|warehouse_?ref|ref$|description)/i;
const CITYISH = /(city|area|region|oblast|settlement)/i;

function pick(d: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) {
    if (v === null || v === undefined || v === "" || typeof v === "object") continue;
    if (!SAFE.test(k)) continue;
    if (DENY.test(k) && !CITYISH.test(k)) continue;
    out[k] = typeof v === "string" ? v.slice(0, 80) : v;
  }
  return out;
}

/**
 * Географія продажів: ?page=N&from=YYYY-MM-DD — одна сторінка (100) заявок із SalesDrive наживо.
 * ?probe=1 — назви ключів заявки та її даних доставки (без значень), щоб знайти потрібні поля.
 * JSON, лише читання, адмін.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("from") ?? "") ? sp.get("from")! : "2025-12-01";
  try {
    const r = await fetchOrdersPageLive({ page: String(page), "filter[statusId]": "__NOTDELETED__", "filter[orderTime][from]": `${from} 00:00:00` });
    if (sp.get("probe")) {
      const o = r.data[0] ?? {};
      const dd = ((o.ord_delivery_data ?? []) as Record<string, unknown>[])[0] ?? {};
      const nested: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(o)) if (v && typeof v === "object" && !Array.isArray(v)) nested[k] = Object.keys(v as object);
      return Response.json({ orderKeys: Object.keys(o), deliveryKeys: Object.keys(dd), deliverySafe: pick(dd), nested, pagination: r.pagination, metaKeys: Object.keys((r.meta as object) ?? {}) });
    }
    const ids = r.data.map((o) => Number(o.id)).filter(Number.isFinite);
    const local = await db.sdOrder.findMany({ where: { id: { in: ids } }, select: { id: true, saleDate: true, site: true, pack: { select: { packedAt: true } } } });
    const byId = new Map(local.map((l) => [l.id, l]));
    const rows = r.data.map((o) => {
      const dd = ((o.ord_delivery_data ?? []) as Record<string, unknown>[]).map(pick);
      const l = byId.get(Number(o.id));
      return { id: o.id, orderTime: o.orderTime, statusId: o.statusId, amount: o.paymentAmount, profit: o.profitAmount, site: l?.site ?? null, packedAt: l?.pack?.packedAt ?? null, saleDate: l?.saleDate ?? null, delivery: dd };
    });
    return Response.json({ page, pagination: r.pagination, rows });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 503 });
  }
}
