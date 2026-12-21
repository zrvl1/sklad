"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { refreshSearch } from "@/lib/codes";
import { getSetting, logAction } from "@/lib/util";
import { isSalesDriveConfigured, parseParams, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { verifiedFits } from "@/lib/fitsText";
import { P, VALVE_TYPE, buildValve, sizesFromParams, valveParams } from "@/lib/valves";

const go = (back: string, k: "msg" | "err" | "warn", t: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(t)}`);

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
