"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { buildSearch, logAction } from "@/lib/util";
import { isSalesDriveConfigured, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { cleanDescHtml, draftData, generateCards, saveDrafts, type CardData } from "@/lib/cardgen";

const back = (q: string, msg: string): never => redirect(`/products/cards?${q}${q ? "&" : ""}msg=${encodeURIComponent(msg)}`);

/** Згенерувати чернетки для вибраних товарів (порціями по 10) */
export async function generateSelected(formData: FormData) {
  const user = await requirePerm("products.edit");
  const q = String(formData.get("q") ?? "");
  const ids = formData.getAll("pid").map(Number).filter(Boolean).slice(0, 10); // ~2 запити по 5 — вкладається в ліміт часу сторінки
  if (!ids.length) back(q, "Виберіть товари галочками");
  let ok = 0;
  const errors: string[] = [];
  for (let i = 0; i < ids.length; i += 5) {
    try {
      const r = await generateCards(ids.slice(i, i + 5));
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

/** Застосувати вибрані чернетки: назва й запити в «Склад» → SalesDrive; назва → Хорошоп */
export async function applySelected(formData: FormData) {
  const user = await requirePerm("products.edit");
  const ids = formData.getAll("apply").map(Number).filter(Boolean);
  if (!ids.length) back("view=drafts", "Виберіть чернетки галочками «Застосувати»");
  const field = (id: number, k: keyof CardData) => String(formData.get(`${k}_${id}`) ?? "").replace(/\s+/g, " ").trim();
  const changed: number[] = [];
  const texts: { id: number; d: CardData }[] = [];
  const named = new Set<number>();
  const described = new Set<number>();
  for (const id of ids) {
    const draft = await db.cardDraft.findUnique({ where: { productId: id } });
    const p = await db.product.findUnique({ where: { id } });
    if (!draft || !p) continue;
    const d: CardData = { ...draftData(draft.data) };
    for (const k of ["nameUa", "nameRu", "kwUa", "kwRu"] as const) {
      const v = field(id, k);
      if (v) d[k] = v;
    }
    for (const k of ["descUa", "descRu"] as const) {
      const v = cleanDescHtml(formData.get(`${k}_${id}`));
      if (v) d[k] = v;
    }
    // що застосувати: назву й запити та/або опис (галочки в чернетці)
    const doName = formData.get(`doName_${id}`) === "on" && Boolean(d.nameUa);
    const doDesc = formData.get(`doDesc_${id}`) === "on" && Boolean(d.descUa || d.descRu);
    if (!doName && !doDesc) continue;
    // у «Складі»: name — основна (RU), nameTranslate — українська; keywords — RU, keywordsUa — UA; description — RU, descriptionTranslate — UA
    const data = {
      ...(doName
        ? {
            name: d.nameRu || d.nameUa,
            nameTranslate: d.nameUa,
            ...(d.kwRu ? { keywords: d.kwRu } : {}),
            ...(d.kwUa ? { keywordsUa: d.kwUa } : {}),
          }
        : {}),
      ...(doDesc ? { description: d.descRu || d.descUa!, descriptionTranslate: d.descUa || d.descRu! } : {}),
    };
    await db.product.update({ where: { id }, data: { ...data, textEditedAt: new Date(), search: buildSearch({ ...p, ...data }) } });
    if (doName) named.add(id);
    if (doDesc) described.add(id);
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
            // опис — разом з характеристиками (withDetails): характеристики ті самі, лише повторно
            ...productToSd(p, null, { withName: named.has(p.id), withDetails: described.has(p.id) }),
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
            // SEO не шлемо: на Хорошопі й Prom воно будується автоматично за шаблоном із назви
            ...(named.has(id) ? { title: { ua: d.nameUa, ru: d.nameRu || d.nameUa } } : {}),
            ...(described.has(id) ? { description: { ua: d.descUa || d.descRu || "", ru: d.descRu || d.descUa || "" } } : {}),
          })),
      );
      if (r.errors.length) errs.push("Хорошоп: " + r.errors.slice(0, 5).join("; "));
      else await db.product.updateMany({ where: { id: { in: full.filter((p) => named.has(p.id)).map((p) => p.id) } }, data: { nameChangedAt: null } });
    }
  } catch (e) {
    errs.push("Хорошоп: " + (e instanceof Error ? e.message : String(e)));
  }
  if (errs.length) await db.cardDraft.updateMany({ where: { productId: { in: changed } }, data: { error: errs.join("; ").slice(0, 300) } });
  await logAction(user.id, "cardgen-apply", "product", null, `застосовано ${changed.length}${errs.length ? "; " + errs.join("; ").slice(0, 200) : ""}`);
  revalidatePath("/products/cards");
  back(
    "view=drafts",
    `Застосовано: ${changed.length}. ${errs.length ? "Помилки: " + errs.join("; ").slice(0, 300) : "Назви, запити й описи відправлено в SalesDrive, назви й описи — у Хорошоп; на Prom — з наступним імпортом фіду."}`,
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

/** Без ключа API: дані вибраних товарів — скопіювати й надіслати Claude в розмові */
export async function exportForClaude(formData: FormData) {
  await requirePerm("products.edit");
  const ids = formData.getAll("pid").map(Number).filter(Boolean).slice(0, 30);
  if (!ids.length) back("", "Виберіть товари галочками");
  redirect(`/products/cards?view=export&ids=${ids.join(",")}`);
}

/** Вставити чернетки, які написав Claude у розмові (JSON-масив) */
export async function importDrafts(formData: FormData) {
  await requirePerm("products.edit");
  const raw = String(formData.get("json") ?? "").trim();
  const m = raw.match(/\[[\s\S]*\]/);
  let arr: unknown = null;
  try {
    arr = m ? JSON.parse(m[0]) : null;
  } catch (e) {
    back("view=import", "Не вдалося прочитати JSON: " + (e instanceof Error ? e.message : String(e)));
  }
  if (!Array.isArray(arr)) back("view=import", "Очікується JSON-масив чернеток [ {…}, {…} ]");
  const ok = await saveDrafts((arr as (Partial<CardData> & { id: number })[]).slice(0, 100));
  revalidatePath("/products/cards");
  back("view=drafts", `Додано чернеток: ${ok}. Перегляньте, поправте й застосуйте.`);
}
