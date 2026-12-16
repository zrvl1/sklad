/**
 * Нові заявки в неробочий час: статус «Новий» → «Новий СМС» (у SalesDrive на цей статус стоїть автоSMS
 * «прийнято, опрацюємо з 10:00 і відправимо до 12:00»). Працює з крону кожні 2 хвилини.
 * Потрібен окремий ключ SalesDrive з правом змінювати заявки: SALESDRIVE_ORDERS_WRITE_KEY (лише у Vercel).
 */
import { getSetting, setSetting } from "./util";
import { fetchOrdersByStatusLive } from "./orders";

export type AfterHoursCfg = {
  enabled: boolean;
  fromStatusId: number | null; // «Новий»
  toStatusId: number | null; // «Новий СМС» (ввечері: «відправимо завтра до 18:00»)
  morningStatusId: number | null; // «Новий смс ранок» (з 00:00 до початку дня: «відправимо сьогодні до 18:00»); порожньо — як увечері
  weekdayEnd: string; // Пн–Пт: після цього часу — неробочий (за замовчуванням 17:30)
  weekendEnd: string; // Сб–Нд (16:00)
  start: string; // з цього часу робочий день (10:00)
};

export const DEFAULT_CFG: AfterHoursCfg = { enabled: false, fromStatusId: null, toStatusId: null, morningStatusId: null, weekdayEnd: "17:30", weekendEnd: "16:00", start: "09:00" };

export async function afterHoursCfg(): Promise<AfterHoursCfg> {
  try {
    return { ...DEFAULT_CFG, ...(JSON.parse((await getSetting("afterHoursCfg")) ?? "{}") as Partial<AfterHoursCfg>) };
  } catch {
    return DEFAULT_CFG;
  }
}

export const writeKeyConfigured = () => Boolean(process.env.SALESDRIVE_URL && process.env.SALESDRIVE_ORDERS_WRITE_KEY);

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Київський час з «2026-11-22 21:30:00» (так SalesDrive віддає orderTime) або з Date */
function kyivParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return { day: get("weekday"), min: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** Чи час (київський) неробочий: після кінця дня або до початку. Для ночі важить день, коли закінчився попередній робочий день. */
export function isAfterHours(cfg: AfterHoursCfg, day: string, min: number) {
  const weekend = day === "Sat" || day === "Sun";
  const end = mins(weekend ? cfg.weekendEnd : cfg.weekdayEnd);
  return min >= end || min < mins(cfg.start);
}

function orderKyiv(orderTime: string): { day: string; min: number } | null {
  // SalesDrive дає локальний (київський) час без зони
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(orderTime);
  if (!m) return null;
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)); // полудень — щоб день тижня не з’їхав
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(date);
  return { day, min: Number(m[4]) * 60 + Number(m[5]) };
}

async function sdUpdateStatus(id: number, statusId: number) {
  const url = process.env.SALESDRIVE_URL!.replace(/\/+$/, "");
  const res = await fetch(`${url}/api/order/update/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Api-Key": process.env.SALESDRIVE_ORDERS_WRITE_KEY! },
    body: JSON.stringify({ id, data: { statusId } }),
    cache: "no-store",
  });
  const text = await res.text();
  let ok = res.ok;
  try {
    const j = JSON.parse(text) as { status?: string; success?: boolean };
    if (j.status === "error" || j.success === false) ok = false;
  } catch {
    /* не JSON — дивимось лише на код */
  }
  return { ok, status: res.status, text: text.slice(0, 300) };
}

/** Телефон контакту заявки (лише цифри, останні 9) — для порівняння повторних заявок */
function phoneOf(o: Record<string, unknown>): string {
  const c = (o.primaryContact ?? (Array.isArray(o.contacts) ? o.contacts[0] : null) ?? {}) as Record<string, unknown>;
  const raw = Array.isArray(c.phone) ? c.phone[0] : c.phone;
  const d = String(raw ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}

export type AfterHoursLog = { at: string; id: number; ok: boolean; info: string };

/** dryRun — лише показати, які заявки змінились би */
export async function runAfterHours(dryRun = false): Promise<{ checked: number; changed: AfterHoursLog[]; skipped?: string }> {
  const cfg = await afterHoursCfg();
  if (!dryRun && !cfg.enabled) return { checked: 0, changed: [], skipped: "вимкнено" };
  if (!cfg.fromStatusId || !cfg.toStatusId) return { checked: 0, changed: [], skipped: "не вибрано статуси" };
  if (!dryRun && !writeKeyConfigured()) return { checked: 0, changed: [], skipped: "немає SALESDRIVE_ORDERS_WRITE_KEY" };
  const orders = await fetchOrdersByStatusLive([cfg.fromStatusId]);
  // SMS іде в момент зміни статусу, тож «сьогодні/завтра» рахуємо від поточного часу: після півночі й до початку дня — ранковий статус
  const now = kyivParts(new Date());
  const morning = Boolean(cfg.morningStatusId) && now.min < mins(cfg.start);
  const target = morning ? cfg.morningStatusId! : cfg.toStatusId;
  const smsStatuses = [cfg.toStatusId, ...(cfg.morningStatusId ? [cfg.morningStatusId] : [])];
  const ageOf = (o: Record<string, unknown>) => Date.now() - new Date(String(o.orderTime).replace(" ", "T") + "+02:00").getTime();
  // Клієнт, якому за останні 18 год уже пішло SMS (його заявка вже в «Новий СМС»), вдруге SMS не отримує:
  // друга заявка лишається в «Новий» — менеджер побачить обидві зранку. Телефони ніде не зберігаються.
  const hasCandidates = orders.some((o) => {
    const t = orderKyiv(String(o.orderTime ?? ""));
    return t && isAfterHours(cfg, t.day, t.min) && ageOf(o) <= 18 * 3600_000;
  });
  // другий запит (заявки в «Новий СМС») — лише коли є що переводити: бережемо добовий ліміт SalesDrive
  const smsPhones = new Set(
    hasCandidates ? (await fetchOrdersByStatusLive(smsStatuses)).filter((o) => ageOf(o) <= 18 * 3600_000).map(phoneOf).filter(Boolean) : []
  );
  // старіші заявки першими — SMS отримує перша заявка клієнта
  orders.sort((a, b) => String(a.orderTime ?? "").localeCompare(String(b.orderTime ?? "")));
  const out: AfterHoursLog[] = [];
  for (const o of orders) {
    const id = Number(o.id);
    const t = orderKyiv(String(o.orderTime ?? ""));
    if (!id || !t || !isAfterHours(cfg, t.day, t.min)) continue;
    // лише свіжі (до 18 год) — старі «Нові» менеджер опрацьовує сам
    if (ageOf(o) > 18 * 3600_000) continue;
    const phone = phoneOf(o);
    if (phone && smsPhones.has(phone)) {
      if (dryRun) out.push({ at: new Date().toISOString(), id, ok: true, info: "пропущено: цьому клієнту SMS уже надіслано (повторна заявка)" });
      continue;
    }
    if (phone) smsPhones.add(phone);
    if (dryRun) {
      out.push({ at: new Date().toISOString(), id, ok: true, info: `змінилась би → ${morning ? "ранковий" : "вечірній"} статус (заявка ${String(o.orderTime).slice(0, 16)})` });
      continue;
    }
    const r = await sdUpdateStatus(id, target);
    out.push({ at: new Date().toISOString(), id, ok: r.ok, info: r.ok ? (morning ? "статус змінено (ранок)" : "статус змінено") : `SalesDrive ${r.status}: ${r.text}` });
  }
  if (!dryRun && out.length) {
    let log: AfterHoursLog[] = [];
    try {
      log = JSON.parse((await getSetting("afterHoursLog")) ?? "[]");
    } catch {}
    await setSetting("afterHoursLog", JSON.stringify([...out, ...log].slice(0, 30)));
  }
  return { checked: orders.length, changed: out };
}

/** Чи зараз неробочий час (щоб крон не смикав SalesDrive вдень) */
export async function nowAfterHours() {
  const cfg = await afterHoursCfg();
  const k = kyivParts(new Date());
  return isAfterHours(cfg, k.day, k.min);
}
