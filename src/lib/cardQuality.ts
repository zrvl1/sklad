/**
 * Якість картки товару для реклами (Google Покупки/PMax, Facebook/TikTok-каталоги), SEO та AI-пошуку.
 * Кожна перевірка — окрема «проблема» з вагою: чим більше вага, тим сильніше заважає продажам.
 */
import type { ProductParam } from "@/lib/salesdrive";
import { PART_TEMPLATES, paramValue, productPartType } from "@/lib/partParams";
import type { Fits } from "@/lib/stdNames";

export type Issue = { code: string; w: number; text: string };

export const ISSUE_GROUPS: Record<string, string> = {
  photo: "Фото",
  name: "Назва",
  desc: "Опис",
  kw: "Ключові слова",
  params: "Характеристики й розміри",
  fit: "Сумісність з моделями",
  data: "Дані (бренд, категорія, ціна)",
  stock: "Наявність",
  group: "Картки одного товару",
};

export type QInput = {
  id: number;
  baseProductId: number | null;
  kitQty: number;
  name: string;
  nameTranslate: string | null;
  description: string | null;
  descriptionTranslate: string | null;
  keywords: string | null;
  keywordsUa: string | null;
  manufacturer: string | null;
  categoryName: string | null;
  price: number;
  images: string | null;
  partType: string | null;
  params: ProductParam[];
  stock: number;
  sold90: number;
  fits: Fits;
  basePrice: number | null; // ціна основного товару (для карток)
  sameDescAsSibling: boolean;
};

const txt = (h: string | null) => (h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const cnt = (s: string | null) => (s ?? "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).length;
const imgCount = (s: string | null) => {
  try {
    const v = JSON.parse(s ?? "[]");
    return Array.isArray(v) ? v.length : 0;
  } catch {
    return 0;
  }
};
// символи, які Google Покупки/Meta вважають «прикрасами» або не приймають у назвах
const BAD_CHARS = /[ØøΦ★☆✓✔❗!®™©♦•→←]/;
const CAPS_WORD = /\b[А-ЯІЇЄҐ]{5,}\b/; // слово з 5+ великих кириличних літер («КОМПЛЕКТ»)

export function cardIssues(p: QInput): Issue[] {
  const out: Issue[] = [];
  const add = (code: string, w: number, text: string) => out.push({ code, w, text });
  const ua = (p.nameTranslate ?? "").trim();
  const ru = (p.name ?? "").trim();
  const type = productPartType({ partType: p.partType, name: p.name, nameTranslate: p.nameTranslate });

  // Фото
  const imgs = imgCount(p.images);
  if (!imgs) add("photo", 10, "Немає фото — у Google Покупках, Facebook і TikTok такий товар не показується");
  // 1 чітке фото Google приймає; друге (з лінійкою/маркуванням) радимо лише для ходових товарів
  else if (imgs === 1 && p.sold90 >= 5) add("photo", 1, `Ходовий товар з 1 фото — бажано друге: деталь біля лінійки або маркування крупно`);

  // Назва
  if (!ua) add("name", 6, "Немає української назви");
  if (!ru) add("name", 4, "Немає російської назви");
  for (const [n, lang] of [[ua, "UA"], [ru, "RU"]] as const) {
    if (!n) continue;
    if (n.length > 110) add("name", 3, `Назва ${lang} довша за 110 знаків (${n.length}) — обріжеться в рекламі`);
    if (n.length < 35) add("name", 3, `Назва ${lang} закоротка (${n.length}) — додайте модель, розмір або параметр`);
    if (BAD_CHARS.test(n)) add("name", 4, `У назві ${lang} є символ, який Google не приймає (Ø, !, ★ тощо)`);
    if (CAPS_WORD.test(n)) add("name", 2, `У назві ${lang} слово великими літерами — Google може обмежити`);
  }
  const models = [...p.fits.models, ...p.fits.engines];
  if (models.length && ua) {
    const low = ua.toLowerCase();
    const hit = models.some((m) => m.toLowerCase().split(/\s+/).filter((w) => w.length > 2).some((w) => low.includes(w)));
    if (!hit) add("name", 5, "У назві немає жодної моделі чи двигуна з сумісності — люди шукають «деталь + модель»");
  }

  // Опис
  const dUa = txt(p.descriptionTranslate);
  const dRu = txt(p.description);
  if (!dUa) add("desc", 6, "Немає українського опису");
  else if (dUa.length < 300) add("desc", 3, `Український опис короткий (${dUa.length} знаків) — краще 500+`);
  if (!dRu) add("desc", 3, "Немає російського опису");
  const hUa = p.descriptionTranslate ?? "";
  if (dUa) {
    if (!/<table/i.test(hUa)) add("desc", 3, "В описі немає таблиці характеристик — її найкраще читають Google і AI-пошук");
    if (!/Підходить|Сумісн/i.test(hUa)) add("desc", 3, "В описі немає блоку «Підходить до» з моделями");
    if (!/Як підібрати/i.test(hUa)) add("desc", 2, "В описі немає «Як підібрати» — це відповіді на питання покупців (AI-пошук їх цитує)");
    if (/\d\s*(грн|₴)/i.test(dUa)) add("desc", 2, "В описі є ціна — вона застаріє й не збігатиметься з ціною товару");
    if (/(\+?380|0\d{2})[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/.test(dUa)) add("desc", 2, "В описі є номер телефону — Google і Meta таке не люблять");
  }
  if (p.sameDescAsSibling) add("group", 3, "Опис такий самий, як в іншої картки цього товару — для SEO кожна картка має бути під свою модель");

  // Ключові
  const kUa = cnt(p.keywordsUa);
  const kRu = cnt(p.keywords);
  if (kUa < 5) add("kw", 2, `Мало ключових слів UA (${kUa}) — потрібно 5+ запитів «деталь + модель»`);
  if (kRu < 5) add("kw", 1, `Мало ключових слів RU (${kRu})`);

  // Характеристики й розміри
  const tpl = PART_TEMPLATES[type];
  if (tpl) {
    const keys = tpl.filter((f) => f.key);
    const missing = keys.filter((f) => !paramValue(p.params, f.name));
    if (missing.length) add("params", 5, `${type}: не заповнено ${missing.map((f) => f.short ?? f.name).join(", ")} — фільтри на сайті й підбір за розміром не працюють`);
  } else if (p.params.length < 2) add("params", 2, "Мало характеристик (менше 2) — додайте розміри, матеріал, кількість у комплекті");

  // Сумісність
  if (!p.fits.models.length && !p.fits.engines.length && !/масло|олива|рукавиц|шолом|окуляр|інструмент|ключ|герметик|змазк/i.test(ua + ru)) {
    add("fit", 4, "Немає перевіреної сумісності ✓ — товар не з'являється у фільтрі «Модель» і на сторінках моделей");
  }

  // Дані
  if (!p.manufacturer) add("data", 4, "Немає бренду — Google Покупки вимагають бренд, якщо немає GTIN");
  if (!p.categoryName) add("data", 5, "Немає категорії");
  if (!(p.price > 0)) add("data", 8, "Ціна 0 — товар не потрапить у рекламу");

  // Наявність
  if (p.stock <= 0 && p.sold90 >= 5 && !p.baseProductId) add("stock", 6, `Немає на складі, а за 90 днів продано ${p.sold90} шт — втрачені продажі`);

  // Ціна картки ≠ ціна основного × кількість
  if (p.baseProductId && p.basePrice && p.price > 0) {
    const want = Math.round(p.basePrice * (p.kitQty || 1));
    if (Math.abs(p.price - want) >= 1) add("group", 4, `Ціна картки ${p.price} ≠ ціні основного товару${p.kitQty > 1 ? ` × ${p.kitQty}` : ""} (${want}) — на сайті той самий товар коштує по-різному`);
  }
  return out.sort((a, b) => b.w - a.w);
}
