"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { buildSearch, logAction } from "@/lib/util";
import { isSalesDriveConfigured, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { draftData, generateCards, type CardData } from "@/lib/cardgen";

const back = (q: string, msg: string): never => redirect(`/products/cards?${q}${q ? "&" : ""}msg=${encodeURIComponent(msg)}`);

/** Згенерувати чернетки для вибраних товарів (порціями по 10) */
export async function generateSelected(formData: FormData) {
  const user = await requirePerm("products.edit");
  const q = String(formData.get("q") ?? "");
  const ids = formData.getAll("pid").map(Number).filter(Boolean).slice(0, 30);
  if (!ids.length) back(q, "Виберіть товари галочками");
  let ok = 0;
  const errors: string[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    try {
      const r = await generateCards(ids.slice(i, i + 10));
      ok += r.ok;
      errors.push(...r.errors);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
      break;
    }
  }
  await logAction(user.id, "cardgen", "product", null, `згенеровано ${ok}${errors.length ? "; " + errors.join("; ").slice(0, 200) : ""}`);
  revalidatePath("/products/cards");
  back(q ? q + "&view=drafts" : "view=drafts", `Згенеровано: ${ok}${errors.length ? ". Помилки: " + errors.join("; ").slice(0, 300) : ""}`);
}

/** Застосувати вибрані чернетки: назва й запити в «Склад» → SalesDrive; назва й SEO → Хорошоп */
export async function applySelected(formData: FormData) {
  const user = await requirePerm("products.edit");
  const ids = formData.getAll("apply").map(Number).filter(Boolean);
  if (!ids.length) back("view=drafts", "Виберіть чернетки галочками «Застосувати»");
  const field = (id: number, k: keyof CardData) => String(formData.get(`${k}_${id}`) ?? "").replace(/\s+/g, " ").trim();
  const changed: number[] = [];
  const texts: { id: number; d: CardData }[] = [];
  for (const id of ids) {
    const draft = await db.cardDraft.findUnique({ where: { productId: id } });
    const p = await db.product.findUnique({ where: { id } });
    if (!draft || !p) continue;
    const d: CardData = { ...draftData(draft.data) };
    for (const k of ["nameUa", "nameRu", "kwUa", "kwRu", "seoTitleUa", "seoTitleRu", "seoDescUa", "seoDescRu"] as const) {
      const v = field(id, k);
      if (v) d[k] = v;
    }
    if (!d.nameUa) continue;
    // у «Складі»: name — основна (RU), nameTranslate — українська; keywords — RU, keywordsUa — UA
    const data = {
      name: d.nameRu || d.nameUa,
      nameTranslate: d.nameUa,
      ...(d.kwRu ? { keywords: d.kwRu } : {}),
      ...(d.kwUa ? { keywordsUa: d.kwUa } : {}),
    };
    await db.product.update({ where: { id }, data: { ...data, textEditedAt: new Date(), search: buildSearch({ ...p, ...data }) } });
    await db.cardDraft.update({ where: { productId: id }, data: { data: JSON.stringify(d), status: "applied", appliedAt: new Date(), error: null } });
    changed.push(id);
    texts.push({ id, d });
  }
  const errs: string[] = [];
  const full = await db.product.findMany({ where: { id: { in: changed }, sdId: { not: null } } });
  if (full.length && isSalesDriveConfigured()) {
    try {
      for (let i = 0; i < full.length; i += 100)
        await sdUpdateProducts(
          full.slice(i, i + 100).map((p) => ({
            ...productToSd(p, null, { withName: true }),
            ...(p.keywords?.trim() ? { keywords: p.keywords } : {}),
            ...(p.keywordsUa?.trim() ? { keywordsTranslate: p.keywordsUa } : {}),
          })),
        );
      await db.product.updateMany({ where: { id: { in: full.map((p) => p.id) } }, data: { syncError: null, syncedAt: new Date() } });
    } catch (e) {
      errs.push("SalesDrive: " + (e instanceof Error ? e.message : String(e)));
    }
  }
  // Хорошоп: назва й SEO напряму (SalesDrive назви на сайт сам не оновлює). URL (slug) не чіпаємо.
  try {
    const { isHoroshopConfigured, hsSetTexts } = await import("@/lib/horoshop");
    if (isHoroshopConfigured() && full.length) {
      const bySd = new Map<number, string>(full.map((p) => [p.id as number, String(p.sdId)]));
      const r = await hsSetTexts(
        texts
          .filter((t) => bySd.has(t.id))
          .map(({ id, d }) => ({
            article: bySd.get(id)!,
            title: { ua: d.nameUa, ru: d.nameRu || d.nameUa },
            ...(d.seoTitleUa ? { seo_title: { ua: d.seoTitleUa, ru: d.seoTitleRu || d.seoTitleUa } } : {}),
            ...(d.seoDescUa ? { seo_description: { ua: d.seoDescUa, ru: d.seoDescRu || d.seoDescUa } } : {}),
          })),
      );
      if (r.errors.length) errs.push("Хорошоп: " + r.errors.slice(0, 5).join("; "));
      else await db.product.updateMany({ where: { id: { in: full.map((p) => p.id) } }, data: { nameChangedAt: null } });
    }
  } catch (e) {
    errs.push("Хорошоп: " + (e instanceof Error ? e.message : String(e)));
  }
  if (errs.length) await db.cardDraft.updateMany({ where: { productId: { in: changed } }, data: { error: errs.join("; ").slice(0, 300) } });
  await logAction(user.id, "cardgen-apply", "product", null, `застосовано ${changed.length}${errs.length ? "; " + errs.join("; ").slice(0, 200) : ""}`);
  revalidatePath("/products/cards");
  back(
    "view=drafts",
    `Застосовано: ${changed.length}. ${errs.length ? "Помилки: " + errs.join("; ").slice(0, 300) : "Відправлено в SalesDrive і Хорошоп; на Prom — з наступним імпортом фіду."}`,
  );
}

/** Відкинути чернетку */
export async function skipDraft(formData: FormData) {
  await requirePerm("products.edit");
  const id = Number(formData.get("id"));
  if (id) await db.cardDraft.update({ where: { productId: id }, data: { status: "skipped" } });
  revalidatePath("/products/cards");
  back("view=drafts", "Чернетку відкинуто");
}
