/**
 * Пошук моделей техніки в назві й описі товару: «Гальмівні колодки задні Lifan KP150, KP200, JR200…»,
 * список <li> в описі, коди двигунів (R190 (190N), 178F/186F, 172FMM).
 * Без звернень до бази: список відомих моделей передається параметром — так функцію легко перевіряти.
 */
import { KNOWN } from "@/lib/vehicleBrands";

export type KnownVehicle = { id: number; brand: string; model: string; kind: string; engine: string | null; aliases: string | null };

export type Found = {
  /** ключ для групування: «v12» — модель з бази, «n:lifan|kp200» — нова модель */
  key: string;
  vehicleId: number | null;
  brand: string;
  model: string;
  /** заводський код з дужок, напр. LF200-10B */
  alias: string | null;
  kind: string;
  engine: boolean;
};

export const PLATFORM_BRAND = "Двигун";

/** «KP 200», «kp-200», «KP200» → «kp200» */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[×хx*]/g, "x")
    .replace(/[\s\-_.()'"«»]/g, "");

const CYR = /[а-яіїєґё]/i;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Коди двигунів: 139QMB, 152FMH, 163FML, 172FMM, 168F, 178F, 186F, 190N, R190, ZS174MN, 1P39QMB, 1E40F, CG200
const ENGINE_SRC =
  "R1[6-9]\\dN?|1[6-9]\\dN|1[3-9]\\dF(?:M[A-Z]{1,2}|D|E)?|1[3-9]\\dQM[A-Z]{1,2}|ZS1\\d{2}[A-Z]{2,3}|1P\\d{2}[A-Z]{2,5}|1E\\d{2}F|CG[\\s-]?\\d{3}";
const ENGINE_ANY = new RegExp(`(?<![\\p{L}\\p{N}])(${ENGINE_SRC})(?![\\p{L}\\p{N}])(?:\\s*\\(\\s*(${ENGINE_SRC})\\s*\\))?`, "giu");
const ENGINE_FULL = new RegExp(`^(?:${ENGINE_SRC})$`, "i");

/** 190N і R190 — той самий двигун: зводимо до R190 */
export function engineCode(raw: string): string {
  const c = raw.replace(/[\s-]/g, "").toUpperCase();
  const n = /^R?(1[6-9]\d)N?$/.exec(c);
  return n && (c.startsWith("R") || c.endsWith("N")) ? `R${n[1]}` : c;
}

// Кириличні літери, схожі на латинські, у кодах з цифрами: «250-4Т», «172FММ»
const LOOKALIKE: Record<string, string> = { А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", а: "a", с: "c", е: "e", о: "o", р: "p", х: "x", і: "i" };
const fixCodes = (line: string) =>
  line.replace(/[\p{L}\p{N}-]*\d[\p{L}\p{N}-]*/gu, (w) => (/[a-z]/i.test(w) || /^\d/.test(w) ? w.replace(/[АВСЕНКМОРТХасеорхі]/g, (ch) => LOOKALIKE[ch] ?? ch) : w));

const MOTOBLOCK_BRANDS = new Set(["зубр", "кентавр", "forte", "weima", "булат", "мотор січ"]);
const TRACTOR_BRANDS = new Set(["xingtai", "jinma", "dongfeng", "foton", "lovol", "shifeng", "дтз", "дмтз"]);

/** Вид техніки для нової моделі: за маркою і словами в тексті товару */
export function guessKind(brand: string, text: string): string {
  const b = brand.toLowerCase();
  if (MOTOBLOCK_BRANDS.has(b)) return "мотоблок";
  if (TRACTOR_BRANDS.has(b)) return "мінітрактор";
  const t = text.toLowerCase();
  if (/квадроцикл|\batv\b/.test(t)) return "квадроцикл";
  if (/мотоблок|культиватор/.test(t)) return "мотоблок";
  if (/мінітрактор|минитрактор|трактор/.test(t)) return "мінітрактор";
  if (/скутер/.test(t)) return "скутер";
  if (/мопед/.test(t)) return "мопед";
  if (/пітбайк|питбайк|pit\s?bike/.test(t)) return "пітбайк";
  return "мотоцикл";
}

/** HTML опису → рядки (кожен <li>/<p>/<br> — окремий рядок) */
export function toLines(text: string): string[] {
  return text
    .replace(/<\s*\/?\s*(br|p|li|ul|ol|div|h\d|tr|td)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&[a-z]+;/g, " ")
    .split(/\n/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

type Brand = { label: string; re: RegExp };

function brandMatchers(extra: string[]): Brand[] {
  const list: [string, string[]][] = KNOWN.map(([l, v]) => [l, v]);
  const have = new Set(list.map(([l]) => l.toLowerCase()));
  for (const b of extra) {
    const t = b.trim();
    if (t && t !== PLATFORM_BRAND && !have.has(t.toLowerCase())) {
      list.push([t, [t.toLowerCase()]]);
      have.add(t.toLowerCase());
    }
  }
  const out: Brand[] = [];
  for (const [label, vars] of list) {
    const alt = [...vars, label.toLowerCase()].sort((a, b) => b.length - a.length).map(esc).join("|");
    out.push({ label, re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, "giu") });
  }
  return out;
}

/** «KP150/200/250» → KP150, KP200, KP250; «CityR 150/200» → CityR 150, CityR 200; «250 Lite/Lite KT» → 250 Lite, Lite KT */
export function expandSlash(item: string): string[] {
  const parts = item.split("/").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return parts;
  const first = parts[0];
  const prefix = first.replace(/\d+[A-Za-z]{0,2}$/, "");
  return [first, ...parts.slice(1).map((p) => (/^\d+[A-Za-z]{0,2}$/.test(p) && prefix !== first ? prefix + p : p))];
}

/** Один пункт списку → модель (або null) і заводський код з дужок */
function cleanItem(raw: string): { model: string; alias: string | null; stop: boolean } | null {
  let s = raw.trim();
  let stop = false;
  // « — дизельний мотоблок», « - для …» — далі вже не моделі
  const dash = /\s[—–-]\s/.exec(s);
  if (dash) {
    s = s.slice(0, dash.index);
    stop = true;
  }
  let alias: string | null = null;
  let year: string | null = null;
  let inner: string | null = null; // модель у дужках: «KOVI 300-4Т (NB300 LITE)»
  s = s.replace(/\(([^)]*)\)?/g, (_m, t0: string) => {
    const t = t0.trim();
    if (!t || CYR.test(t)) return " ";
    const y = /^(?:new\s*)?(20\d{2})$/i.exec(t);
    if (y) {
      year = y[1];
      return " ";
    }
    if (/^[A-Z0-9][A-Z0-9-]{3,}$/i.test(t) && /\d/.test(t) && /[A-Z]/i.test(t) && !alias) alias = t;
    if (!inner && /[A-Z]/i.test(t) && /\d/.test(t)) inner = t;
    return " ";
  });
  // до першого слова кирилицею
  const words = s.split(/\s+/).filter(Boolean);
  const keep: string[] = [];
  for (const w of words) {
    if (CYR.test(w)) {
      stop = true;
      break;
    }
    keep.push(w);
  }
  let model = keep
    .join(" ")
    .replace(/^[,.;:]+|[,.;:]+$/g, "")
    .replace(/^\d{2,3}-[24]T\b\s*/i, "") // «300-4T JNC 300» — 300-4T це тип двигуна, не модель
    .replace(/\s+new$/i, "")
    .replace(TAIL_JUNK, "")
    .replace(/(\d{2,3})\s*cc\b/gi, "$1") // «SharX 250cc» → «SharX 250»
    .trim();
  if (!model && inner) {
    model = inner;
    if (alias === inner) alias = null;
  }
  if (model && year) model = `${model} (${year})`;
  if (!model) return stop ? { model: "", alias, stop } : null;
  return { model, alias, stop };
}

/** Бренд товару чи постачальника в кінці назви — не частина моделі: «Lifan KPR250 Crane Moto», «Region 250 Zhenghe» */
const TAIL_JUNK =
  /(?:\s+(?:crane|moto|zhenghe|viper|temo|yongli|ttg|choho|sfr|gold|kmc|did|jt|ngk|std|oem|excellent|original|mototraktor|tata|china))+$/i;

const NOT_MODELS = new Set(["gold", "std", "pro", "lite", "ttg", "sfr", "choho", "set", "kit", "oem", "new"]);

/** Схоже на модель, а не на розмір, артикул чи слово */
function looksLikeModel(m: string, direct: boolean): boolean {
  if (m.length > 30 || m.split(" ").length > 4) return false;
  if (/^[Øø⌀]/.test(m) || /^d\s*=/i.test(m)) return false; // Ø132, d=27
  if (/^\d+\s*[x×*]\s*\d+/i.test(m) || /\d+[x×*]\d+/i.test(m)) return false; // 428x15, 520*14
  if (/^\d{3}[A-Z]{0,2}-\d+L?$/i.test(m)) return false; // 428H-122L
  if (NOT_MODELS.has(m.toLowerCase())) return false;
  if (/\d/.test(m)) return true;
  // без цифр: «Musstang Fit», «… , Xtreet», «Geon X-Road Light»
  const letters = m.replace(/[^A-Za-z]/g, "").length;
  return /^[A-Z]/.test(m) && letters >= (direct ? 3 : 5);
}

type Prepared = { brands: Brand[]; byBM: Map<string, KnownVehicle>; byAlias: Map<string, KnownVehicle>; platforms: Map<string, KnownVehicle> };
const cache = new WeakMap<KnownVehicle[], Prepared>();

/** Індекси відомих моделей (рахуємо один раз на список — сторінка перевіряє тисячі товарів) */
function prepare(known: KnownVehicle[]): Prepared {
  const hit = cache.get(known);
  if (hit) return hit;
  const brands = brandMatchers([...new Set(known.map((v) => v.brand))]);

  // індекси відомих моделей
  const byBM = new Map<string, KnownVehicle>();
  const byAlias = new Map<string, KnownVehicle>();
  const platforms = new Map<string, KnownVehicle>();
  for (const v of known) {
    if (v.kind === "платформа") {
      for (const k of [v.model, v.engine ?? "", ...(v.aliases ?? "").split(",")])
        if (k.trim()) {
          platforms.set(norm(k), v);
          platforms.set(norm(engineCode(k)), v);
        }
      continue;
    }
    const nb = norm(v.brand);
    byBM.set(`${nb}|${norm(v.model)}`, v);
    for (const a of (v.aliases ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
      byBM.set(`${nb}|${norm(a)}`, v);
      if (/\d/.test(a) && a.replace(/\s/g, "").length >= 5) byAlias.set(norm(a), v);
    }
  }
  const r = { brands, byBM, byAlias, platforms };
  cache.set(known, r);
  return r;
}

/**
 * Знайти моделі в текстах товару.
 * texts — назва UA, назва RU, опис(и), назви карток-комплектів.
 */
export function detectModels(texts: (string | null | undefined)[], known: KnownVehicle[]): Found[] {
  const { brands, byBM, byAlias, platforms } = prepare(known);
  const allText = texts.filter(Boolean).join("\n");

  const out = new Map<string, Found>();
  const add = (f: Omit<Found, "key">) => {
    const key = f.vehicleId ? `v${f.vehicleId}` : `n:${norm(f.brand)}|${norm(f.model)}`;
    const cur = out.get(key);
    if (!cur) out.set(key, { ...f, key });
    else if (!cur.alias && f.alias) cur.alias = f.alias;
  };

  const addModel = (brand: string, model: string, alias: string | null) => {
    if (ENGINE_FULL.test(model.replace(/\s/g, ""))) return; // це двигун — його візьме пошук двигунів
    // «інші назви» моделі впізнаємо й без марки: «Tekken 250, MT Challenge 250» → Musstang Challenge 250
    const hit = (alias && byAlias.get(norm(alias))) || byBM.get(`${norm(brand)}|${norm(model)}`) || byAlias.get(norm(model)) || null;
    if (hit) add({ vehicleId: hit.id, brand: hit.brand, model: hit.model, alias, kind: hit.kind, engine: false });
    else add({ vehicleId: null, brand, model, alias, kind: guessKind(brand, allText), engine: false });
  };

  for (const text of texts) {
    if (!text) continue;
    let ctx: string | null = null; // марка з попереднього рядка (список <li> під «Lifan KP150»)
    for (const line0 of toLines(text)) {
      const line = fixCodes(line0);
      // двигуни
      for (const m of line.matchAll(ENGINE_ANY)) {
        const rawCode = m[1].replace(/[\s-]/g, "").toUpperCase();
        const code = engineCode(rawCode);
        let alias = m[2] ? m[2].replace(/[\s-]/g, "").toUpperCase() : rawCode !== code ? rawCode : null;
        if (alias && engineCode(alias) === code && alias === code) alias = null;
        const hit = platforms.get(norm(code)) || platforms.get(norm(rawCode)) || (alias ? platforms.get(norm(alias)) ?? platforms.get(norm(engineCode(alias))) : undefined);
        if (hit) add({ vehicleId: hit.id, brand: hit.brand, model: hit.model, alias, kind: hit.kind, engine: true });
        else add({ vehicleId: null, brand: PLATFORM_BRAND, model: code, alias, kind: "платформа", engine: true });
      }

      // марки в рядку
      const hits: { label: string; start: number; end: number }[] = [];
      for (const b of brands) {
        b.re.lastIndex = 0;
        for (const m of line.matchAll(b.re)) hits.push({ label: b.label, start: m.index!, end: m.index! + m[0].length });
      }
      hits.sort((a, b) => a.start - b.start || b.end - a.end);
      const marks = hits.filter((h, i) => i === 0 || h.start >= hits[i - 1].end);

      const chunks: { brand: string; text: string; direct: boolean }[] = [];
      if (!marks.length) {
        // рядок без марки: продовження списку, якщо він короткий і без слів кирилицею
        const prose = line.split(/\s+/).some((w) => CYR.test(w) && w.replace(/[^а-яіїєґё]/gi, "").length >= 3);
        if (ctx && !prose) chunks.push({ brand: ctx, text: line, direct: false });
        else ctx = null;
      } else {
        marks.forEach((m, i) => chunks.push({ brand: m.label, text: line.slice(m.end, marks[i + 1]?.start ?? line.length), direct: true }));
        ctx = marks[marks.length - 1].label;
      }

      for (const ch of chunks) {
        const items = ch.text.split(/,|;|\s(?:і|и|та|and)\s/);
        for (let i = 0; i < items.length; i++) {
          const c = cleanItem(items[i]);
          if (!c) continue;
          if (c.model) {
            const direct = ch.direct && i === 0;
            for (const m of expandSlash(c.model)) if (looksLikeModel(m, direct)) addModel(ch.brand, m, c.alias);
          }
          if (c.stop) break;
        }
      }
    }
  }
  return [...out.values()];
}
