/**
 * Швидкий підбір: один рядок пошуку → моделі техніки (за назвою, кодом, двигуном), розміри, артикули.
 * «region 200 зірка 15», «172FMM клапани», «зірка 428 15», «M10 датчик», «CM0729».
 */
import { PART_TEMPLATES, toNum, type ParamField } from "@/lib/partParams";
import type { ProductParam } from "@/lib/salesdrive";

const STOP = new Set(["до", "на", "для", "і", "й", "та", "з", "із", "від", "под", "для", "и", "с", "от", "на", "к", "в", "у", "the", "for"]);

// Кирилицею пишуть назви марок і моделей — переводимо в латиницю, як вони записані в базі
const WORDS: Record<string, string> = {
  ліфан: "lifan", лифан: "lifan", кові: "kovi", кови: "kovi", ковi: "kovi", мустанг: "musstang", мусстанг: "musstang",
  текен: "tekken", теккен: "tekken", текен250: "tekken250", регіон: "region", регион: "region", сітіер: "cityr", ситиер: "cityr",
  сітір: "cityr", сіті: "city", сити: "city", лайт: "lite", адванс: "advance", геон: "geon", лончин: "loncin", лонцин: "loncin",
  спарк: "spark", форте: "forte", баджадж: "bajaj", баджай: "bajaj", боксер: "boxer", дакар: "dakar", скремблер: "scrambler",
  скрамблер: "scrambler", дискавері: "discovery", дискавери: "discovery", піт: "pit", пит: "pit", пітбайк: "pitbike",
  питбайк: "pitbike", про: "pro", фрірайд: "freeride", фрирайд: "freeride", зонгшен: "zongshen", зонсен: "zongshen",
  альфа: "alpha", дельта: "delta", актив: "active", вайпер: "viper", хонда: "honda", ямаха: "yamaha", сузукі: "suzuki",
  сузуки: "suzuki", ява: "jawa", джава: "jawa", мінськ: "minsk", минск: "minsk", джей: "j", ейч: "h", макс: "max",
  старт: "start", пульсар: "pulsar", домінар: "dominar", доминар: "dominar", вояж: "voyage", кайо: "kayo", сфмото: "cfmoto",
};
const TR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ye", ж: "zh", з: "z", и: "y", і: "i", ї: "yi", й: "y", к: "k", л: "l",
  м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ь: "",
  ю: "yu", я: "ya", ы: "y", э: "e", ё: "e", ъ: "",
};
const translit = (s: string, g = false) => [...s].map((c) => (g && c === "г" ? "g" : TR[c] ?? c)).join("");
const hasCyr = (s: string) => /[а-яіїєґё]/i.test(s);
export const compact = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export type Tok = { raw: string; kind: "num" | "alpha" | "mixed"; num?: number; variants: string[] };

export function tokenize(q: string): Tok[] {
  const s = q
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/(\d)\s*[x×х*]\s*(\d)/g, "$1 $2") // 428x15 → 428 15
    .replace(/(\d)[,](\d)/g, "$1.$2");
  const out: Tok[] = [];
  for (let raw of s.split(/[\s,;/()+]+/)) {
    raw = raw.replace(/^[-–.]+|[-–.]+$/g, "");
    if (!raw || STOP.has(raw)) continue;
    // число з одиницею: 45мм, 15t, 106см, 15зуб
    const unit = raw.match(/^(\d+(?:\.\d+)?)(мм|mm|см|cm|t|т|z|зуб\w*)$/);
    if (/^\d+(?:\.\d+)?$/.test(raw) || unit) {
      const n = Number(unit ? unit[1] : raw);
      out.push({ raw: unit ? unit[1] : raw, kind: "num", num: n, variants: [unit ? unit[1] : raw] });
      continue;
    }
    const variants = new Set([raw]);
    if (hasCyr(raw)) {
      if (WORDS[raw]) variants.add(WORDS[raw]);
      variants.add(translit(raw));
      variants.add(translit(raw, true));
    }
    out.push({ raw, kind: /\d/.test(raw) ? "mixed" : "alpha", variants: [...variants] });
  }
  return out;
}

export type VehLite = { id: number; brand: string; model: string; aliases: string | null; engine: string | null; kind: string; platformId: number | null };

function vehHay(v: VehLite) {
  const text = `${v.brand} ${v.model} ${v.aliases ?? ""} ${v.engine ?? ""}`.toLowerCase();
  const all = hasCyr(text) ? `${text} ${translit(text)} ${translit(text, true)}` : text;
  const words = all.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return { words, compact: compact(all), digits: new Set(all.match(/\d+(?:\.\d+)?/g) ?? []) };
}

function tokHitsVeh(t: Tok, h: ReturnType<typeof vehHay>) {
  if (t.kind === "num") return h.digits.has(t.raw);
  return t.variants.some((x) => {
    const c = compact(x);
    if (!c) return false;
    if (c.length === 1) return h.words.includes(c);
    return h.words.some((w) => w.startsWith(c)) || (c.length >= 3 && h.compact.includes(c));
  });
}

/** Моделі, які найкраще збігаються з запитом, і номери слів запиту, що пішли на модель */
export function matchVehicles(toks: Tok[], vehicles: VehLite[]) {
  let best: VehLite[] = [];
  let bestScore = 0;
  let bestUsed = new Set<number>();
  for (const v of vehicles) {
    const h = vehHay(v);
    const used = new Set<number>();
    let alpha = 0;
    toks.forEach((t, i) => {
      if (t.kind === "num") {
        // число — частина назви моделі, лише якщо стоїть одразу після слова моделі («region 200», «tekken 300»)
        if (!used.has(i - 1)) return;
      }
      if (tokHitsVeh(t, h)) {
        used.add(i);
        if (t.kind !== "num") alpha++;
      }
    });
    if (!alpha) continue;
    const score = used.size;
    if (score > bestScore) {
      bestScore = score;
      best = [v];
      bestUsed = used;
    } else if (score === bestScore) {
      best.push(v);
      for (const i of used) bestUsed.add(i);
    }
  }
  // модель, назву якої (марка + модель) запит покриває повністю: «tekken 300» — саме Tekken 300, а не Discovery 300
  const full = best.filter((v) => {
    const ws = `${v.brand} ${v.model}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const qs = toks.filter((_, i) => bestUsed.has(i)).flatMap((t) => t.variants.map(compact));
    return ws.every((w) => qs.some((q) => q === w || (q.length >= 3 && w.startsWith(q))));
  });
  return { vehicles: best, used: bestUsed, exact: full.length === 1 ? full[0] : null };
}

/** Основа слова для пошуку в назвах: «колодки» → «колод», «зірка» → «зірк» */
export const stem = (w: string) => (w.length > 5 ? w.slice(0, w.length - 2) : w.length > 4 ? w.slice(0, w.length - 1) : w);

export type ProdLite = {
  name: string;
  nameTranslate: string | null;
  sku: string | null;
  barcode: string | null;
  categoryName: string | null;
  manufacturer: string | null;
  codes: string[];
  type: string;
  params: ProductParam[];
};

const low = (s: string) => s.trim().toLowerCase();

/** Чи підходять слова й коди запиту до товару (усі мають знайтися) */
export function textMatch(toks: Tok[], p: ProdLite) {
  if (!toks.length) return true;
  const hay = `${p.nameTranslate ?? ""} ${p.name} ${p.type} ${p.categoryName ?? ""} ${p.manufacturer ?? ""} ${p.sku ?? ""} ${p.params.map((x) => x.value).join(" ")}`.toLowerCase();
  const hayC = compact(hay) + " " + [p.barcode ?? "", ...p.codes].map(compact).join(" ");
  return toks.every((t) => {
    if (t.kind === "mixed") return hayC.includes(compact(t.raw));
    return t.variants.some((x) => hay.includes(stem(x)));
  });
}

/** Числа запиту проти розмірів товару: exact — у допуску поля, near — трохи ширше; null — не підходить */
export function numMatch(nums: number[], p: ProdLite): "exact" | "near" | null {
  if (!nums.length) return "exact";
  const fields: ParamField[] = PART_TEMPLATES[p.type] ?? [];
  const nameDigits = new Set(`${p.nameTranslate ?? ""} ${p.name}`.match(/\d+(?:[.,]\d+)?/g)?.map((x) => Number(x.replace(",", "."))) ?? []);
  const vals = p.params
    .map((x) => {
      const n = toNum(x.value);
      if (n === null) return null;
      const f = fields.find((f) => low(f.name) === low(x.name));
      return { n, tol: f?.tol ?? 0, near: f ? Math.max(1, (f.tol ?? 0) * 3) : Math.max(1, n * 0.05) };
    })
    .filter((x): x is { n: number; tol: number; near: number } => Boolean(x));
  let near = false;
  // одне значення товару може «закрити» лише одне число запиту (428 15 ≠ товар із самим 15)
  const usedIdx = new Set<number>();
  for (const q of nums) {
    if (nameDigits.has(q)) continue;
    let hit = -1;
    let hitNear = -1;
    vals.forEach((v, i) => {
      if (usedIdx.has(i)) return;
      const d = Math.abs(v.n - q);
      if (d <= v.tol + 1e-9 && hit < 0) hit = i;
      else if (d <= v.near + 1e-9 && hitNear < 0) hitNear = i;
    });
    if (hit >= 0) usedIdx.add(hit);
    else if (hitNear >= 0) {
      usedIdx.add(hitNear);
      near = true;
    } else return null;
  }
  return near ? "near" : "exact";
}

/** Схожий за розмірами (для «схожі деталі»): ключові поля, заповнені в обох, у ширшому допуску */
export function nearSize(type: string, a: ProductParam[], b: ProductParam[]): boolean {
  const t = PART_TEMPLATES[type];
  if (!t) return false;
  const val = (ps: ProductParam[], n: string) => ps.find((x) => low(x.name) === low(n))?.value.trim() ?? "";
  const used = t.filter((f) => f.key && val(a, f.name) && val(b, f.name));
  if (!used.length) return false;
  let diff = 0;
  for (const f of used) {
    const va = val(a, f.name),
      vb = val(b, f.name);
    if (f.kind === "num") {
      const x = toNum(va),
        y = toNum(vb);
      if (x === null || y === null) return false;
      const d = Math.abs(x - y);
      if (d <= (f.tol ?? 0) + 1e-9) continue;
      if (d <= Math.max(1, (f.tol ?? 0) * 3) + 1e-9) {
        diff++;
        continue;
      }
      return false;
    }
    if (low(va) !== low(vb)) return false;
  }
  return diff <= 1;
}
