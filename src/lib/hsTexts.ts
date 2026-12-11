import { db } from "./db";
/** Назва, опис (UA/RU) і бренд товарів → Хорошоп через API. Бренд іде завжди, коли він є. Повертає текст помилки або "" */
export async function pushTextsToHoroshop(ids: number[], what: { name: boolean; description: boolean }): Promise<string> {
  try {
    const { isHoroshopConfigured, hsSetTexts } = await import("@/lib/horoshop");
    if (!isHoroshopConfigured() || !ids.length) return "";
    const ps = await db.product.findMany({ where: { id: { in: ids }, sdId: { not: null }, syncedAt: { not: null } } });
    if (!ps.length) return "";
    // у «Складі»: name / description — RU, nameTranslate / descriptionTranslate — UA
    const items = ps.map((p) => ({
      article: String(p.sdId),
      // Хорошоп сам не оновлює бренд уже створених товарів (лишається старий у фільтрі «Бренд»)
      ...(p.manufacturer?.trim() ? { brand: p.manufacturer.trim() } : {}),
      ...(what.name ? { title: { ua: p.nameTranslate?.trim() || p.name, ru: p.name } } : {}),
      ...(what.description && (p.description || p.descriptionTranslate)
        ? { description: { ua: p.descriptionTranslate?.trim() || p.description || "", ru: p.description || p.descriptionTranslate || "" } }
        : {}),
    }));
    const r = await hsSetTexts(items);
    if (!r.errors.length && what.name) await db.product.updateMany({ where: { id: { in: ps.map((p) => p.id) } }, data: { nameChangedAt: null } });
    return r.errors.slice(0, 3).join("; ");
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
