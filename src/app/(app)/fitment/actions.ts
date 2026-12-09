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

/** Платформа для моделі: лише запис виду «платформа» і не сама модель */
async function platformOf(formData: FormData, selfId?: number) {
  const n = Number(formData.get("platformId"));
  if (!n || n === selfId) return null;
  const p = await db.vehicleModel.findUnique({ where: { id: n }, select: { id: true, kind: true } });
  return p && p.kind === "платформа" ? p.id : null;
}

export async function addVehicle(formData: FormData) {
  await requirePerm("products.edit");
  const brand = str(formData.get("brand"));
  const model = str(formData.get("model"));
  if (!brand || !model) redirect("/fitment?err=" + encodeURIComponent("Вкажіть марку і модель"));
  const kind = VEHICLE_KINDS.includes(String(formData.get("kind"))) ? String(formData.get("kind")) : "мотоцикл";
  const platformId = kind === "платформа" ? null : await platformOf(formData);
  const v = await db.vehicleModel.create({
    data: { brand: brand!, model: model!, kind, years: str(formData.get("years")), engine: str(formData.get("engine")), aliases: str(formData.get("aliases")), note: str(formData.get("note")), platformId },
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
  const platformId = kind === "платформа" ? null : await platformOf(formData, id);
  await db.vehicleModel.update({
    where: { id },
    data: { brand: brand!, model: model!, kind, years: str(formData.get("years")), engine: str(formData.get("engine")), aliases: str(formData.get("aliases")), note: str(formData.get("note")), platformId },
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

/** Фото до моделі або до деталі (браузер уже стиснув до ~1600 px JPEG) */
export async function uploadFitmentPhotos(target: { vehicleId?: number; partId?: number }, formData: FormData) {
  await requirePerm("products.edit");
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Оберіть фото" };
  if (files.some((f) => f.size > 4 * 1024 * 1024)) return { error: "Фото завелике (до 4 МБ після стиснення)" };
  if (files.some((f) => !/^image\/(jpeg|png|webp)$/.test(f.type))) return { error: "Лише JPEG, PNG або WebP" };
  let vehicleId = target.vehicleId ?? null;
  if (target.partId) vehicleId = (await db.vehiclePart.findUniqueOrThrow({ where: { id: target.partId } })).vehicleId;
  for (const f of files.slice(0, 10)) {
    await db.fitmentPhoto.create({
      data: { vehicleId: target.partId ? null : vehicleId, partId: target.partId ?? null, mime: f.type, data: Buffer.from(await f.arrayBuffer()) },
    });
  }
  if (vehicleId) revalidatePath(`/fitment/${vehicleId}`);
  return { ok: true };
}

export async function deleteFitmentPhoto(id: string) {
  await requirePerm("products.edit");
  const ph = await db.fitmentPhoto.delete({ where: { id }, include: { part: { select: { vehicleId: true } } } });
  const vid = ph.vehicleId ?? ph.part?.vehicleId;
  if (vid) revalidatePath(`/fitment/${vid}`);
  return { ok: true };
}

/** Та сама деталь підходить і до іншої моделі (порівняли наживо) — копія з тими ж параметрами й прив'язкою до товару */
export async function copyPartToVehicle(formData: FormData) {
  await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  const to = Number(formData.get("vehicleId"));
  const back = String(formData.get("back") ?? "");
  const p = await db.vehiclePart.findUnique({ where: { id } });
  if (!p || !to) redirect(back || "/fitment");
  const exists = await db.vehiclePart.findFirst({ where: { vehicleId: to, type: p!.type, paramsKey: p!.paramsKey } });
  if (!exists) {
    await db.vehiclePart.create({
      data: { vehicleId: to, type: p!.type, params: p!.params, paramsKey: p!.paramsKey, oem: p!.oem, productId: p!.productId, note: `порівняно з деталлю моделі #${p!.vehicleId}` },
    });
  }
  const v = await db.vehicleModel.findUnique({ where: { id: to }, select: { brand: true, model: true } });
  revalidatePath(`/fitment/${p!.vehicleId}`);
  revalidatePath(`/fitment/${to}`);
  redirect(`${back || `/fitment/${p!.vehicleId}`}?msg=` + encodeURIComponent(exists ? `У ${v?.brand} ${v?.model} ця деталь уже є` : `Додано до ${v?.brand} ${v?.model}`));
}

/** Прив'язати кілька моделей до платформи одним махом (зі сторінки платформи) */
export async function attachToPlatform(formData: FormData) {
  await requirePerm("products.edit");
  const platformId = Number(formData.get("platformId"));
  const ids = formData.getAll("vehicleIds").map(Number).filter((n) => n && n !== platformId);
  const p = await db.vehicleModel.findUnique({ where: { id: platformId }, select: { kind: true } });
  if (!p || p.kind !== "платформа") redirect(`/fitment/${platformId}?err=` + encodeURIComponent("Це не платформа"));
  if (ids.length) await db.vehicleModel.updateMany({ where: { id: { in: ids }, kind: { not: "платформа" } }, data: { platformId } });
  revalidatePath(`/fitment/${platformId}`);
  redirect(`/fitment/${platformId}?msg=` + encodeURIComponent(`Прив'язано моделей: ${ids.length}`));
}

export async function detachFromPlatform(formData: FormData) {
  await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  const v = await db.vehicleModel.update({ where: { id }, data: { platformId: null }, select: { id: true } });
  const back = String(formData.get("back") ?? `/fitment/${v.id}`);
  revalidatePath(back);
  redirect(back + "?msg=" + encodeURIComponent("Відв'язано від платформи"));
}
