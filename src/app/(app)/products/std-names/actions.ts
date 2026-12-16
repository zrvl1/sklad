"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { getSetting, logAction } from "@/lib/util";
import { refreshSearch } from "@/lib/codes";
import { isSalesDriveConfigured, parseParams, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { productPartType } from "@/lib/partParams";
import { STD_TYPES, buildStd, partBrand, type StdType } from "@/lib/stdNames";
import { verifiedFits } from "@/lib/fitsText";

/** Застосувати стандартні назви (і, де відмічено, описи) до вибраних зірок і ланцюгів; усе перераховується тут, а не береться з форми */
export async function applyStd(formData: FormData) {
  const user = await requirePerm("products.edit");
  const back = String(formData.get("back") ?? "/products/std-names");
  const nameIds = new Set(formData.getAll("n").map(Number).filter(Boolean));
  const descIds = new Set(formData.getAll("d").map(Number).filter(Boolean));
  const ids = [...new Set([...nameIds, ...descIds])];
  const go = (k: "msg" | "err" | "warn", t: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(t)}`);
  if (!ids.length) go("err", "Нічого не вибрано");

  const vehicleBrands = new Set((await db.vehicleModel.findMany({ select: { brand: true }, distinct: ["brand"] })).map((v) => v.brand.toLowerCase()));
  const products = await db.product.findMany({ where: { id: { in: ids }, deletedAt: null } });
  const fitsMap = await verifiedFits(products);
  const touched: { id: number; name: boolean; details: boolean }[] = [];
  let skipped = 0;
  for (const p of products) {
    const type = productPartType(p) as StdType;
    if (!(STD_TYPES as readonly string[]).includes(type)) {
      skipped++;
      continue;
    }
    const params = parseParams(p.params);
    const r = buildStd(type, { name: p.name, nameTranslate: p.nameTranslate, params }, partBrand(p.nameTranslate || p.name, p.manufacturer, vehicleBrands), fitsMap.get(p.id));
    if (!r.ok) {
      skipped++;
      continue;
    }
    const data: Record<string, unknown> = {};
    const wantName = nameIds.has(p.id) && (r.nameUa !== (p.nameTranslate || p.name) || r.nameRu !== p.name);
    if (wantName) {
      data.name = r.nameRu;
      data.nameTranslate = r.nameUa;
      if (p.syncedAt) data.nameChangedAt = new Date();
    }
    const wantDesc = descIds.has(p.id);
    if (wantDesc) {
      data.description = r.descRu;
      data.descriptionTranslate = r.descUa;
    }
    if (r.addParams.length) data.params = JSON.stringify([...params, ...r.addParams]);
    if (!Object.keys(data).length) continue;
    await db.product.update({ where: { id: p.id }, data: { ...data, textEditedAt: new Date() } });
    if (wantName) await refreshSearch(p.id); // пошук — і за новою назвою, і за додатковими кодами
    touched.push({ id: p.id, name: wantName, details: wantDesc || r.addParams.length > 0 });
  }

  // у SalesDrive (звідти — на Prom і Horoshop): назви завжди, опис і характеристики — лише якщо YML їх віддає
  let warn = "";
  if (touched.length && isSalesDriveConfigured()) {
    const details = (await getSetting("ymlHasDetails")) === "1";
    if (!details && touched.some((t) => t.details)) warn = "Описи й характеристики збережено в «Складі», але не відправлено в SalesDrive: YML їх не віддає.";
    const full = await db.product.findMany({ where: { id: { in: touched.map((t) => t.id) }, sdId: { not: null } } });
    const flags = new Map(touched.map((t) => [t.id, t]));
    const payload = full
      .map((p) => ({ p, f: flags.get(p.id)! }))
      .filter(({ f }) => f.name || (f.details && details))
      .map(({ p, f }) => productToSd(p, null, { withName: f.name, withDetails: f.details && details, paramsMode: "replace" }));
    for (let i = 0; i < payload.length; i += 50) {
      try {
        await sdUpdateProducts(payload.slice(i, i + 50));
      } catch (e) {
        warn = `${warn} SalesDrive: ${e instanceof Error ? e.message : String(e)}`.trim();
        break;
      }
    }
  }
  // на Хорошоп назву й опис — напряму через API (SalesDrive їх туди не оновлює)
  let hs = "";
  if (touched.length) {
    const { pushTextsToHoroshop } = await import("@/lib/hsTexts");
    const err = await pushTextsToHoroshop(
      touched.map((t) => t.id),
      { name: true, description: touched.some((t) => descIds.has(t.id)) }
    );
    const { pushCharsToHoroshop } = await import("@/lib/hsChars");
    const cErr = await pushCharsToHoroshop(touched.map((t) => t.id));
    hs = err || cErr ? ` Хорошоп: ${err || cErr}` : " На Хорошоп відправлено (назви, описи, характеристики).";
  }
  await logAction(user.id, "std-names", "product", null, { ids: touched.map((t) => t.id) });
  revalidatePath("/products/std-names");
  const msg = `Оновлено товарів: ${touched.length}${skipped ? `, пропущено: ${skipped}` : ""}.${hs}`;
  if (warn) go("warn", `${msg} ${warn}`);
  go("msg", msg);
}
