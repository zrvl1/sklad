import { db } from "./db";
import { cachedStatuses } from "./orders";
import { getSetting, setSetting } from "./util";
import type { MoneyKind } from "./finance-consts";
export * from "./finance-consts";

/** Які статуси заявок вважаються продажем (налаштовується у «Звіт: продажі»; за замовчуванням — «Продаж»/«Продано») */
export async function saleStatusFilter() {
  const [statuses, raw] = await Promise.all([cachedStatuses(), getSetting("saleStatuses")]);
  const saved: number[] = raw ? JSON.parse(raw) : [];
  const ids = saved.length ? saved : statuses.filter((s) => /прода[нж]/i.test(s.name)).map((s) => s.id);
  return ids.length ? { statusId: { in: ids } } : {};
}

/** Підсумки місяця: прибуток і рух грошей */
export const PROSALE_TOPUP = "Реклама: Prom ProSale";

export async function monthSummary(from: Date, to: Date) {
  const statusFilter = await saleStatusFilter();
  const [orders, receipts, money] = await Promise.all([
    db.sdOrder.aggregate({
      where: { ...statusFilter, OR: [{ saleDate: { gte: from, lt: to } }, { saleDate: null, orderTime: { gte: from, lt: to } }] },
      _sum: { amount: true, costAmount: true, profit: true, commission: true },
      _count: true,
    }),
    db.receipt.findMany({
      where: { status: "posted", date: { gte: from, lt: to } },
      select: { id: true, total: true, deliveryCost: true, paidEarlier: true, date: true, supplier: { select: { ledgerFrom: true } } },
    }),
    db.expense.groupBy({ by: ["kind"], where: { date: { gte: from, lt: to } }, _sum: { amount: true } }),
  ]);
  const k = (kind: MoneyKind) => money.find((m) => m.kind === kind)?._sum.amount ?? 0;
  const revenue = orders._sum.amount ?? 0;
  const cogs = orders._sum.costAmount ?? 0;
  const commission = orders._sum.commission ?? 0;
  // рахуємо самі: виручка − собівартість − комісія Prom (прибуток SalesDrive уже містить мінус комісію — не віднімати двічі)
  const gross = revenue - cogs - commission;
  // Поповнення балансу Prom (стаття «Реклама: Prom ProSale») — це передоплата, з якої Prom списує ту саму комісію за замовлення.
  // Комісія вже віднята по кожному проданому замовленню, тож поповнення в прибутку не віднімаємо (інакше двічі).
  const prosale = money.length
    ? ((await db.expense.aggregate({ where: { kind: "expense", category: PROSALE_TOPUP, date: { gte: from, lt: to } }, _sum: { amount: true } }))._sum.amount ?? 0)
    : 0;
  const expense = k("expense") - prosale;
  const net = gross + k("income") - expense;
  // гроші за товар: приходи, оплачені при отриманні (без «оплачено раніше» і без боргу постачальнику),
  // плюс реальні оплати постачальникам з боргом (у гривнях, як купили валюту/віддали готівку)
  const onCredit = (r: (typeof receipts)[number]) => Boolean(r.supplier?.ledgerFrom && r.date >= r.supplier.ledgerFrom);
  const paidOnReceipt = receipts.filter((r) => !r.paidEarlier && !onCredit(r)).reduce((s, r) => s + r.total, 0);
  // доставку від постачальника платять перевізнику одразу — навіть якщо товар у борг
  // доставка, записана окремою витратою при проведенні приходу (нотатка «… (#id)»), уже є у витратах — не рахуємо двічі
  const asExpense = new Set(
    (await db.expense.findMany({ where: { category: "Доставка товару від постачальника", note: { contains: "(#" } }, select: { note: true } }))
      .map((e) => Number(/\(#(\d+)\)/.exec(e.note ?? "")?.[1]))
      .filter(Boolean),
  );
  const delivery = receipts.filter((r) => !r.paidEarlier && !asExpense.has(r.id)).reduce((s, r) => s + (r.deliveryCost ?? 0), 0);
  const supplierPaid = (await db.supplierPayment.aggregate({ where: { date: { gte: from, lt: to } }, _sum: { uah: true } }))._sum.uah ?? 0;
  const purchases = Math.round((paidOnReceipt + supplierPaid + delivery) * 100) / 100;
  const cashIn = revenue + k("income") + k("invest");
  // у грошах Prom забирає не «комісію», а реальні поповнення балансу; якщо їх не вносили — беремо комісію як оцінку
  const cashProm = prosale > 0 ? prosale : commission;
  const cashOut = purchases + cashProm + expense + k("owner");
  return {
    sales: orders._count,
    revenue,
    cogs,
    commission,
    gross,
    income: k("income"),
    expense,
    prosale,
    cashProm,
    net,
    owner: k("owner"),
    invest: k("invest"),
    purchases,
    receipts: receipts.length,
    receiptsCounted: receipts.filter((r) => !r.paidEarlier && !onCredit(r)).length,
    supplierPaid,
    cashIn,
    cashOut,
    cashNet: cashIn - cashOut,
  };
}

/** Вартість складу за собівартістю зараз (лише основні товари; картки-комплекти — це той самий товар) */
export async function stockValueNow() {
  const rows = await db.stockBalance.findMany({
    where: { qty: { gt: 0 }, product: { deletedAt: null, baseProductId: null } },
    select: { qty: true, product: { select: { cost: true } } },
  });
  let value = 0;
  let qty = 0;
  let noCost = 0;
  for (const r of rows) {
    qty += r.qty;
    if (r.product.cost > 0) value += r.qty * r.product.cost;
    else noCost += r.qty;
  }
  return { value: Math.round(value * 100) / 100, qty, noCost };
}

/**
 * Знімок вартості складу на 1-ше число місяця (зберігається один раз за місяць: денний крон і перший перегляд сторінки).
 * Кінець місяця = знімок на початок наступного.
 */
export async function ensureStockSnapshot(date = new Date()) {
  const key = `stockValue:${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const have = await getSetting(key);
  if (have) return JSON.parse(have) as { at: string; value: number; qty: number; noCost: number };
  const v = { at: new Date().toISOString(), ...(await stockValueNow()) };
  await setSetting(key, JSON.stringify(v));
  return v;
}

export async function stockSnapshot(month: string) {
  const raw = await getSetting(`stockValue:${month}`);
  return raw ? (JSON.parse(raw) as { at: string; value: number; qty: number; noCost: number }) : null;
}

/** Куди приходять гроші за заявку — за способом оплати з SalesDrive */
export function payAccount(method: string | null | undefined): string {
  const m = (method ?? "").toLowerCase();
  if (!m) return "Спосіб оплати не вказано";
  if (/наклад|післяплат|при отрим|cod|novapay|нова ?пошт/.test(m)) return "NovaPay (післяплата)";
  if (/пром|prom/.test(m)) return "Картка (Пром-оплата)";
  if (/mono|моно|plata/.test(m)) return "Рахунок Моно (mono оплата)";
  return `Інше: ${method}`;
}

export type Inflow = { account: string; methods: string[]; sold: number; soldSum: number; commission: number; transit: number; transitSum: number };

/**
 * Надходження за місяць по рахунках: продані заявки (як у «Прибутку») за способом оплати
 * і ті, що ще в дорозі (відправлені, без дати продажу, за 45 днів).
 */
export async function inflowsByAccount(from: Date, to: Date, withTransit: boolean): Promise<Inflow[]> {
  const statusFilter = await saleStatusFilter();
  const statuses = await cachedStatuses();
  const sentIds = statuses.filter((s) => /відправ|дороз|прибув|відділен|отрима/i.test(s.name) && !/прода[нж]|відмов|поверн/i.test(s.name)).map((s) => s.id);
  const [sold, transit] = await Promise.all([
    db.sdOrder.groupBy({
      by: ["payMethod"],
      // гроші приходять, коли посилку отримали: за датою продажу (якщо її немає — за датою заявки)
      where: { ...statusFilter, OR: [{ saleDate: { gte: from, lt: to } }, { saleDate: null, orderTime: { gte: from, lt: to } }] },
      _sum: { amount: true, commission: true },
      _count: { _all: true },
    }),
    withTransit && sentIds.length
      ? db.sdOrder.groupBy({
          by: ["payMethod"],
          where: { saleDate: null, statusId: { in: sentIds }, orderTime: { gte: new Date(Date.now() - 45 * 864e5) } },
          _sum: { amount: true },
          _count: { _all: true },
        })
      : Promise.resolve([] as { payMethod: string | null; _sum: { amount: number | null }; _count: { _all: number } }[]),
  ]);
  const m = new Map<string, Inflow>();
  const get = (method: string | null) => {
    const account = payAccount(method);
    let v = m.get(account);
    if (!v) m.set(account, (v = { account, methods: [], sold: 0, soldSum: 0, commission: 0, transit: 0, transitSum: 0 }));
    if (method && !v.methods.includes(method)) v.methods.push(method);
    return v;
  };
  for (const r of sold) {
    const v = get(r.payMethod);
    v.sold += r._count._all;
    v.soldSum += r._sum.amount ?? 0;
    v.commission += r._sum.commission ?? 0;
  }
  for (const r of transit) {
    const v = get(r.payMethod);
    v.transit += r._count._all;
    v.transitSum += r._sum.amount ?? 0;
  }
  return [...m.values()].sort((a, b) => b.soldSum + b.transitSum - (a.soldSum + a.transitSum));
}
