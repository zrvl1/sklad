/**
 * Параметри запчастини за типом: окремі поля замість одного рядка тексту.
 * Значення зберігаються в характеристиках товару (product.params) під назвами полів —
 * звідти йдуть у SalesDrive, а з YML на Prom і Horoshop (фільтри на сайті).
 */
import { guessPartType } from "@/lib/fitSystems";
import type { ProductParam } from "@/lib/salesdrive";

export type ParamField = {
  /** назва характеристики (так вона піде на сайт) */
  name: string;
  /** коротка назва для форми і таблиць */
  short: string;
  kind: "num" | "select" | "text";
  options?: string[];
  /** допуск при пошуку за числом, ± (мм тощо) */
  tol?: number;
  /** поле визначає взаємозамінність: однакові значення таких полів → «такі ж розміри» */
  key?: boolean;
};

const PITCH: ParamField = { name: "Крок ланцюга", short: "Крок", kind: "select", options: ["415", "420", "428", "520", "525", "530"], key: true };
const TEETH: ParamField = { name: "Кількість зубів", short: "Z", kind: "num", key: true };
const THICK: ParamField = { name: "Товщина, мм", short: "Товщ.", kind: "num", tol: 0.5 };
// назви — як уже заведено в характеристиках товарів (щоб на сайті не було двох різних фільтрів)
const LEN: ParamField = { name: "Довжина троса, мм", short: "L", kind: "num", tol: 10, key: true };
const SHEATH: ParamField = { name: "Довжина кожуха, мм", short: "Кожух", kind: "num", tol: 10, key: true };
const EXIT = (side: string): ParamField => ({ name: "Вихід троса, мм", short: `Вихід (${side})`, kind: "num", tol: 5, key: true });
const ENDS = ["бочонок", "кулька", "петля", "різьба", "гайка", "защіпка", "інше"];

export const PART_TEMPLATES: Record<string, ParamField[]> = {
  "Зірка передня": [
    PITCH,
    TEETH,
    { name: "Кількість шліців", short: "Шліців", kind: "num", key: true },
    { name: "Діаметр посадковий, мм", short: "Діаметр посадки", kind: "num", tol: 0.5, key: true },
    // необов'язкові: є не в усіх постачальників, тому не впливають на «такі ж розміри»
    { name: "Відстань між шліцами, мм", short: "Між шліцами", kind: "num", tol: 0.3 },
    { name: "Ширина шліца, мм", short: "Ширина шліца", kind: "num", tol: 0.3 },
    { name: "Відстань між отворами кріплення, мм", short: "Між отворами", kind: "num", tol: 0.5 },
    { name: "Різьба отворів кріплення", short: "Різьба отворів", kind: "select", options: ["M5", "M6", "M8", "немає отворів"] },
    { name: "Зовнішній діаметр, мм", short: "Зовн. діаметр", kind: "num", tol: 1 },
    THICK,
  ],
  "Зірка задня": [
    PITCH,
    TEETH,
    { name: "Діаметр центрального отвору, мм", short: "Діаметр центру", kind: "num", tol: 0.5, key: true },
    { name: "Кількість отворів кріплення", short: "Отворів", kind: "num", key: true },
    { name: "Міжцентрова відстань отворів, мм", short: "PCD", kind: "num", tol: 1, key: true },
    { name: "Діаметр отворів, мм", short: "Діаметр отворів", kind: "num", tol: 0.5 },
    THICK,
  ],
  "Ланцюг привідний": [PITCH, { name: "Кількість ланок", short: "Ланок", kind: "num", key: true }],
  "Трос газу": [
    LEN,
    SHEATH,
    EXIT("карбюратор"),
    { name: "Кількість тросів", short: "Тросів", kind: "select", options: ["1", "2"], key: true },
    { name: "Наконечник біля ручки", short: "Біля ручки", kind: "select", options: ENDS },
    { name: "Наконечник з боку карбюратора", short: "Біля карбюратора", kind: "select", options: ENDS },
    { name: "Різьба регулювальника", short: "Регулювальник", kind: "select", options: ["немає", "M6", "M8", "M10", "M12"] },
  ],
  "Трос зчеплення": [
    LEN,
    SHEATH,
    EXIT("двигун"),
    { name: "Наконечник біля ручки", short: "Біля ручки", kind: "select", options: ENDS },
    { name: "Наконечник з боку двигуна", short: "Біля двигуна", kind: "select", options: ENDS },
    { name: "Різьба регулювальника", short: "Регулювальник", kind: "select", options: ["немає", "M6", "M8", "M10", "M12"] },
  ],
  "Трос гальма": [
    LEN,
    SHEATH,
    EXIT("гальмо"),
    { name: "Наконечник біля ручки", short: "Біля ручки", kind: "select", options: ENDS },
    { name: "Наконечник з боку гальма", short: "Біля гальма", kind: "select", options: ENDS },
  ],
  "Трос спідометра": [
    LEN,
    SHEATH,
    { name: "Кріплення до приладу", short: "До приладу", kind: "select", options: ["гайка", "защіпка", "інше"] },
    { name: "Кріплення до колеса", short: "До колеса", kind: "select", options: ["гайка", "защіпка", "квадрат", "інше"] },
  ],
};

PART_TEMPLATES["Фільтр повітряний"] = [
  { name: "Форма фільтра", short: "Форма", kind: "select", options: ["прямокутний", "круглий", "овальний", "конусний", "інше"], key: true },
  { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 1, key: true },
  { name: "Ширина, мм", short: "Шир.", kind: "num", tol: 1, key: true },
  { name: "Висота, мм", short: "Висота", kind: "num", tol: 1, key: true },
  { name: "Діаметр, мм", short: "Діаметр", kind: "num", tol: 1, key: true },
  { name: "Діаметр отвору, мм", short: "Діаметр отвору", kind: "num", tol: 1, key: true },
  // фільтр у зборі / конусний: внутрішній діаметр патрубка, яким фільтр надівається на карбюратор
  { name: "Діаметр посадки на карбюратор, мм", short: "Посадка", kind: "num", tol: 1, key: true },
  { name: "Матеріал", short: "Матеріал", kind: "select", options: ["папір", "поролон", "комбінований"] },
];

PART_TEMPLATES["Фільтр масляний"] = [
  { name: "Тип масляного фільтра", short: "Тип", kind: "select", options: ["картридж (вставний)", "з різьбою (накручується)", "сітка"], key: true },
  { name: "Висота, мм", short: "Висота", kind: "num", tol: 1, key: true },
  { name: "Діаметр, мм", short: "Діаметр", kind: "num", tol: 1, key: true },
  { name: "Діаметр отвору, мм", short: "Діаметр отвору", kind: "num", tol: 1, key: true },
  { name: "Різьблення", short: "Різьба", kind: "select", options: ["M20×1.5", "3/4-16 UNF", "M16×1.5", "інше"] },
];

// клапани: кожен розмір окремо для впускного й випускного (так шукають і так фільтрують на сайті)
const VALVE = (side: "впускного" | "випускного", s: string): ParamField[] => [
  { name: `Довжина ${side} клапана, мм`, short: `L ${s}`, kind: "num", tol: 0.5, key: true },
  { name: `Діаметр тарілки ${side} клапана, мм`, short: `Ø тарілки ${s}`, kind: "num", tol: 0.3, key: true },
  { name: `Діаметр стрижня ${side} клапана, мм`, short: `Ø стрижня ${s}`, kind: "num", tol: 0.1, key: true },
];
PART_TEMPLATES["Клапани"] = [
  { name: "Двигун", short: "Двигун", kind: "text" },
  ...VALVE("впускного", "впуск"),
  ...VALVE("випускного", "випуск"),
  { name: "Кількість у комплекті, шт", short: "У к-ті, шт", kind: "select", options: ["1", "2", "4"] },
];

// ── решта типів деталей: поля, за якими деталь підбирають і порівнюють аналоги ──
const ENGINE: ParamField = { name: "Двигун", short: "Двигун", kind: "text" };
const SIDE: ParamField = { name: "Сторона", short: "Сторона", kind: "select", options: ["ліва", "права", "універсальна"], key: true };
const REPAIR: ParamField = { name: "Ремонтний розмір", short: "Ремонт", kind: "select", options: ["STD", "0.25", "0.50", "0.75", "1.00"], key: true };
const PADS: ParamField[] = [
  { name: "Тип гальма", short: "Тип", kind: "select", options: ["дискове", "барабанне"], key: true },
  { name: "Довжина колодки, мм", short: "Довж.", kind: "num", tol: 1, key: true },
  { name: "Висота колодки, мм", short: "Висота", kind: "num", tol: 1, key: true },
  { name: "Товщина колодки, мм", short: "Товщ.", kind: "num", tol: 0.5 },
  { name: "Діаметр барабана, мм", short: "Барабан", kind: "num", tol: 1, key: true },
  { name: "Ширина колодки, мм", short: "Ширина", kind: "num", tol: 1 },
];
PART_TEMPLATES["Колодки передні"] = PADS;
PART_TEMPLATES["Колодки задні"] = PADS;
PART_TEMPLATES["Диски зчеплення"] = [
  ENGINE,
  { name: "Кількість фрикційних дисків, шт", short: "Дисків", kind: "num", key: true },
  { name: "Зовнішній діаметр, мм", short: "Зовн. діам.", kind: "num", tol: 0.5, key: true },
  { name: "Внутрішній діаметр, мм", short: "Внутр. діам.", kind: "num", tol: 0.5 },
  { name: "Кількість виступів, шт", short: "Виступів", kind: "num", key: true },
  { name: "Товщина диска, мм", short: "Товщ.", kind: "num", tol: 0.1 },
];
PART_TEMPLATES["Кільця поршневі"] = [
  ENGINE,
  { name: "Діаметр, мм", short: "Діаметр", kind: "num", tol: 0.05, key: true },
  REPAIR,
  { name: "Товщина кільця, мм", short: "Товщ.", kind: "num", tol: 0.05 },
];
PART_TEMPLATES["Поршнева група"] = [
  ENGINE,
  { name: "Діаметр поршня, мм", short: "Поршень", kind: "num", tol: 0.05, key: true },
  { name: "Діаметр пальця, мм", short: "Палець", kind: "num", tol: 0.05, key: true },
  REPAIR,
];
PART_TEMPLATES["Свічка запалювання"] = [
  { name: "Маркування свічки", short: "Маркування", kind: "text", key: true },
  { name: "Різьба свічки", short: "Різьба", kind: "select", options: ["M10", "M12", "M14", "M18"], key: true },
  { name: "Довжина різьби, мм", short: "Довж. різьби", kind: "num", tol: 0.5, key: true },
  { name: "Розмір ключа, мм", short: "Ключ", kind: "num" },
];
PART_TEMPLATES["Привід спідометра"] = [
  { name: "Діаметр отвору під вісь, мм", short: "Під вісь", kind: "num", tol: 0.3, key: true },
  { name: "Ширина, мм", short: "Ширина", kind: "num", tol: 0.5, key: true },
  { name: "Кількість виступів приводу, шт", short: "Виступів", kind: "num", key: true },
];
PART_TEMPLATES["Карбюратор"] = [
  ENGINE,
  { name: "Модель карбюратора", short: "Модель", kind: "text", key: true },
  { name: "Діаметр дифузора, мм", short: "Дифузор", kind: "num", tol: 0.5, key: true },
  { name: "Міжцентрова відстань кріплення, мм", short: "Кріплення", kind: "num", tol: 1, key: true },
  { name: "Підсос", short: "Підсос", kind: "select", options: ["ручний важіль", "тросовий", "електричний"] },
];
PART_TEMPLATES["Важіль зчеплення"] = [SIDE, { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 2, key: true }];
PART_TEMPLATES["Важіль гальма"] = [
  SIDE,
  { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 2, key: true },
  { name: "Привід гальма", short: "Привід", kind: "select", options: ["гідравлічний", "тросовий"], key: true },
];
PART_TEMPLATES["Дзеркала"] = [
  { name: "Різьба кріплення", short: "Різьба", kind: "select", options: ["M8", "M10"], key: true },
  { name: "Напрям різьби", short: "Напрям", kind: "select", options: ["права на обох", "ліва + права"], key: true },
  { name: "Кількість у комплекті, шт", short: "У к-ті", kind: "select", options: ["1", "2"] },
];
PART_TEMPLATES["Демпферні гумки"] = [
  { name: "Кількість у комплекті, шт", short: "У к-ті", kind: "num", key: true },
  { name: "Висота, мм", short: "Висота", kind: "num", tol: 1, key: true },
  { name: "Ширина, мм", short: "Ширина", kind: "num", tol: 1, key: true },
];
PART_TEMPLATES["Лапка КПП"] = [
  { name: "Кількість шліців", short: "Шліців", kind: "num", key: true },
  { name: "Діаметр посадковий, мм", short: "Посадка", kind: "num", tol: 0.5, key: true },
  { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 2 },
];
PART_TEMPLATES["Натягувач ланцюга"] = [
  { name: "Діаметр ролика, мм", short: "Ролик", kind: "num", tol: 0.5, key: true },
  { name: "Ширина ролика, мм", short: "Ширина", kind: "num", tol: 0.5, key: true },
  { name: "Діаметр осі, мм", short: "Вісь", kind: "num", tol: 0.3, key: true },
];
PART_TEMPLATES["Слайдер ланцюга"] = [
  { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 2, key: true },
  { name: "Міжцентрова відстань кріплення, мм", short: "Кріплення", kind: "num", tol: 1, key: true },
];
PART_TEMPLATES["Сальник амортизатора"] = [
  { name: "Внутрішній діаметр, мм", short: "Внутр.", kind: "num", tol: 0.3, key: true },
  { name: "Зовнішній діаметр, мм", short: "Зовн.", kind: "num", tol: 0.3, key: true },
  { name: "Висота, мм", short: "Висота", kind: "num", tol: 0.3, key: true },
  { name: "Комплектація", short: "К-т", kind: "select", options: ["сальник", "пильник", "сальник + пильник"] },
];
PART_TEMPLATES["Замок запалювання"] = [
  { name: "Кількість проводів", short: "Проводів", kind: "num", key: true },
  { name: "Комплектація", short: "К-т", kind: "select", options: ["лише замок", "замок + кришка бака", "повний комплект замків"] },
];
PART_TEMPLATES["Кран паливний"] = [
  { name: "Тип крана", short: "Тип", kind: "select", options: ["механічний", "вакуумний"], key: true },
  { name: "Кріплення до бака", short: "Кріплення", kind: "select", options: ["різьба", "на 2 болти", "інше"], key: true },
  { name: "Діаметр штуцера, мм", short: "Штуцер", kind: "num", tol: 0.5, key: true },
];
PART_TEMPLATES["Ручки керма"] = [
  { name: "Діаметр керма, мм", short: "Кермо", kind: "select", options: ["22", "25.4"], key: true },
  { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 3 },
];
PART_TEMPLATES["Акумулятор"] = [
  { name: "Напруга, В", short: "В", kind: "select", options: ["6", "12"], key: true },
  { name: "Ємність, А·год", short: "А·год", kind: "num", key: true },
  { name: "Довжина, мм", short: "Довж.", kind: "num", tol: 2, key: true },
  { name: "Ширина, мм", short: "Шир.", kind: "num", tol: 2, key: true },
  { name: "Висота, мм", short: "Висота", kind: "num", tol: 2, key: true },
  { name: "Полярність", short: "Полярність", kind: "select", options: ["+ ліворуч", "+ праворуч"], key: true },
];
PART_TEMPLATES["Глушник"] = [{ name: "Діаметр вхідної труби, мм", short: "Вхід", kind: "num", tol: 1, key: true }];
PART_TEMPLATES["Прокладки двигуна"] = [ENGINE, { name: "Склад набору", short: "Набір", kind: "text" }];
PART_TEMPLATES["Фільтр паливний"] = [{ name: "Діаметр штуцера, мм", short: "Штуцер", kind: "num", tol: 0.5, key: true }];

PART_TEMPLATES["Блоки керування"] = [
  { name: "Комплектація блоків", short: "К-т", kind: "select", options: ["лівий + правий", "лівий", "правий"], key: true },
  { name: "Важіль підсосу", short: "Підсос", kind: "select", options: ["немає", "є (важіль на лівому пульті)"], key: true },
  { name: "Діаметр керма, мм", short: "Кермо", kind: "select", options: ["22", "25.4"], key: true },
];

PART_TEMPLATES["Датчик спідометра"] = [
  { name: "Різьба датчика", short: "Різьба", kind: "select", options: ["M8", "M10", "M12"], key: true },
  { name: "Довжина кабелю, см", short: "Кабель, см", kind: "num", tol: 3, key: true },
  { name: "Кількість проводів", short: "Проводів", kind: "num", key: true },
];

export const TEMPLATE_TYPES = Object.keys(PART_TEMPLATES);

/** Тип запчастини товару: заданий вручну або з назви */
export function productPartType(p: { partType?: string | null; name: string; nameTranslate?: string | null }): string {
  return p.partType?.trim() || guessPartType(p.nameTranslate || p.name);
}

const low = (s: string) => s.trim().toLowerCase();

export function paramValue(params: ProductParam[], name: string): string {
  return params.find((x) => low(x.name) === low(name))?.value.trim() ?? "";
}

export const toNum = (s: string) => {
  const n = Number(s.replace(",", ".").replace(/[^\d.]/g, ""));
  return s.trim() && Number.isFinite(n) ? n : null;
};

/** Чи відповідає значення фільтру (число з допуском або точний збіг) */
export function matchField(f: ParamField, value: string, want: string, tolOverride?: number): boolean {
  if (!want.trim()) return true;
  if (!value) return false;
  if (f.kind === "num") {
    const a = toNum(value),
      b = toNum(want);
    if (a === null || b === null) return false;
    return Math.abs(a - b) <= (tolOverride ?? f.tol ?? 0) + 1e-9;
  }
  return low(value) === low(want);
}

/** Ключ взаємозамінності: значення key-полів (усі мають бути заповнені) */
export function sizeKey(type: string, params: ProductParam[]): string | null {
  const t = PART_TEMPLATES[type];
  if (!t) return null;
  const keys = t.filter((f) => f.key);
  const vals = keys.map((f) => paramValue(params, f.name));
  if (vals.some((v) => !v)) return null;
  return `${type}|${vals.map((v) => low(v)).join("|")}`;
}

/** Чи «такі ж розміри» з урахуванням допусків (усі key-поля заповнені в обох) */
export function sameSize(type: string, a: ProductParam[], b: ProductParam[]): boolean {
  const t = PART_TEMPLATES[type];
  if (!t) return false;
  // порівнюємо key-поля, заповнені хоча б в одному товарі (у круглого фільтра немає довжини, у прямокутного — діаметрів)
  const used = t.filter((f) => f.key && (paramValue(a, f.name) || paramValue(b, f.name)));
  if (used.length < 2) return false;
  return used.every((f) => {
    const va = paramValue(a, f.name),
      vb = paramValue(b, f.name);
    return Boolean(va && vb) && matchField(f, va, vb);
  });
}

/** Короткий рядок розмірів: «Крок 428 · Z 15 · Шліців 16» */
export function sizeLine(type: string, params: ProductParam[]): string {
  const t = PART_TEMPLATES[type];
  if (!t) return "";
  return t
    .map((f) => {
      const v = paramValue(params, f.name);
      return v ? `${f.short} ${v}` : "";
    })
    .filter(Boolean)
    .join(" · ");
}
