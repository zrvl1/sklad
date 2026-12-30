import { db } from "./db";
import { saleStatusFilter } from "./finance";
import { getSetting, setSetting } from "./util";

/**
 * «Звірка зараз»: власник вписує, скільки грошей на кожному рахунку, а «Склад» рахує,
 * скільки мало б бути від попередньої звірки: + гроші за отримані посилки (за способом оплати),
 * − витрати / особисте / оплати постачальникам, ± перекази між рахунками.
 */

export const RECON_ACCOUNTS = [
  { key: "novapay", name: "NovaPay (рахунок ФОП)", hint: "післяплати, оплати на рахунок; витрати «з рахунку ФОП»" },
  { key: "card", name: "Картки (Пром-оплата)", hint: "усі картки — однією сумою" },
  { key: "cash", name: "Готівка", hint: "" },
] as const;
export type AccKey = (typeof RECON_ACCOUNTS)[number]["key"];
const KEYS = RECON_ACCOUNTS.map((a) => a.key) as AccKey[];

/** Рахунок із запису «Гроші за місяць» (поле «Рахунок» / «Куди») */
export function accOf(name: string | null | undefined): AccKey | null {
  const s = (name ?? "").toLowerCase();
  if (!s) return null;
  if (/nova ?pay|новапей|нова ?пей|післяплат/.test(s)) return "novapay";
  if (/готів|кас[аи]|cash/.test(s)) return "cash";
  if (/картк|card|пром/.test(s)) return "card";
  // рахунок ФОП = рахунок NovaPay (туди ж приходять післяплати)
  if (/моно|mono|фоп|рахунок/.test(s)) return "novapay";
  return null;
}

/** Куди приходять гроші за заявку — за способом оплати з SalesDrive */
export function accOfPayMethod(method: string | null | undefined): AccKey | null {
  const m = (method ?? "").toLowerCase();
  if (!m) return null;
  if (/наклад|післяплат|при отрим|cod|novapay|нова ?пошт/.test(m)) return "novapay";
  // mono оплата приходить на рахунок Моно, звідти її переносять на картку Пром-оплати
  if (/пром|prom|карт|mono|моно|plata/.test(m)) return "card";
  if (/онлайн|liqpay|передоплат|безготів|рахун|iban/.test(m)) return "novapay";
  return null;
}

export type Recon = {
  at: string; // ISO
  by: string;
  actual: Partial<Record<AccKey, number>>;
  expected?: Partial<Record<AccKey, number>>; // що мало б бути (від попередньої звірки)
  unassigned?: number; // рух без рахунку (оплати постачальникам, витрати без рахунку)
};

export async function recons(): Promise<Recon[]> {
  try {
    return JSON.parse((await getSetting("recons")) ?? "[]");
  } catch {
    return [];
  }
}

/**
 * Позначити час, коли заявка стала «Продаж» (SalesDrive дату продажу часто не дає).
 * Перший раз — старим продажам ставимо дату заявки, щоб вони не потрапили в «надійшло зараз».
 */
export async function markSaleSeen() {
  const sf = await saleStatusFilter();
  const ids = (sf as { statusId?: { in: number[] } }).statusId?.in ?? [];
  if (!ids.length) return 0;
  if (!(await getSetting("saleSeenInit"))) {
    await db.$executeRawUnsafe(
      `UPDATE "SdOrder" SET "saleSeenAt" = COALESCE("saleDate", "orderTime") WHERE "saleSeenAt" IS NULL AND "statusId" IN (${ids.map(Number).join(",")})`,
    );
    await setSetting("saleSeenInit", new Date().toISOString());
    return 0;
  }
  const r = await db.sdOrder.updateMany({ where: { statusId: { in: ids }, saleSeenAt: null }, data: { saleSeenAt: new Date() } });
  return r.count;
}

export type Moves = {
  received: Record<AccKey, number>;
  receivedCount: Record<AccKey, number>;
  receivedUnknown: number; // заявки без способу оплати
  out: Record<AccKey, number>; // витрати, особисте
  inn: Record<AccKey, number>; // інший дохід, вкладення, перекази «сюди»
  transferOut: Record<AccKey, number>;
  unassigned: number; // постачальникам, витрати без рахунку (мінус)
  lines: { when: Date; text: string; acc: AccKey | null; amount: number }[];
  /** заявки, що стали «Продаж» за період: для звірки з випискою */
  orders: { id: number; amount: number; payMethod: string | null; acc: AccKey | null; seenAt: Date; saleDate: Date | null }[];
};

const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0])) as Record<AccKey, number>;

/** Рух грошей між двома моментами */
export async function movesBetween(from: Date, to: Date): Promise<Moves> {
  const m: Moves = { received: zero(), receivedCount: zero(), receivedUnknown: 0, out: zero(), inn: zero(), transferOut: zero(), unassigned: 0, lines: [], orders: [] };
  const sf = await saleStatusFilter();
  const [orders, money, payments, receipts] = await Promise.all([
    db.sdOrder.findMany({
      where: { ...sf, saleSeenAt: { gt: from, lte: to } },
      select: { id: true, amount: true, payMethod: true, saleSeenAt: true, saleDate: true },
    }),
    db.expense.findMany({ where: { createdAt: { gt: from, lte: to } }, orderBy: { createdAt: "asc" } }),
    db.supplierPayment.findMany({ where: { createdAt: { gt: from, lte: to } }, include: { supplier: { select: { name: true } } } }),
    db.receipt.findMany({
      where: { status: "posted", postedAt: { gt: from, lte: to } },
      select: { number: true, total: true, deliveryCost: true, paidEarlier: true, date: true, postedAt: true, supplier: { select: { name: true, ledgerFrom: true } } },
    }),
  ]);
  for (const o of orders) {
    const k = accOfPayMethod(o.payMethod);
    if (k) {
      m.received[k] += o.amount;
      m.receivedCount[k]++;
    } else m.receivedUnknown += o.amount;
    m.orders.push({ id: o.id, amount: o.amount, payMethod: o.payMethod, acc: k, seenAt: o.saleSeenAt!, saleDate: o.saleDate });
  }
  // запис, внесений заднім числом (дата раніше за день попередньої звірки), уже «сидить» у тодішньому фактичному залишку
  const fromDay = new Date(new Date(from).toLocaleDateString("sv-SE", { timeZone: "Europe/Kyiv" }) + "T00:00:00+02:00");
  for (const e of money) {
    if (e.category === "Курсова різниця") continue; // це облік, не рух грошей (оплата постачальнику врахована окремо)
    if (e.date < fromDay) continue;
    const k = accOf(e.account);
    const when = e.createdAt;
    if (e.kind === "transfer") {
      const to2 = accOf(e.category);
      if (k) m.transferOut[k] += e.amount;
      if (to2) m.inn[to2] += e.amount;
      m.lines.push({ when, text: `Переказ ${e.account ?? "?"} ${e.category}`, acc: k, amount: 0 });
      continue;
    }
    const sign = e.kind === "income" || e.kind === "invest" ? 1 : -1;
    if (k) (sign > 0 ? m.inn : m.out)[k] += e.amount;
    else m.unassigned += sign * e.amount;
    m.lines.push({ when, text: e.category, acc: k, amount: sign * e.amount });
  }
  for (const p of payments) {
    m.unassigned -= p.uah;
    m.lines.push({ when: p.createdAt, text: `Оплата постачальнику ${p.supplier.name}`, acc: null, amount: -p.uah });
  }
  // доставку від постачальника (коли вона не в собівартості) «Склад» записує окремою витратою — тут її не дублюємо
  const deliveryInCost = (await getSetting("deliveryMode")) === "cost";
  for (const r of receipts) {
    if (r.paidEarlier) continue;
    const onCredit = Boolean(r.supplier?.ledgerFrom && r.date >= r.supplier.ledgerFrom);
    const paid = (onCredit ? 0 : r.total) + (deliveryInCost ? r.deliveryCost ?? 0 : 0);
    if (!paid) continue;
    m.unassigned -= paid;
    m.lines.push({ when: r.postedAt ?? r.date, text: `Прихід ${r.number}${r.supplier ? " · " + r.supplier.name : ""}`, acc: null, amount: -paid });
  }
  return m;
}

export function expectedFrom(prev: Recon, mv: Moves) {
  const exp = {} as Record<AccKey, number>;
  for (const k of KEYS) {
    exp[k] = Math.round(((prev.actual[k] ?? 0) + mv.received[k] - mv.out[k] + mv.inn[k] - mv.transferOut[k]) * 100) / 100;
  }
  return exp;
}

export async function saveRecon(r: Recon) {
  const list = await recons();
  list.push(r);
  await setSetting("recons", JSON.stringify(list.slice(-60)));
}

export async function deleteLastRecon() {
  const list = await recons();
  list.pop();
  await setSetting("recons", JSON.stringify(list));
}
