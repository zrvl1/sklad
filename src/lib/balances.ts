// Залишки на 1 число місяця: гроші на рахунках і в сервісах, гроші в дорозі, розрахунки з постачальниками, незакриті заявки
import { getSetting, setSetting } from "@/lib/util";

export const BAL_GROUPS = {
  money: { title: "Гроші (рахунки, картки, готівка)", rows: ["Рахунок ФОП", "NovaPay (післяплата)", "Картка (Пром-оплата)", "Готівка / каса"] },
  transit: {
    title: "Гроші в дорозі (ще не надійшли)",
    rows: ["Нова пошта: накладені платежі в дорозі", "NovaPay / НП: до виплати", "Prom: Пром-оплата до виплати"],
  },
  services: {
    title: "Передоплачено сервісам (баланси)",
    rows: ["Google Ads — Horoshop (баланс)", "Google Ads — Prom (баланс)", "Prom: баланс / тариф", "SalesDrive: баланс", "SMS: баланс", "Horoshop: оплачено наперед"],
  },
  suppliers: {
    title: "Постачальники (передоплата +, борг −)",
    rows: ["TATA", "mot-o", "Інші постачальники"],
  },
} as const;
export type BalGroup = keyof typeof BAL_GROUPS;

export type BalRow = { group: BalGroup; name: string; amount: number; note?: string };
export type Balances = { rows: BalRow[]; orders?: string; savedAt?: string; by?: string };

const key = (month: string) => `openBal:${month}`;

export async function loadBalances(month: string): Promise<Balances | null> {
  try {
    const v = await getSetting(key(month));
    return v ? (JSON.parse(v) as Balances) : null;
  } catch {
    return null;
  }
}
export async function saveBalances(month: string, b: Balances) {
  await setSetting(key(month), JSON.stringify(b));
}
export function sumGroup(b: Balances | null, g: BalGroup) {
  return (b?.rows ?? []).filter((r) => r.group === g).reduce((s, r) => s + r.amount, 0);
}
/** Живі гроші = рахунки + в дорозі (сервіси й постачальники окремо) */
export function cashTotal(b: Balances | null) {
  return sumGroup(b, "money") + sumGroup(b, "transit");
}
