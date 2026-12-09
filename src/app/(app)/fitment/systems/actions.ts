"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { SYSTEMS, saveSystemMap } from "@/lib/fitSystems";

/** Зберігаємо лише вибрані вручну вузли; «авто» — визначати за словами */
export async function saveSystems(formData: FormData) {
  await requirePerm("products.edit");
  const n = Number(formData.get("n")) || 0;
  const map: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const cat = String(formData.get(`c_${i}`) ?? "");
    const sys = String(formData.get(`s_${i}`) ?? "");
    if (cat && (SYSTEMS as readonly string[]).includes(sys)) map[cat] = sys;
  }
  await saveSystemMap(map);
  revalidatePath("/fitment");
  redirect("/fitment/systems?msg=" + encodeURIComponent(`Збережено. Вручну задано вузлів: ${Object.keys(map).length}`));
}
