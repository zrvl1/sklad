import { createHash } from "crypto";
import { getUser } from "@/lib/auth";
import { fetchOrdersPageLive } from "@/lib/orders";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Телефон покупця з будь-якого поля заявки, що містить «phone» → останні 9 цифр (без +380/0)
function phoneOf(v: unknown, key = "", depth = 0): string | null {
  if (depth > 4 || v == null) return null;
  if (typeof v === "string" || typeof v === "number") {
    if (!/phone|tel/i.test(key)) return null;
    const d = String(v).replace(/\D/g, "");
    return d.length >= 9 ? d.slice(-9) : null;
  }
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = phoneOf(x, key, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const r = phoneOf(x, /phone|tel/i.test(k) ? k : key && /phone|tel/i.test(key) ? key : k, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

/**
 * Повторні покупці: ?page=N&from=YYYY-MM-DD — сторінка (100) заявок SalesDrive наживо.
 * Замість телефону — лише його хеш (12 символів), щоб згрупувати заявки одного покупця. ПІБ/телефони/адреси не віддаються.
 * JSON, лише читання, адмін.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("from") ?? "") ? sp.get("from")! : "2026-01-01";
  try {
    const r = await fetchOrdersPageLive({ page: String(page), "filter[statusId]": "__NOTDELETED__", "filter[orderTime][from]": `${from} 00:00:00` });
    const ids = r.data.map((o) => Number(o.id)).filter(Number.isFinite);
    const local = await db.sdOrder.findMany({ where: { id: { in: ids } }, select: { id: true, site: true } });
    const site = new Map(local.map((l) => [l.id, l.site]));
    const rows = r.data.map((o) => {
      const ph = phoneOf({ primaryContact: o.primaryContact, contacts: o.contacts, ord_delivery_data: o.ord_delivery_data });
      return {
        h: ph ? createHash("sha256").update(ph).digest("hex").slice(0, 12) : null,
        t: o.orderTime,
        s: Number(o.statusId),
        site: site.get(Number(o.id)) ?? null,
        a: Number(o.paymentAmount) || 0,
        pr: Number(o.profitAmount) || 0,
      };
    });
    return Response.json({ page, pagination: r.pagination, rows });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 503 });
  }
}
