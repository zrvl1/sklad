import { db } from "./db";

// так Хорошоп відповідає, коли товару з цим артикулом ще немає на сайті
const NOT_YET = /категор/i;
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
    // помилки — по артикулах; позначку «перейменовано» знімаємо з тих, що пройшли
    const failed = new Set(r.errors.map((e) => e.split(":")[0].trim()));
    if (what.name) {
      const okIds = ps.filter((p) => !failed.has(String(p.sdId))).map((p) => p.id);
      if (okIds.length) await db.product.updateMany({ where: { id: { in: okIds } }, data: { nameChangedAt: null } });
      // товару ще немає на сайті: позначаємо, щоб крон дослав назву, коли SalesDrive його туди передасть
      const notYet = ps.filter((p) => r.errors.some((e) => e.startsWith(String(p.sdId)) && NOT_YET.test(e))).map((p) => p.id);
      if (notYet.length) await db.product.updateMany({ where: { id: { in: notYet }, nameChangedAt: null }, data: { nameChangedAt: new Date() } });
    }
    const other = r.errors.filter((e) => !NOT_YET.test(e));
    const msgs = other.slice(0, 3);
    if (other.length < r.errors.length) msgs.push("товару ще немає на сайті — назва й опис підуть на Хорошоп автоматично, щойно SalesDrive його туди передасть");
    return msgs.join("; ");
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Крон: назви й описи перейменованих товарів (і тих, яких ще не було на сайті) → Хорошоп */
export async function retryRenamedToHoroshop() {
  const ids = (await db.product.findMany({ where: { deletedAt: null, sdId: { not: null }, nameChangedAt: { not: null } }, select: { id: true }, take: 200 })).map((p) => p.id);
  if (!ids.length) return { renamed: 0 };
  const err = await pushTextsToHoroshop(ids, { name: true, description: true });
  const left = await db.product.count({ where: { id: { in: ids }, nameChangedAt: { not: null } } });
  return { renamed: ids.length, left, err: err || undefined };
}
