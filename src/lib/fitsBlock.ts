import { db } from "./db";
import { productPartType } from "./partParams";

/**
 * Блок «Підходить до» в описі (UA/RU) і ключові слова «деталь + модель» — з моделей ✓ основного товару.
 * Решта опису не змінюється. Блок перебудовуємо лише тоді, коли жодна модель зі старого тексту не загубиться:
 * якщо в описі є модель, якої немає серед ✓, — нічого не міняємо і повідомляємо, яку модель додати.
 * Картка під інший бренд отримує лише моделі свого бренду (бренд шукаємо в назві картки).
 */

type Lang = "ua" | "ru";
const HEAD: Record<Lang, string> = { ua: "Підходить до", ru: "Подходит к" };
const ENG: Record<Lang, string> = { ua: "Двигуни", ru: "Двигатели" };
const BLOCK: Record<Lang, RegExp> = {
  ua: /<h3>\s*Підходить до:?\s*<\/h3>\s*<ul>[\s\S]*?<\/ul>/i,
  ru: /<h3>\s*Подходит к:?\s*<\/h3>\s*<ul>[\s\S]*?<\/ul>/i,
};
const MENTION: Record<Lang, RegExp> = { ua: /Підходить до/i, ru: /Подходит к/i };

// назва типу деталі для ключових слів (UA → RU); немає в списку — RU-ключі не додаємо
const TYPE_RU: Record<string, string> = {
  "Зірка задня": "звезда задняя",
  "Зірка передня": "звезда передняя",
  "Ланцюг привідний": "цепь приводная",
  "Диски зчеплення": "диски сцепления",
  "Клапани": "клапаны",
  "Трос газу": "трос газа",
  "Трос зчеплення": "трос сцепления",
  "Гальмівні колодки": "тормозные колодки",
  "Слайдер ланцюга": "слайдер цепи",
  "Натягувач ланцюга": "натяжитель цепи",
  "Колодки передні": "колодки передние",
  "Колодки задні": "колодки задние",
  "Кільця поршневі": "кольца поршневые",
  "Поршнева група": "поршневая группа",
  "Свічка запалювання": "свеча зажигания",
  "Карбюратор": "карбюратор",
  "Дзеркала": "зеркала",
  "Фільтр масляний": "фильтр масляный",
  "Фільтр повітряний": "фильтр воздушный",
  "Фільтр паливний": "фильтр топливный",
  "Трос спідометра": "трос спидометра",
  "Трос гальма": "трос тормоза",
  "Привід спідометра": "привод спидометра",
  "Лапка КПП": "лапка КПП",
  "Важіль зчеплення": "рычаг сцепления",
  "Важіль гальма": "рычаг тормоза",
  "Демпферні гумки": "демпферные резинки",
  "Кран паливний": "кран топливный",
  "Замок запалювання": "замок зажигания",
  "Сальник амортизатора": "сальник амортизатора",
  "Ручки керма": "ручки руля",
  "Блоки керування": "блоки управления",
  "Датчик спідометра": "датчик спидометра",
};

type Fit = { brand: string; model: string; engine: boolean };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[^a-zа-яіїєґ0-9]+/gi, " ")
    .trim();

function listHtml(lang: Lang, fits: Fit[], notes: Map<string, string> = new Map()): string {
  // бренд у базі буває записаний по-різному («kovi» / «Kovi») — групуємо без регістру
  const byBrand = new Map<string, string[]>();
  const label = new Map<string, string>();
  for (const f of fits.filter((x) => !x.engine)) {
    const k = f.brand.toLowerCase();
    if (!label.has(k) || /^[A-ZА-ЯІЇЄҐ]/.test(f.brand)) label.set(k, /^[a-zа-яіїєґ]/.test(f.brand) ? f.brand[0].toUpperCase() + f.brand.slice(1) : f.brand);
    const a = byBrand.get(k) ?? [];
    if (!a.includes(f.model)) a.push(f.model);
    byBrand.set(k, a);
  }
  const coll = new Intl.Collator("uk", { numeric: true });
  const items = [...byBrand.entries()]
    .sort((a, b) => coll.compare(a[0], b[0]))
    .map(([b, ms]) => `<li>${label.get(b)} ${ms.sort(coll.compare).map((m) => (notes.get(norm(m)) ? `${m} ${notes.get(norm(m))}` : m)).join(", ")}</li>`);
  const engines = [...new Set(fits.filter((x) => x.engine).map((x) => x.model))].sort(coll.compare);
  if (engines.length) items.push(`<li>${ENG[lang]}: ${engines.join(", ")}</li>`);
  return `<h3>${HEAD[lang]}</h3><ul>${items.join("")}</ul>`;
}

/** Нова версія опису або null (без змін); lost — моделі зі старого тексту, яких немає серед ✓ */
export function rebuildFits(html: string | null, lang: Lang, fits: Fit[]): { html: string | null; lost: string[] } {
  if (!html || !fits.some((f) => !f.engine)) return { html: null, lost: [] };
  const m = BLOCK[lang].exec(html);
  if (!m) {
    // блоку немає: вставляємо після таблиці характеристик, але лише якщо «Підходить до» ніде в тексті не згадано
    if (MENTION[lang].test(html) || !/<\/table>/i.test(html)) return { html: null, lost: [] };
    return { html: html.replace(/<\/table>/i, `</table>${listHtml(lang, fits)}`), lost: [] };
  }
  // моделі зі старого списку: «Kovi Advance 250, Advance 300 FR (Free Ride)» → назва + примітка в дужках
  const brands = [...new Set(fits.map((f) => norm(f.brand)))];
  const old: { text: string; key: string; note: string }[] = [];
  for (const li of m[0].match(/<li>[\s\S]*?<\/li>/gi) ?? []) {
    const raw = li.replace(/<[^>]+>/g, "").replace(/^\s*(двигуни|двигатели|двигун|двигатель)\s*:?/i, "");
    const brand = brands.find((b) => norm(raw).startsWith(b + " "));
    for (const part of raw.split(/,(?![^(]*\))/)) {
      const note = (/\([^)]*\)/.exec(part) ?? [""])[0];
      let key = norm(part.replace(/^\s*двигун[иі]?\s+|^\s*двигател[ья]\s+/i, ""));
      if (!key) continue;
      if (brand && key.startsWith(brand + " ")) key = key.slice(brand.length + 1);
      old.push({ text: part.trim(), key, note });
    }
  }
  const notes = new Map(old.filter((o) => o.note).map((o) => [o.key, o.note]));
  const next = listHtml(lang, fits, notes);
  // модель вважаємо на місці, якщо всі її слова є в одній моделі з ✓ (порядок неважливий: «Lite R 300» = «300 Lite R»)
  const newSets = fits.map((f) => new Set(norm(`${f.brand} ${f.model}`).split(" ")));
  const found = (key: string) => {
    const w = key.split(" ").filter((x) => !brands.includes(x));
    return newSets.some((set) => w.every((x) => set.has(x)));
  };
  const lost = old.filter((o) => !found(o.key)).map((o) => o.text);
  if (lost.length) return { html: null, lost };
  if (m[0] === next) return { html: null, lost: [] };
  return { html: html.replace(m[0], next), lost: [] };
}

function addKeywords(cur: string | null, prefix: string, fits: Fit[]): string | null {
  const list = (cur ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const have = new Set(list.map((s) => s.toLowerCase()));
  let added = 0;
  for (const f of fits.filter((x) => !x.engine)) {
    const k = `${prefix} ${f.brand[0].toUpperCase() + f.brand.slice(1)} ${f.model}`;
    if (have.has(k.toLowerCase()) || list.length >= 25) continue;
    list.push(k);
    have.add(k.toLowerCase());
    added++;
  }
  return added ? list.join(", ") : null;
}

/**
 * Оновити опис і ключові слова основного товару та всіх його карток.
 * Повертає id змінених товарів і попередження для користувача.
 */
export async function refreshFitTexts(baseId: number): Promise<{ changed: number[]; warn: string }> {
  const base = await db.product.findUnique({ where: { id: baseId }, include: { kits: { where: { deletedAt: null } } } });
  if (!base) return { changed: [], warn: "" };
  const links = await db.vehiclePart.findMany({
    where: { productId: baseId, verified: true },
    select: { vehicle: { select: { kind: true, brand: true, model: true } } },
  });
  const all: Fit[] = links.map((l) => {
    const engine = l.vehicle.kind === "платформа";
    return { brand: l.vehicle.brand, model: l.vehicle.model, engine };
  });
  if (!all.some((f) => !f.engine)) return { changed: [], warn: "" };
  const brands = [...new Set(all.filter((f) => !f.engine).map((f) => f.brand))];
  const type = productPartType(base);
  const changed: number[] = [];
  const lostAll = new Set<string>();

  for (const p of [base, ...base.kits]) {
    // картка під бренд: лише моделі брендів, названих у її назві (немає збігу — усі)
    const title = `${p.nameTranslate ?? ""} ${p.name}`.toLowerCase();
    const mine = brands.filter((b) => title.includes(b.toLowerCase())).map((b) => b.toLowerCase());
    const fits = mine.length ? all.filter((f) => f.engine || mine.includes(f.brand.toLowerCase())) : all;

    const ua = rebuildFits(p.descriptionTranslate, "ua", fits);
    const ru = rebuildFits(p.description, "ru", fits);
    ua.lost.forEach((x) => lostAll.add(x));
    ru.lost.forEach((x) => lostAll.add(x));
    const kwUa = type ? addKeywords(p.keywordsUa, type.toLowerCase(), fits) : null;
    const kwRu = type && TYPE_RU[type] ? addKeywords(p.keywords, TYPE_RU[type], fits) : null;
    const data = {
      ...(ua.html ? { descriptionTranslate: ua.html } : {}),
      ...(ru.html ? { description: ru.html } : {}),
      ...(kwUa ? { keywordsUa: kwUa } : {}),
      ...(kwRu ? { keywords: kwRu } : {}),
    };
    if (Object.keys(data).length) {
      await db.product.update({ where: { id: p.id }, data });
      changed.push(p.id);
    }
  }
  const lost = [...lostAll].slice(0, 6);
  const warn = lost.length
    ? `«Підходить до» в описі не оновлено: там є моделі без ✓ (${lost.join(", ")}). Додай їх у «Підходить до» з ✓ або прибери з опису — далі блок оновлюватиметься сам.`
    : "";
  return { changed, warn };
}
