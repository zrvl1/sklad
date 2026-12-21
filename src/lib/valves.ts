/**
 * Клапани двигуна (комплект впускний + випускний): розміри з назви постачальника, назви UA/RU,
 * опис у форматі карток і ключові запити.
 *   Клапани 157FMI CB-125, к-т 2 шт: впуск 24x5,5x72, випуск 21x5,5x72 мм, YBX
 * Розміри в назві: тарілка x стрижень x довжина, мм (без символу діаметра — Google його не приймає). Розміри не вигадуємо: лише з замірів.
 */
import type { ProductParam } from "@/lib/salesdrive";
import type { Fits } from "@/lib/stdNames";

// без імпорту partParams: цей файл працює і в браузері (живий перегляд назви)
const paramValue = (params: ProductParam[], name: string) => params.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())?.value.trim() ?? "";

export const VALVE_TYPE = "Клапани";

export type ValveSizes = { engine: string; models: string; inL: string; inD: string; inS: string; exL: string; exD: string; exS: string; qty: string; plus: boolean; brand: string };

export const P = {
  engine: "Двигун",
  inL: "Довжина впускного клапана, мм",
  inD: "Діаметр тарілки впускного клапана, мм",
  inS: "Діаметр стрижня впускного клапана, мм",
  exL: "Довжина випускного клапана, мм",
  exD: "Діаметр тарілки випускного клапана, мм",
  exS: "Діаметр стрижня випускного клапана, мм",
  qty: "Кількість у комплекті, шт",
} as const;

const num = (s: string) => s.replace(",", ".").replace(/\.0+$/, "");
const disp = (s: string) => s.replace(".", ",");
// коди двигунів: 157FMI, 165FMJ, 1P52FMI, 139QMB, 152QMI, 163FML, 172FMM, 166FMM, 147FMD
const ENGINE = /(?<![A-Za-z0-9])(?:1P)?\d{2,3}(?:F|Q)M[A-Z]{1,2}(?![A-Za-z0-9])/gi;

/** Розміри й двигун із назви постачальника. Тарілка більша — впускний. */
export function parseValveName(name: string): ValveSizes {
  const s = name.replace(/\s+/g, " ");
  const engines = [...new Set((s.match(ENGINE) ?? []).map((e) => e.toUpperCase()))];
  const r: ValveSizes = { engine: engines.join("/"), models: "", inL: "", inD: "", inS: "", exL: "", exD: "", exS: "", qty: "", plus: /\+\s*к-?т/i.test(s), brand: "" };
  // «(L-64/65мм)» — дві довжини (впуск/випуск невідомо, яка яка) — беремо лише коли однакові
  const L = /L\s*[-–=]?\s*(\d{2,3}(?:[.,]\d)?)(?:\s*\/\s*(\d{2,3}(?:[.,]\d)?))?\s*мм/i.exec(s);
  if (L && !L[2]) r.inL = r.exL = num(L[1]);
  // «Ø тарілок - 25/30мм», «діаметр 20/23 мм»
  const D = /(?:Ø\s*тарілок|діаметр)\s*[-–:]?\s*(\d{2}(?:[.,]\d)?)\s*\/\s*(\d{2}(?:[.,]\d)?)\s*мм/i.exec(s);
  if (D) {
    const [a, b] = [Number(num(D[1])), Number(num(D[2]))];
    r.inD = num(String(Math.max(a, b)));
    r.exD = num(String(Math.min(a, b)));
  }
  // мотоблочні: «впускний (h-95; D-35,8; d-7), випускний (h-95; D-29, d-7)»
  const side = (w: string) => new RegExp(`${w}\\p{L}*\\s*\\(([^)]*)\\)`, "iu").exec(s)?.[1] ?? "";
  for (const [w, k] of [["впуск", "in"], ["випуск", "ex"]] as const) {
    const t = side(w);
    if (!t) continue;
    const g = (re: RegExp) => (re.exec(t)?.[1] ? num(re.exec(t)![1]) : "");
    const h = g(/h\s*-\s*(\d+(?:[.,]\d+)?)/i);
    const dd = g(/D\s*-\s*(\d+(?:[.,]\d+)?)/);
    let st = g(/d\s*-\s*(\d+(?:[.,]\d+)?)/);
    let dd2 = dd;
    // «(h-89; d-27)» — один діаметр: це тарілка (стрижень так не пишуть)
    if (!dd2 && st && Number(st) > 12) [dd2, st] = [st, ""];
    if (k === "in") Object.assign(r, { inL: h || r.inL, inD: dd2 || r.inD, inS: st || r.inS });
    else Object.assign(r, { exL: h || r.exL, exD: dd2 || r.exD, exS: st || r.exS });
  }
  const q = /к-?т:?\s*(\d)\s*шт|к-?т на (\d) клапан/i.exec(s);
  r.qty = q ? q[1] || q[2] : "";
  if (/\bYBX\b|\(YB\)/.test(s)) r.brand = "YBX";
  else if (/\bTTG\b/.test(s)) r.brand = "TTG";
  // моделі — після останнього «-» («… - CB-125», «шт.- Дельта/Альфа») або після «шт.»
  const last = /[-–]\s+([^-–]+(?:-\d+[^-–]*)?)$/.exec(s)?.[1] ?? s.replace(/^.*?шт\.?/i, "");
  const lat: Record<string, string> = { А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X" };
  r.models = last
    .replace(ENGINE, " ")
    .replace(/\bYBX\b|\bTTG\b|Premium|\(YB\)|к-?т:?\s*\d\s*шт\.?/gi, " ")
    .replace(/[^\s,/]*[A-Za-z0-9][^\s,/]*/g, (w) => w.replace(/[АВСЕНКМОРТХ]/g, (c) => lat[c])) // «СG250», «CB-250СС» — латиницею
    .replace(/\(\s*\)/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,.\-–:]+|[\s,.\-–:)]+$/g, "")
    .trim();
  if (r.models.length > 40 || /[()]/.test(r.models)) r.models = "";
  return r;
}

/** Розміри з характеристик товару (основне джерело після створення) */
export function sizesFromParams(params: ProductParam[], fallback?: Partial<ValveSizes>): ValveSizes {
  const v = (k: keyof typeof P) => paramValue(params, P[k]);
  return {
    engine: v("engine") || fallback?.engine || "",
    models: fallback?.models ?? "",
    inL: v("inL"), inD: v("inD"), inS: v("inS"),
    exL: v("exL"), exD: v("exD"), exS: v("exS"),
    qty: v("qty") || fallback?.qty || "2",
    plus: fallback?.plus ?? false,
    brand: fallback?.brand ?? "",
  };
}

export function valveParams(z: ValveSizes): ProductParam[] {
  const out: ProductParam[] = [];
  for (const k of Object.keys(P) as (keyof typeof P)[]) {
    const val = k === "engine" ? z.engine.trim() : num(String(z[k as keyof ValveSizes] ?? "").trim());
    if (val) out.push({ name: P[k], type: "text", value: val });
  }
  return out;
}

// «24x5,5x72» (тарілка x стрижень x довжина), а якщо чогось бракує — словами: «тарілка 24, довжина 72»
const one = (D: string, S: string, L: string, ru = false) =>
  D && S && L
    ? `${disp(D)}x${disp(S)}x${disp(L)}`
    : [D && `${ru ? "тарелка" : "тарілка"} ${disp(D)}`, S && `${ru ? "стержень" : "стрижень"} ${disp(S)}`, L && `${ru ? "длина" : "довжина"} ${disp(L)}`].filter(Boolean).join(", ");

export type ValveText = { ok: boolean; why?: string; nameUa: string; nameRu: string; descUa: string; descRu: string; kwUa: string; kwRu: string };

/** Назви, опис і ключові запити для комплекту клапанів */
export function buildValve(z: ValveSizes, fits?: Fits | null): ValveText {
  // двигуна в параметрах немає, але є моделі з ✓ — беремо їх для назви
  if (!z.engine && !z.models && fits?.models.length) z = { ...z, models: fits.models.join(", ") };
  const empty = { nameUa: "", nameRu: "", descUa: "", descRu: "", kwUa: "", kwRu: "" };
  if (!z.engine && !z.models) return { ok: false, why: "вкажіть двигун або модель", ...empty };
  if (!z.inD || !z.exD) return { ok: false, why: "потрібні діаметри тарілок впускного й випускного", ...empty };
  if (Number(z.inD) < Number(z.exD)) return { ok: false, why: "тарілка впускного має бути більшою за випускний — перевірте заміри", ...empty };
  const qty = z.qty || "2";
  const kit = z.plus ? `к-т ${qty} шт + к-т на клапани` : `к-т ${qty} шт`;
  const kitRu = z.plus ? `к-т ${qty} шт + к-т на клапаны` : `к-т ${qty} шт`;
  const inUa = one(z.inD, z.inS, z.inL);
  const exUa = one(z.exD, z.exS, z.exL);
  const inRu = one(z.inD, z.inS, z.inL, true);
  const exRu = one(z.exD, z.exS, z.exL, true);
  const who = [z.engine, z.models].filter(Boolean).join(" ");
  const mk = (word: string, kk: string, a: string, inS: string, b: string, exS: string, withModels: boolean) =>
    `${word} ${withModels ? who : z.engine || z.models}, ${kk}: ${a} ${inS}, ${b} ${exS} мм${z.brand ? `, ${z.brand}` : ""}`.replace(/\s{2,}/g, " ");
  let nameUa = mk("Клапани", kit, "впуск", inUa, "випуск", exUa, true);
  let nameRu = mk("Клапаны", kitRu, "впуск", inRu, "выпуск", exRu, true);
  // ≤110 символів: спершу прибираємо моделі (лишається двигун)
  if (nameUa.length > 110 || nameRu.length > 110) {
    nameUa = mk("Клапани", kit, "впуск", inUa, "випуск", exUa, false);
    nameRu = mk("Клапаны", kitRu, "впуск", inRu, "выпуск", exRu, false);
  }

  const row = (a: string, v: string, u = " мм") => (v ? `<tr><td>${a}</td><td>${disp(v)}${u}</td></tr>` : "");
  const tUa = [
    z.engine && `<tr><td>Двигун</td><td>${z.engine}</td></tr>`,
    `<tr><td>Кількість у комплекті</td><td>${qty} шт (впускний + випускний)</td></tr>`,
    z.brand && `<tr><td>Бренд</td><td>${z.brand}</td></tr>`,
    row("Впускний: діаметр тарілки (D)", z.inD), row("Впускний: діаметр стрижня (d)", z.inS), row("Впускний: довжина (L)", z.inL),
    row("Випускний: діаметр тарілки (D)", z.exD), row("Випускний: діаметр стрижня (d)", z.exS), row("Випускний: довжина (L)", z.exL),
  ].filter(Boolean).join("\n");
  const tRu = [
    z.engine && `<tr><td>Двигатель</td><td>${z.engine}</td></tr>`,
    `<tr><td>Количество в комплекте</td><td>${qty} шт (впускной + выпускной)</td></tr>`,
    z.brand && `<tr><td>Бренд</td><td>${z.brand}</td></tr>`,
    row("Впускной: диаметр тарелки (D)", z.inD), row("Впускной: диаметр стержня (d)", z.inS), row("Впускной: длина (L)", z.inL),
    row("Выпускной: диаметр тарелки (D)", z.exD), row("Выпускной: диаметр стержня (d)", z.exS), row("Выпускной: длина (L)", z.exL),
  ].filter(Boolean).join("\n");

  const hasFits = Boolean(fits && (fits.models.length || fits.engines.length));
  const fitList = (eng: string): string[] =>
    hasFits
      ? [...fits!.models, ...fits!.engines.map((e) => `${eng} ${e}`)]
      : [...z.models.split(/\s*[,/]\s*/).filter(Boolean), ...z.engine.split("/").filter(Boolean).map((e) => `${eng} ${e}`)];
  const ul = (items: string[]) => (items.length ? `<ul>\n${items.map((x) => `<li>${x}</li>`).join("\n")}\n</ul>\n` : "");
  const fUa = fitList("двигун");
  const fRu = fitList("двигатель");

  const descUa =
    `<p>Комплект клапанів${z.engine ? ` для двигуна ${z.engine}` : ""}${z.models ? ` (${z.models})` : ""}: впускний і випускний, ${qty} шт.${z.plus ? " У комплекті також деталі на клапани, як на фото." : ""}</p>\n` +
    `<h3>Характеристики</h3>\n<table>\n${tUa}\n</table>\n` +
    (fUa.length ? `<h3>Підходить до</h3>\n${ul(fUa)}` : "") +
    `<p><b>Як підібрати:</b> заміряйте старий клапан штангенциркулем: діаметр тарілки (D), діаметр стрижня (d) і повну довжину (L). Впускний клапан має більшу тарілку, ніж випускний. Не впевнені — напишіть модель мотоцикла або код двигуна (вибитий на картері), підберемо. У назві розміри вказано так: тарілка x стрижень x довжина, мм.</p>\n` +
    `<p>Після заміни клапани притирають до сідел і виставляють теплові зазори за інструкцією до двигуна.</p>`;
  const descRu =
    `<p>Комплект клапанов${z.engine ? ` для двигателя ${z.engine}` : ""}${z.models ? ` (${z.models})` : ""}: впускной и выпускной, ${qty} шт.${z.plus ? " В комплекте также детали на клапаны, как на фото." : ""}</p>\n` +
    `<h3>Характеристики</h3>\n<table>\n${tRu}\n</table>\n` +
    (fRu.length ? `<h3>Подходит к</h3>\n${ul(fRu)}` : "") +
    `<p><b>Как подобрать:</b> замерьте старый клапан штангенциркулем: диаметр тарелки (D), диаметр стержня (d) и полную длину (L). Впускной клапан имеет большую тарелку, чем выпускной. Не уверены — напишите модель мотоцикла или код двигателя (выбит на картере), подберём. В названии размеры указаны так: тарелка x стержень x длина, мм.</p>\n` +
    `<p>После замены клапаны притирают к сёдлам и выставляют тепловые зазоры по инструкции к двигателю.</p>`;

  const engs = z.engine.split("/").filter(Boolean);
  const mods = z.models.split(/\s*[,/]\s*/).filter(Boolean);
  const kwUa = [
    ...engs.flatMap((e) => [`клапани ${e}`, `клапан впускний ${e}`, `клапан випускний ${e}`]),
    ...mods.flatMap((m) => [`клапани ${m}`, `клапана ${m}`]),
    "клапани на мотоцикл", "клапан впускний", "клапан випускний", `клапан ${disp(z.inD)} мм`,
  ];
  const kwRu = [
    ...engs.flatMap((e) => [`клапаны ${e}`, `клапан впускной ${e}`, `клапан выпускной ${e}`]),
    ...mods.flatMap((m) => [`клапаны ${m}`, `клапана ${m}`]),
    "клапаны на мотоцикл", "клапан впускной", "клапан выпускной", `клапан ${disp(z.inD)} мм`,
  ];
  return { ok: true, nameUa, nameRu, descUa, descRu, kwUa: [...new Set(kwUa)].join(", "), kwRu: [...new Set(kwRu)].join(", ") };
}
