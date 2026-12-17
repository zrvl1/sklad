/**
 * Стандарт назв і описів для зірок і ланцюгів:
 *   Зірка передня 520-14T SFR <моделі>        / Звезда передняя 520-14T SFR <модели>
 *   Ланцюг привідний 428H-132L SFR GOLD посилений <моделі> / Цепь приводная 428H-132L SFR GOLD усиленная …
 * Розмір береться з полів «Параметри», а якщо їх немає — з поточної назви («520*14», «428H x 128L»).
 */
import type { ProductParam } from "@/lib/salesdrive";
import { PART_TEMPLATES, paramValue } from "@/lib/partParams";

export const STD_TYPES = ["Зірка передня", "Зірка задня", "Ланцюг привідний"] as const;
export type StdType = (typeof STD_TYPES)[number];

const TYPE_RU: Record<StdType, string> = { "Зірка передня": "Звезда передняя", "Зірка задня": "Звезда задняя", "Ланцюг привідний": "Цепь приводная" };

/** бренди запчастин, які пишемо після розміру (не марки мотоциклів) */
const PART_BRANDS = ["SFR", "Fengri", "CHOHO", "KMC", "DID", "JT", "Yongli", "Temo", "MotoTech", "JH", "Excellent", "AFAM", "Regina", "TTG", "Otom", "Delimoto", "ZK"];

const cyr2lat = (s: string) => s.replace(/Н/g, "H").replace(/н/g, "h").replace(/О/g, "O").replace(/о/g, "o").replace(/Т/g, "T").replace(/т/g, "t").replace(/Х/g, "X").replace(/х/g, "x");

export type Parsed = { pitch: string; count: string; suffix: string; match: string; index: number } | null;

/** «520*14», «428H-16T», «520 x 14» — крок і зуби; для ланцюга — крок, суфікс (H, HO, VX) і ланки */
export function parseSize(type: StdType, name: string): Parsed {
  const s = cyr2lat(name);
  if (type === "Ланцюг привідний") {
    // «L»/«T» лише впритул до числа й не початок слова: «520*13 Tekken» — T належить моделі
    const m = /(?<![\d.])(4[12]\d|5[23]\d|6[34]\d)\s*([A-Za-z]{0,4})\s*[-*x×]?\s*(\d{2,3})(?:L(?![A-Za-z]))?(?![\d.])/i.exec(s);
    if (!m || Number(m[3]) < 60) return null;
    return { pitch: m[1], suffix: m[2].toUpperCase(), count: m[3], match: m[0], index: m.index };
  }
  const m = /(?<![\d.])(4[12]\d|5[23]\d|6[34]\d)\s*H?\s*[-*x×]\s*(\d{2})(?:T(?![A-Za-z]))?(?![\d.])/i.exec(s);
  if (!m) return null;
  return { pitch: m[1], suffix: "", count: m[2], match: m[0], index: m.index };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Що лишається від старої назви після прибирання типу, розміру, бренду й ознак — моделі та двигуни */
function tailOf(type: StdType, name: string, brand: string | null): string {
  // cyr2lat міняє літери один до одного, тож позиція розміру в оригінальній назві та сама
  let t = name;
  const p = parseSize(type, name);
  if (p) t = `${t.slice(0, p.index)} ${t.slice(p.index + p.match.length)}`;
  // \b у JS не працює з кирилицею — межі слова через \p{L}
  const W = (alts: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alts})(?![\\p{L}\\d])`, "giu");
  t = t
    .replace(W("зірочк[аи]|зірк[аи]|звезд[аы]|звездочк[аи]|ланцюг|цеп[ьи]|передн(?:я|ій|яя|ей|ий)|задн(?:я|ій|яя|ей|ий)|привідн(?:ий|а)|приводн(?:ая|ой)|ланок|ланки|звен\\p{L}*|зубів|зуб(?:и|ьев|ья|а)|трансміс(?:ії|ія)|трансмисси[ия]"), " ")
    .replace(W("(?:на|для) (?:мото(?:цикл[аи]?)?|мопед[аи]?|скутер[аи]?)"), " ")
    .replace(W("мото|мотоцикл[аи]?|мопед|gold|золот\\p{L}*|посилен\\p{L}*|усилен\\p{L}*|сальников\\p{L}*|o-?ring|гартован\\p{L}*|закал[её]н\\p{L}*|кал[её]н\\p{L}*|загартован\\p{L}*"), " ")
    .replace(/«[^»]*»/g, (x) => (/гарт|закал/i.test(x) ? " " : x));
  for (const b of [...PART_BRANDS, "Tata", "Тата", ...(brand ? [brand] : [])]) t = t.replace(new RegExp(`(^|[\\s,(])${esc(b)}(?=$|[\\s,)])`, "gi"), "$1 ");
  return t
    .replace(/«\s*»|"\s*"/g, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,.\-–—:]+|[\s,.\-–—:]+$/g, "")
    .trim();
}

export function partBrand(name: string, manufacturer: string | null, vehicleBrands: Set<string>): string | null {
  const s = cyr2lat(name);
  for (const b of PART_BRANDS) if (new RegExp(`(^|[\\s,(])${esc(b)}(?=$|[\\s,)])`, "i").test(s)) return b;
  const m = manufacturer?.trim();
  // постачальники й країни — не бренд запчастини
  const NOT_BRANDS = /^(tata|тата|mot-?o(\.com)?|sks( service)?|китай|china|україна|ukraine)$/i;
  if (m && !vehicleBrands.has(m.toLowerCase()) && !NOT_BRANDS.test(m) && m.length <= 20) return m;
  return null;
}

/** 1 зуб, 2 зуби, 5 зубів (форми: один, кілька, багато) */
const plural = (n: string, one: string, few: string, many: string) => {
  const k = Number(n);
  if (!Number.isInteger(k)) return many;
  const d = k % 10, h = k % 100;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
};

/** Перевірені (✓) моделі й двигуни з бази сумісності — для блоку «Підходить до» */
export type Fits = { models: string[]; engines: string[] };

export type StdResult = {
  ok: boolean;
  why?: string;
  nameUa: string;
  nameRu: string;
  /** характеристики, яких бракувало і які взято з назви */
  addParams: ProductParam[];
  descUa: string;
  descRu: string;
};

/** Нова назва, бракуючі характеристики й стандартний опис для зірки чи ланцюга */
export function buildStd(
  type: StdType,
  p: { name: string; nameTranslate: string | null; params: ProductParam[] },
  brand: string | null,
  fits?: Fits | null
): StdResult {
  const ua0 = p.nameTranslate?.trim() || p.name;
  const ru0 = p.name;
  const parsed = parseSize(type, ua0) ?? parseSize(type, ru0);
  const chain = type === "Ланцюг привідний";
  const countName = chain ? "Кількість ланок" : "Кількість зубів";
  const pitch = paramValue(p.params, "Крок ланцюга") || parsed?.pitch || "";
  const count = paramValue(p.params, countName) || parsed?.count || "";
  if (!pitch || !count) return { ok: false, why: "не знайдено крок або кількість зубів/ланок", nameUa: ua0, nameRu: ru0, addParams: [], descUa: "", descRu: "" };

  const addParams: ProductParam[] = [];
  if (!paramValue(p.params, "Крок ланцюга")) addParams.push({ name: "Крок ланцюга", type: "text", value: pitch });
  if (!paramValue(p.params, countName)) addParams.push({ name: countName, type: "text", value: count });

  const src = `${ua0} ${ru0}`;
  const gold = /gold|золот/i.test(src);
  const oring = /сальник|o-?ring/i.test(src) || /O/.test(parsed?.suffix ?? "");
  const heavy = /посил|усил/i.test(src) || /H/.test(parsed?.suffix ?? "");
  const hard = /гартов|загартов|закал/i.test(src);
  const suffix = chain ? (parsed?.suffix || (heavy ? "H" : "")) : "";
  const code = chain ? `${pitch}${suffix}-${count}L` : `${pitch}-${count}T`;

  // з хвоста — повтори кроку/кількості («520 з сальниками 104»), «з сальниками», D.I.D, назва магазину
  const clean = (t: string) =>
    t
      .replace(new RegExp(`(?<![\\p{L}\\d])(?:${pitch}|${count})(?![\\p{L}\\d])`, "gu"), " ")
      .replace(/(?<![\p{L}\d])(?:з|с|со) сальник\p{L}*(?![\p{L}\d])/giu, " ")
      .replace(/(?<![\p{L}\d])D\.I\.D\.?|Crane[\s-]?Moto/gi, " ")
      .replace(/\s+,/g, ",")
      .replace(/\s{2,}/g, " ")
      .replace(/^[\s,.\-–—:]+|[\s,.\-–—:]+$/g, "")
      .trim();
  const tailUa = clean(tailOf(type, ua0, brand));
  const tailRu = clean(tailOf(type, ru0, brand)) || tailUa;
  const qUa = [gold && "GOLD", oring && "сальниковий", heavy && chain && "посилений", hard && !chain && "гартована"].filter(Boolean).join(" ");
  const qRu = [gold && "GOLD", oring && "сальниковая", heavy && chain && "усиленная", hard && !chain && "закалённая"].filter(Boolean).join(" ");
  const join = (...a: (string | null | false)[]) => a.filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
  // ланцюги: «Ланцюг привідний на мотоцикл 428H-132L SFR GOLD посилений …» — так шукають у Google/Prom
  const nameUa = join(type, chain && "на мотоцикл", code, brand, qUa, tailUa);
  const nameRu = join(TYPE_RU[type], chain && "на мотоцикл", code, brand, qRu, tailRu);

  // опис у форматі карток: вступ, характеристики, підходить до, як підібрати, порада
  const all = [...p.params, ...addParams];
  const rowsUa = (PART_TEMPLATES[type] ?? [])
    .map((f) => [f.name.replace(/, мм$/, ""), paramValue(all, f.name) + (f.name.endsWith(", мм") && paramValue(all, f.name) ? " мм" : "")] as const)
    .filter(([, v]) => v.trim());
  const RU: Record<string, string> = {
    "Крок ланцюга": "Шаг цепи",
    "Кількість зубів": "Количество зубьев",
    "Кількість ланок": "Количество звеньев",
    "Кількість шліців": "Количество шлицов",
    "Діаметр посадковий": "Посадочный диаметр",
    "Відстань між шліцами": "Расстояние между шлицами",
    "Ширина шліца": "Ширина шлица",
    "Відстань між отворами кріплення": "Расстояние между отверстиями крепления",
    "Різьба отворів кріплення": "Резьба отверстий крепления",
    "Зовнішній діаметр": "Внешний диаметр",
    "Діаметр центрального отвору": "Диаметр центрального отверстия",
    "Кількість отворів кріплення": "Количество отверстий крепления",
    "Міжцентрова відстань отворів": "Межцентровое расстояние отверстий",
    "Діаметр отворів": "Диаметр отверстий",
    "Товщина": "Толщина",
  };
  const extraUa: [string, string][] = [];
  const extraRu: [string, string][] = [];
  if (chain && (gold || oring || heavy)) {
    extraUa.push(["Тип", [heavy && "посилений", oring && "сальниковий", gold && "GOLD"].filter(Boolean).join(", ")]);
    extraRu.push(["Тип", [heavy && "усиленная", oring && "сальниковая", gold && "GOLD"].filter(Boolean).join(", ")]);
  }
  if (!chain && hard) {
    extraUa.push(["Матеріал", "сталь, загартована"]);
    extraRu.push(["Материал", "сталь, закалённая"]);
  }
  if (brand) {
    extraUa.unshift(["Бренд", brand]);
    extraRu.unshift(["Бренд", brand]);
  }
  const table = (rows: (readonly [string, string])[]) => `<table>\n${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("\n")}\n</table>`;
  const li = (t: string) => (t ? `<h3>__H__</h3>\n<ul>\n${t.split(/\s*,\s*/).filter(Boolean).map((x) => `<li>${x}</li>`).join("\n")}\n</ul>\n` : "");

  const what = chain ? `Привідний ланцюг ${code}${brand ? ` ${brand}` : ""}` : `${type === "Зірка передня" ? "Передня" : "Задня"} зірка ${code}${brand ? ` ${brand}` : ""}`;
  const whatRu = chain ? `Приводная цепь ${code}${brand ? ` ${brand}` : ""}` : `${type === "Зірка передня" ? "Передняя" : "Задняя"} звезда ${code}${brand ? ` ${brand}` : ""}`;
  const introUa = chain
    ? `${what}: крок ${pitch}, ${count} ${plural(count, "ланка", "ланки", "ланок")}${tailUa ? `, для ${tailUa}` : ""}.${heavy ? " Посилений ланцюг для мотоциклів 125–300 см³." : ""}`
    : `${what}: крок ланцюга ${pitch}, ${count} ${plural(count, "зуб", "зуби", "зубів")}${tailUa ? `, для ${tailUa}` : ""}.`;
  const introRu = chain
    ? `${whatRu}: шаг ${pitch}, ${count} ${plural(count, "звено", "звена", "звеньев")}${tailRu ? `, для ${tailRu}` : ""}.${heavy ? " Усиленная цепь для мотоциклов 125–300 см³." : ""}`
    : `${whatRu}: шаг цепи ${pitch}, ${count} ${plural(count, "зуб", "зуба", "зубьев")}${tailRu ? `, для ${tailRu}` : ""}.`;
  const howUa = chain
    ? `<p><b>Як підібрати:</b> порівняйте крок (маркування на пластинах ланцюга) і кількість ланок зі старим ланцюгом. Довший ланцюг можна вкоротити під потрібну довжину. Не впевнені — напишіть модель мотоцикла і розміри зірок, підберемо.</p>\n<p>Перевіряйте натяг ланцюга кожні 500 км і змащуйте його після дощу та миття.</p>`
    : type === "Зірка передня"
      ? `<p><b>Як підібрати:</b> порівняйте крок ланцюга, кількість зубів і посадку (кількість шліців, діаметр) зі старою зіркою. Не впевнені — напишіть модель мотоцикла і код двигуна, підберемо.</p>\n<p>Міняйте зірки разом із ланцюгом: зношена зірка швидко «з'їдає» новий ланцюг.</p>`
      : `<p><b>Як підібрати:</b> порівняйте крок ланцюга, кількість зубів, діаметр центрального отвору та розташування отворів кріплення зі старою зіркою. Не впевнені — напишіть модель мотоцикла, підберемо.</p>\n<p>Міняйте зірки разом із ланцюгом: зношена зірка швидко «з'їдає» новий ланцюг.</p>`;
  const howRu = chain
    ? `<p><b>Как подобрать:</b> сравните шаг (маркировка на пластинах цепи) и количество звеньев со старой цепью. Более длинную цепь можно укоротить под нужную длину. Не уверены — напишите модель мотоцикла и размеры звёзд, подберём.</p>\n<p>Проверяйте натяжение цепи каждые 500 км и смазывайте её после дождя и мойки.</p>`
    : type === "Зірка передня"
      ? `<p><b>Как подобрать:</b> сравните шаг цепи, количество зубьев и посадку (количество шлицов, диаметр) со старой звездой. Не уверены — напишите модель мотоцикла и код двигателя, подберём.</p>\n<p>Меняйте звёзды вместе с цепью: изношенная звезда быстро «съедает» новую цепь.</p>`
      : `<p><b>Как подобрать:</b> сравните шаг цепи, количество зубьев, диаметр центрального отверстия и расположение отверстий крепления со старой звездой. Не уверены — напишите модель мотоцикла, подберём.</p>\n<p>Меняйте звёзды вместе с цепью: изношенная звезда быстро «съедает» новую цепь.</p>`;

  // «Підходить до»: перевірені моделі й двигуни з бази сумісності, а якщо їх немає — моделі з назви
  const ul = (items: string[]) => `<ul>\n${items.map((x) => `<li>${x}</li>`).join("\n")}\n</ul>\n`;
  const hasFits = Boolean(fits && (fits.models.length || fits.engines.length));
  const fitsUa = hasFits ? `<h3>Підходить до</h3>\n${ul([...fits!.models, ...fits!.engines.map((e) => `двигун ${e}`)])}` : li(tailUa).replace("__H__", "Підходить до");
  const fitsRu = hasFits ? `<h3>Подходит к</h3>\n${ul([...fits!.models, ...fits!.engines.map((e) => `двигатель ${e}`)])}` : li(tailRu).replace("__H__", "Подходит к");

  // посадка словами — щоб покупець звірив зі своєю зіркою без таблиці
  const v = (n: string) => paramValue(all, n).replace(".", ",");
  let fitUa = "";
  let fitRu = "";
  if (type === "Зірка задня" && v("Діаметр центрального отвору, мм") && v("Кількість отворів кріплення")) {
    const holes = v("Кількість отворів кріплення");
    const hd = v("Діаметр отворів, мм");
    const pcd = v("Міжцентрова відстань отворів, мм");
    fitUa = `<p><b>Посадка:</b> центральний отвір ${v("Діаметр центрального отвору, мм")} мм, ${holes} ${plural(holes, "отвір", "отвори", "отворів")} кріплення${hd ? ` по ${hd} мм` : ""}${pcd ? `, міжцентрова відстань ${pcd} мм` : ""}.</p>\n`;
    fitRu = `<p><b>Посадка:</b> центральное отверстие ${v("Діаметр центрального отвору, мм")} мм, ${holes} ${plural(holes, "отверстие", "отверстия", "отверстий")} крепления${hd ? ` по ${hd} мм` : ""}${pcd ? `, межцентровое расстояние ${pcd} мм` : ""}.</p>\n`;
  }
  if (type === "Зірка передня" && v("Кількість шліців") && v("Діаметр посадковий, мм")) {
    fitUa = `<p><b>Посадка:</b> ${v("Кількість шліців")} ${plural(v("Кількість шліців"), "шліц", "шліци", "шліців")}, посадковий діаметр ${v("Діаметр посадковий, мм")} мм.</p>\n`;
    fitRu = `<p><b>Посадка:</b> ${v("Кількість шліців")} ${plural(v("Кількість шліців"), "шлиц", "шлица", "шлицов")}, посадочный диаметр ${v("Діаметр посадковий, мм")} мм.</p>\n`;
  }

  const descUa = `<p>${introUa}</p>\n<h3>Характеристики</h3>\n${table([...extraUa, ...rowsUa])}\n${fitUa}${fitsUa}${howUa}`;
  const descRu = `<p>${introRu}</p>\n<h3>Характеристики</h3>\n${table([...extraRu, ...rowsUa.map(([a, b]) => [RU[a] ?? a, b] as const)])}\n${fitRu}${fitsRu}${howRu}`;
  return { ok: true, nameUa, nameRu, addParams, descUa, descRu };
}
