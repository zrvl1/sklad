"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { logAction, num, str } from "@/lib/util";

const back = (q: string) => {
  revalidatePath("/reports/expenses");
  revalidatePath("/reports/sales");
  redirect(`/reports/expenses?${q}`);
};

/** Витрата за період: реклама, комісії, доставка тощо. Дата — день, до якого місяця вона відноситься */
export async function addExpense(formData: FormData) {
  const user = await requirePerm("reports");
  const category = str(formData.get("category"));
  const amount = num(formData.get("amount"));
  const date = str(formData.get("date"));
  if (!category || !date || !(amount > 0) || amount > 100_000_000) back(`err=${encodeURIComponent("Вкажіть дату, статтю і суму більше 0")}`);
  const k = String(formData.get("kind") ?? "expense");
  const kind = ["expense", "owner", "invest", "income", "transfer"].includes(k) ? k : "expense";
  const e = await db.expense.create({
    data: {
      kind,
      category: category!,
      amount: Math.round(amount * 100) / 100,
      account: str(formData.get("account")),
      date: new Date(`${date}T12:00:00`),
      note: str(formData.get("note")),
      createdById: user.id,
    },
  });
  await logAction(user.id, "create", "expense", e.id, { category, amount });
  back(`month=${date!.slice(0, 7)}&kind=${kind}&msg=${encodeURIComponent("Записано")}`);
}

export async function deleteExpense(formData: FormData) {
  const user = await requirePerm("reports");
  const id = Number(formData.get("id"));
  const e = await db.expense.delete({ where: { id } });
  await logAction(user.id, "delete", "expense", id, { category: e.category, amount: e.amount });
  back(`month=${String(formData.get("month") ?? "")}&msg=${encodeURIComponent("Запис видалено")}`);
}

/** Залишки на 1 число місяця (рахунки, сервіси, постачальники, незакриті заявки) */
export async function saveOpeningBalances(formData: FormData) {
  const user = await requirePerm("reports");
  const { BAL_GROUPS, saveBalances } = await import("@/lib/balances");
  const month = String(formData.get("month") ?? "");
  if (!/^\d{4}-\d{2}$/.test(month)) back(`err=${encodeURIComponent("Невірний місяць")}`);
  const rows: { group: keyof typeof BAL_GROUPS; name: string; amount: number; note?: string }[] = [];
  for (const g of Object.keys(BAL_GROUPS) as (keyof typeof BAL_GROUPS)[]) {
    for (let i = 0; i < 12; i++) {
      const name = str(formData.get(`${g}_n_${i}`));
      const raw = String(formData.get(`${g}_a_${i}`) ?? "").replace(/\s/g, "").replace(",", ".");
      if (!name || raw === "") continue;
      const amount = Number(raw);
      if (!Number.isFinite(amount) || Math.abs(amount) > 100_000_000) continue;
      rows.push({ group: g, name, amount: Math.round(amount * 100) / 100, note: str(formData.get(`${g}_c_${i}`)) ?? undefined });
    }
  }
  await saveBalances(month, { rows, orders: str(formData.get("orders")) ?? undefined, savedAt: new Date().toISOString(), by: user.name });
  await logAction(user.id, "Залишки на 1 число", "balances", month, { rows: rows.length });
  back(`month=${month}&msg=${encodeURIComponent("Залишки на 1 число збережено")}#bal`);
}
