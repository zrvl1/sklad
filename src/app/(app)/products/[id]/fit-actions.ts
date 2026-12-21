"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { getSetting, logAction } from "@/lib/util";
import { isSalesDriveConfigured, parseParams, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { PART_TEMPLATES } from "@/lib/partParams";
import { guessPartType } from "@/lib/fitSystems";

/** Те саме, що в «Моделі з назв товарів»: деталь, створена автоматично, без власних даних */
const AUTO_NOTE = "з назви/опису товару";

const go = (id: number, key: "msg" | "err" | "warn", text: string): never => redirect(`/products/${id}?${key}=${encodeURIComponent(text)}#fit`);

/** Характеристики → SalesDrive (повним списком; без деталей з YML не шлемо, щоб не стерти наявні) */
async function pushParams(ids: number[]): Promise<string> {
  if (!ids.length || !isSalesDriveConfigured()) return "";
  if ((await getSetting("ymlHasDetails")) !== "1") return "збережено в «Складі», але не відправлено в SalesDrive: YML не віддає характеристики";
  const full = await db.product.findMany({ where: { id: { in: ids }, sdId: { not: null } } });
  if (!full.length) return "";
  try {
    await sdUpdateProducts(full.map((p) => productToSd(p, null, { withDetails: true, paramsMode: "replace" })));
    await db.product.updateMany({ where: { id: { in: full.map((p) => p.id) } }, data: { syncError: null, syncedAt: new Date() } });
    return "";
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    await db.product.updateMany({ where: { id: { in: full.map((p) => p.id) } }, data: { syncError: m } });
    return `SalesDrive: ${m}`;
  }
}

/** Зберегти тип, розміри й «Підходить до» товару */
export async function saveFit(formData: FormData) {
  const user = await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  const me = await db.product.findUnique({ where: { id }, select: { id: true, baseProductId: true } });
  if (!me) redirect("/products");
  const baseId = me!.baseProductId ?? me!.id;
  const base = await db.product.findUnique({ where: { id: baseId }, include: { kits: { where: { deletedAt: null } } } });
  if (!base) go(id, "err", "Товар не знайдено");
  const all = [base!, ...base!.kits];

  // тип: якщо збігається з визначеним із назви — не зберігаємо (хай іде з назви)
  const typeRaw = String(formData.get("partType") ?? "").trim();
  const guessed = guessPartType(base!.nameTranslate || base!.name);
  const partType = typeRaw && typeRaw !== guessed ? typeRaw : null;
  const type = typeRaw || guessed;

  // розміри → характеристики товару і всіх його карток
  const tpl = PART_TEMPLATES[type] ?? [];
  // числа — без одиниць: «38мм», «38,5 mm» → «38» / «38.5» (щоб на сайті був один фільтр, а не «38» і «38мм»)
  const clean = (kind: string, v: string) => {
    if (kind !== "num") return v;
    const m = /\d+(?:[.,]\d+)?/.exec(v);
    return m ? m[0].replace(",", ".") : v;
  };
  const values = tpl.map((f, i) => ({ f, v: clean(f.kind, String(formData.get(`pp_${i}`) ?? "").trim()) }));
  const changedParams: number[] = [];
  for (const p of all) {
    const params = parseParams(p.params);
    const names = new Set(tpl.map((f) => f.name.toLowerCase()));
    const kept = params.filter((x) => !names.has(x.name.trim().toLowerCase()));
    const next = [...kept, ...values.filter((x) => x.v).map((x) => ({ name: x.f.name, type: "text", value: x.v }))];
    const same = JSON.stringify(next) === JSON.stringify(params);
    if (!same || (p.partType ?? null) !== partType) {
      // порожній список у SalesDrive не шлеться (захист від стирання)
      await db.product.update({ where: { id: p.id }, data: { params: next.length ? JSON.stringify(next) : p.params, partType } });
      if (!same && next.length) changedParams.push(p.id);
    }
  }

  // «Підходить до»: зв'язки ведемо на основному товарі
  const wanted = new Map<number, boolean>();
  for (const s of formData.getAll("fit").map(String)) {
    const [vid, ver] = s.split("|");
    if (Number(vid)) wanted.set(Number(vid), ver === "1");
  }
  const existing = await db.vehiclePart.findMany({ where: { productId: baseId }, include: { _count: { select: { photos: true } } } });
  let added = 0,
    removed = 0;
  for (const vp of existing) {
    if (wanted.has(vp.vehicleId)) {
      const ver = wanted.get(vp.vehicleId)!;
      // тип зв'язку не переписуємо: одна й та сама деталь буває передньою на одній моделі й задньою на іншій
      if (vp.verified !== ver) await db.vehiclePart.update({ where: { id: vp.id }, data: { verified: ver } });
      wanted.delete(vp.vehicleId);
      continue;
    }
    if (vp.note === AUTO_NOTE || (!vp.params && !vp.oem && !vp._count.photos)) await db.vehiclePart.delete({ where: { id: vp.id } });
    else await db.vehiclePart.update({ where: { id: vp.id }, data: { productId: null } });
    removed++;
  }
  const valid = await db.vehicleModel.findMany({ where: { id: { in: [...wanted.keys()] } }, select: { id: true } });
  for (const v of valid) {
    await db.vehiclePart.create({ data: { vehicleId: v.id, productId: baseId, type, verified: wanted.get(v.id)! } });
    added++;
  }

  // опис («Підходить до») і ключові слова — з моделей ✓, для основного товару й карток
  let fitText = { changed: [] as number[], warn: "" };
  try {
    const { refreshFitTexts } = await import("@/lib/fitsBlock");
    fitText = await refreshFitTexts(baseId);
  } catch (e) {
    fitText.warn = `опис не оновлено: ${e instanceof Error ? e.message : String(e)}`;
  }
  let warn = await pushParams([...new Set([...changedParams, ...fitText.changed])]);
  if (fitText.changed.length) {
    const { pushTextsToHoroshop } = await import("@/lib/hsTexts");
    const e = await pushTextsToHoroshop(fitText.changed, { name: false, description: true });
    if (e) warn = `${warn ? `${warn} ` : ""}Хорошоп (опис): ${e}`;
  }
  if (fitText.warn) warn = `${warn ? `${warn} ` : ""}${fitText.warn}`;
  // моделі ✓, марки, двигуни й розміри — у характеристики Хорошопу (фільтри на сайті), для основного товару й усіх карток
  const { pushCharsToHoroshop } = await import("@/lib/hsChars");
  const hsErr = await pushCharsToHoroshop(all.map((p) => p.id));
  if (hsErr) warn = `${warn ? `${warn} ` : ""}Хорошоп: ${hsErr}`;
  await logAction(user.id, "fit-save", "product", baseId, { type, params: changedParams.length, added, removed });
  revalidatePath(`/products/${id}`);
  const msg = `Збережено: ${type}${changedParams.length ? " · розміри відправлено в SalesDrive" : ""}${fitText.changed.length ? ` · опис і ключові слова оновлено: ${fitText.changed.length}` : ""}${added ? ` · додано моделей: ${added}` : ""}${removed ? ` · прибрано: ${removed}` : ""}`;
  if (warn) go(id, "warn", `${msg}. ${warn}`);
  go(id, "msg", msg);
}

/** Скопіювати «Підходить до» з іншого товару (за артикулом, ID SalesDrive або штрихкодом) як «імовірно» */
export async function copyFits(formData: FormData) {
  const user = await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  const q = String(formData.get("from") ?? "").trim();
  const me = await db.product.findUnique({ where: { id }, select: { id: true, baseProductId: true, name: true, nameTranslate: true, partType: true } });
  if (!me) redirect("/products");
  if (!q) go(id, "err", "Вкажіть артикул або ID товару, з якого копіювати");
  const src = await db.product.findFirst({ where: { deletedAt: null, OR: [{ sku: q }, { sdId: q }, { barcode: q }] }, select: { id: true, baseProductId: true } });
  if (!src) go(id, "err", `Товар «${q}» не знайдено`);
  const baseId = me!.baseProductId ?? me!.id;
  const srcId = src!.baseProductId ?? src!.id;
  if (srcId === baseId) go(id, "err", "Це той самий товар");
  const [from, have] = await Promise.all([
    db.vehiclePart.findMany({ where: { productId: srcId }, select: { vehicleId: true } }),
    db.vehiclePart.findMany({ where: { productId: baseId }, select: { vehicleId: true } }),
  ]);
  const haveSet = new Set(have.map((h) => h.vehicleId));
  const type = me!.partType?.trim() || guessPartType(me!.nameTranslate || me!.name);
  let n = 0;
  for (const vid of new Set(from.map((f) => f.vehicleId))) {
    if (haveSet.has(vid)) continue;
    await db.vehiclePart.create({ data: { vehicleId: vid, productId: baseId, type, verified: false } });
    n++;
  }
  await logAction(user.id, "fit-copy", "product", baseId, { from: srcId, added: n });
  revalidatePath(`/products/${id}`);
  go(id, "msg", n ? `Скопійовано моделей: ${n} (позначено «імовірно» — перевірте)` : "Нових моделей немає — усі вже є");
}

const normV = (s: string) => s.toLowerCase().replace(/[\s\-_.()'"«»]/g, "");

/** Швидко створити двигун або модель із картки товару; якщо такий уже є — повернути наявний (без дублів) */
export async function quickVehicle(input: { kind: string; brand: string; model: string }): Promise<{ id: number; label: string; kind: string; existed: boolean } | { error: string }> {
  await requirePerm("products.edit");
  const engine = input.kind === "платформа";
  const brand = engine ? "Двигун" : input.brand.trim();
  const model = input.model.trim().replace(/\s+/g, " ");
  if (!model || (!engine && !brand)) return { error: engine ? "Вкажіть код двигуна" : "Вкажіть марку і модель" };
  const code = engine ? model.toUpperCase().replace(/\s+/g, "") : model;
  const all = await db.vehicleModel.findMany({ select: { id: true, brand: true, model: true, kind: true, engine: true, aliases: true } });
  const hit = all.find((v) =>
    engine
      ? v.kind === "платформа" && [v.model, v.engine ?? "", ...(v.aliases ?? "").split(",")].some((x) => x.trim() && normV(x) === normV(code))
      : v.kind !== "платформа" &&
        normV(v.brand) === normV(brand) &&
        [v.model, ...(v.aliases ?? "").split(",")].some((x) => x.trim() && normV(x) === normV(model))
  );
  if (hit) return { id: hit.id, label: `${hit.brand} ${hit.model}`, kind: hit.kind, existed: true };
  const kind = engine ? "платформа" : ["мотоцикл", "мопед", "скутер", "квадроцикл", "пітбайк", "мотоблок", "культиватор", "мінітрактор", "генератор", "інше"].includes(input.kind) ? input.kind : "мотоцикл";
  const v = await db.vehicleModel.create({
    data: { kind, brand, model: code, ...(engine ? { engine: code } : {}) },
    select: { id: true, brand: true, model: true, kind: true },
  });
  return { id: v.id, label: `${v.brand} ${v.model}`, kind: v.kind, existed: false };
}
