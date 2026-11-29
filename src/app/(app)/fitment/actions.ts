"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { parsePartLines, paramsKey, VEHICLE_KINDS } from "@/lib/fitment";

const str = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s || null;
};

export async function addVehicle(formData: FormData) {
  await requirePerm("products.edit");
  const brand = str(formData.get("brand"));
  const model = str(formData.get("model"));
  if (!brand || !model) redirect("/fitment?err=" + encodeURIComponent("Вкажіть марку і модель"));
  const kind = VEHICLE_KINDS.includes(String(formData.get("kind"))) ? String(formData.get("kind")) : "мотоцикл";
  const v = await db.vehicleModel.create({
    data: { brand: brand!, model: model!, kind, years: str(formData.get("years")), engine: str(formData.get("engine")), note: str(formData.get("note")) },
  });
  redirect(`/fitment/${v.id}`);
}

export async function updateVehicle(formData: FormData) {
  await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  const brand = str(formData.get("brand"));
  const model = str(formData.get("model"));
  if (!brand || !model) redirect(`/fitment/${id}?err=` + encodeURIComponent("Вкажіть марку і модель"));
  const kind = VEHICLE_KINDS.includes(String(formData.get("kind"))) ? String(formData.get("kind")) : "мотоцикл";
  await db.vehicleModel.update({
    where: { id },
    data: { brand: brand!, model: model!, kind, years: str(formData.get("years")), engine: str(formData.get("engine")), note: str(formData.get("note")) },
  });
  revalidatePath(`/fitment/${id}`);
  redirect(`/fitment/${id}?msg=` + encodeURIComponent("Збережено"));
}

export async function deleteVehicle(formData: FormData) {
  await requirePerm("products.edit");
  await db.vehicleModel.delete({ where: { id: Number(formData.get("id")) } });
  redirect("/fitment?msg=" + encodeURIComponent("Модель видалено"));
}

/** Одна деталь з форми або багато рядків «Тип: параметри [маркування]» */
export async function addParts(formData: FormData) {
  await requirePerm("products.edit");
  const vehicleId = Number(formData.get("vehicleId"));
  const rows: { type: string; params: string | null; oem: string | null; note?: string | null }[] = [];
  const type = str(formData.get("type"));
  if (type) rows.push({ type, params: str(formData.get("params")), oem: str(formData.get("oem")), note: str(formData.get("note")) });
  const bulk = String(formData.get("bulk") ?? "");
  if (bulk.trim()) rows.push(...parsePartLines(bulk));
  if (!rows.length) redirect(`/fitment/${vehicleId}?err=` + encodeURIComponent("Вкажіть тип деталі або вставте рядки"));
  await db.vehiclePart.createMany({
    data: rows.map((r) => ({ vehicleId, type: r.type, params: r.params, paramsKey: paramsKey(r.params), oem: r.oem, note: r.note ?? null })),
  });
  revalidatePath(`/fitment/${vehicleId}`);
  redirect(`/fitment/${vehicleId}?msg=` + encodeURIComponent(`Додано деталей: ${rows.length}`));
}

export async function updatePart(formData: FormData) {
  await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  const p = await db.vehiclePart.findUnique({ where: { id } });
  if (!p) redirect("/fitment");
  const params = str(formData.get("params"));
  // прив'язка до нашого товару: артикул, ID SalesDrive або «#id»
  const code = str(formData.get("product"));
  let productId: number | null = p!.productId;
  if (code === "-") productId = null;
  else if (code) {
    const n = code.replace(/^#/, "");
    const prod = await db.product.findFirst({
      where: { deletedAt: null, OR: [{ sku: code }, { sdId: code }, ...(/^\d+$/.test(n) && code.startsWith("#") ? [{ id: Number(n) }] : [])] },
      select: { id: true },
    });
    if (!prod) redirect(`/fitment/${p!.vehicleId}?err=` + encodeURIComponent(`Товар «${code}» не знайдено (артикул, ID SalesDrive або #id)`));
    productId = prod!.id;
  }
  await db.vehiclePart.update({
    where: { id },
    data: {
      type: str(formData.get("type")) ?? p!.type,
      params,
      paramsKey: paramsKey(params),
      oem: str(formData.get("oem")),
      note: str(formData.get("note")),
      verified: formData.get("verified") === "on",
      productId,
    },
  });
  revalidatePath(`/fitment/${p!.vehicleId}`);
  redirect(`/fitment/${p!.vehicleId}?msg=` + encodeURIComponent("Деталь збережено"));
}

export async function deletePart(formData: FormData) {
  await requirePerm("products.edit");
  const p = await db.vehiclePart.delete({ where: { id: Number(formData.get("id")) } });
  revalidatePath(`/fitment/${p.vehicleId}`);
  redirect(`/fitment/${p.vehicleId}?msg=` + encodeURIComponent("Деталь видалено"));
}
