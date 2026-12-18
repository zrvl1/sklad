"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { addCode, codeOwner, refreshSearch } from "@/lib/codes";
import { buildSearch, getSetting, logAction } from "@/lib/util";
import { getRates, toUah } from "@/lib/currency";
import { findCategory } from "@/lib/categories";
import { isSalesDriveConfigured, parseParams, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { verifiedFits } from "@/lib/fitsText";
import { P, VALVE_TYPE, buildValve, parseValveName, sizesFromParams, valveParams, type ValveSizes } from "@/lib/valves";

const FIELDS = ["engine", "models", "inL", "inD", "inS", "exL", "exD", "exS", "qty"] as const;

function sizesFrom(formData: FormData, key: string, base: ValveSizes): ValveSizes {
  const z = { ...base };
  for (const f of FIELDS) {
    const v = String(formData.get(`${key}_${f}`) ?? "").trim();
    (z as Record<string, unknown>)[f] = f === "engine" || f === "models" ? v.replace(/\s+/g, " ") : v.replace(",", ".").replace(/[^\d.]/g, "");
  }
  z.engine = z.engine.toUpperCase().replace(/\s*[,;]\s*/g, "/");
  return z;
}

const go = (back: string, k: "msg" | "err" | "warn", t: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(t)}`);

/**
 * Чернетки клапанів з фіду постачальника: назва, опис, ключові, характеристики (розміри окремо для впуску й випуску), собівартість.
 * Ціну, фото й публікацію робить власник — чернетка не йде в SalesDrive і на сайт, поки її не опублікують.
 */
export async function createValveDrafts(formData: FormData) {
  const user = await requirePerm("products.edit");
  const back = "/products/valves";
  const keys = formData.getAll("c").map(String).filter(Boolean);
  if (!keys.length) go(back, "err", "Не відмічено жодного рядка");
  const cat = await findCategory(String(formData.get("category") ?? ""));
  const rates = await getRates();
  const extraRaw = await import("@/lib/supplierFeed");
  const made: string[] = [];
  const skipped: string[] = [];
  for (const key of keys) {
    const [sid, ...rest] = key.split(":");
    const code = rest.join(":");
    const it = await db.supplierItem.findUnique({ where: { supplierId_code: { supplierId: Number(sid), code } }, include: { supplier: true } });
    if (!it) {
      skipped.push(`${code}: немає у фіді`);
      continue;
    }
    if (await codeOwner(it.code)) {
      skipped.push(`${it.article ?? code}: вже в базі`);
      continue;
    }
    const fk = `r${it.id}`;
    const z = sizesFrom(formData, fk, parseValveName(it.name));
    const b = buildValve(z);
    if (!b.ok) {
      skipped.push(`${it.article ?? code}: ${b.why}`);
      continue;
    }
    const extra = extraRaw.parseExtraParams(it.supplier.extraParams);
    const params = [...valveParams(z), ...extra.map((x) => ({ name: x.name, type: "text", value: x.value }))];
    const cur = it.currency && it.currency !== "UAH" ? it.currency : null;
    const costData =
      it.supplier.feedPriceType === "cost"
        ? cur
          ? { cost: toUah(it.price, cur, rates), costCurrency: cur, costOriginal: it.price }
          : { cost: it.price, costCurrency: null, costOriginal: null }
        : {};
    const data = {
      name: b.nameRu,
      nameTranslate: b.nameUa,
      description: b.descRu,
      descriptionTranslate: b.descUa,
      keywords: b.kwRu,
      keywordsUa: b.kwUa,
      params: JSON.stringify(params),
      partType: VALVE_TYPE,
      manufacturer: z.brand || it.brand || null,
      supplierName: it.supplier.name,
      supplierId: it.supplierId,
      supplierCode: it.code,
      categoryName: cat?.name ?? null,
      categorySdId: cat?.id ?? null,
      price: 0,
      textEditedAt: new Date(),
    };
    const p = await db.product.create({ data: { ...data, ...costData, draft: true, draftBy: user.name, search: buildSearch(data) } });
    await addCode(p.id, it.code, "supplier", it.supplierId).catch(() => null);
    if (it.article && it.article !== it.code) await addCode(p.id, it.article, "supplier", it.supplierId).catch(() => null);
    await refreshSearch(p.id);
    await logAction(user.id, "create", "product", p.id, { from: "valves", supplier: it.supplier.name, code: it.code });
    made.push(b.nameUa);
  }
  revalidatePath(back);
  revalidatePath("/products/drafts");
  const msg = `Створено чернеток: ${made.length}.${cat ? "" : " Категорію не вибрано — вкажіть у картках."}${skipped.length ? ` Пропущено: ${skipped.slice(0, 8).join("; ")}` : ""} Далі: фото, ціна → «Опублікувати».`;
  go(back, made.length ? (skipped.length ? "warn" : "msg") : "err", msg);
}

/**
 * Застосувати назву, опис і ключові до клапанів, що вже в базі (розміри — з характеристик товару).
 * Опубліковані: SalesDrive + Хорошоп (назва, опис, характеристики для фільтрів). Чернетки — лише в «Складі».
 */
export async function applyValveTexts(formData: FormData) {
  const user = await requirePerm("products.edit");
  const back = "/products/valves";
  const ids = formData.getAll("p").map(Number).filter(Boolean);
  if (!ids.length) go(back, "err", "Нічого не вибрано");
  const ps = await db.product.findMany({ where: { id: { in: ids }, deletedAt: null } });
  const fits = await verifiedFits(ps);
  const done: number[] = [];
  const skipped: string[] = [];
  for (const p of ps) {
    const params = parseParams(p.params);
    // моделі для назви — з поля форми (у характеристиках їх немає)
    const z = sizesFromParams(params, { models: String(formData.get(`m${p.id}`) ?? "").trim(), brand: p.manufacturer === "YBX" || p.manufacturer === "TTG" ? p.manufacturer : "", plus: /\+\s*к-?т/i.test(p.nameTranslate || p.name) });
    const b = buildValve(z, fits.get(p.id));
    if (!b.ok) {
      skipped.push(`${p.nameTranslate || p.name}: ${b.why}`);
      continue;
    }
    // «Двигун» і кількість — у характеристики, якщо їх не було
    const add = valveParams(z).filter((x) => (x.name === P.engine || x.name === P.qty) && !params.some((y) => y.name === x.name));
    const nameChanged = b.nameUa !== (p.nameTranslate || p.name) || b.nameRu !== p.name;
    await db.product.update({
      where: { id: p.id },
      data: {
        name: b.nameRu,
        nameTranslate: b.nameUa,
        description: b.descRu,
        descriptionTranslate: b.descUa,
        keywords: b.kwRu,
        keywordsUa: b.kwUa,
        partType: VALVE_TYPE,
        ...(add.length ? { params: JSON.stringify([...params, ...add]) } : {}),
        ...(nameChanged && p.syncedAt ? { nameChangedAt: new Date() } : {}),
        textEditedAt: new Date(),
      },
    });
    await refreshSearch(p.id);
    done.push(p.id);
  }
  const live = (await db.product.findMany({ where: { id: { in: done }, draft: false, sdId: { not: null } } })).map((p) => p);
  let warn = "";
  if (live.length && isSalesDriveConfigured()) {
    const details = (await getSetting("ymlHasDetails")) === "1";
    try {
      await sdUpdateProducts(live.map((p) => productToSd(p, null, { withName: true, withDetails: details, paramsMode: "replace" })));
    } catch (e) {
      warn = `SalesDrive: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  let hs = "";
  if (live.length) {
    const { pushTextsToHoroshop } = await import("@/lib/hsTexts");
    const { pushCharsToHoroshop } = await import("@/lib/hsChars");
    const e1 = await pushTextsToHoroshop(live.map((p) => p.id), { name: true, description: true });
    const e2 = await pushCharsToHoroshop(live.map((p) => p.id));
    hs = e1 || e2 ? ` Хорошоп: ${e1 || e2}` : " Хорошоп: назви, описи й характеристики відправлено.";
  }
  await logAction(user.id, "valve-texts", "product", null, { ids: done });
  revalidatePath(back);
  const msg = `Оновлено: ${done.length} (опубліковано: ${live.length}, чернеток: ${done.length - live.length}).${hs}${skipped.length ? ` Пропущено: ${skipped.slice(0, 5).join("; ")}` : ""}`;
  go(back, warn ? "warn" : "msg", `${msg}${warn ? ` ${warn}` : ""}`);
}
