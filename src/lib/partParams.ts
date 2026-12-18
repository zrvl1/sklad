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
