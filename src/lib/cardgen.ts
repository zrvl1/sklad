import { db } from "./db";
import { parseParams } from "./salesdrive";

/**
 * Генератор карток: нова назва (UA/RU), пошукові запити для Prom, SEO title/description.
 * Пише Claude (ANTHROPIC_API_KEY у Vercel) лише з того, що є в товарі: назва, характеристики, категорія, сумісність.
 * Нічого не вигадує — розміри й моделі беруться тільки з даних товару.
 */

export type CardData = {
  nameUa: string;
  nameRu: string;
  kwUa: string;
  kwRu: string;
  seoTitleUa: string;
  seoTitleRu: string;
  seoDescUa: string;
  seoDescRu: string;
  note?: string; // чого бракує (параметрів, моделі) — підказка власнику
};

export const cardgenConfigured = () => !!process.env.ANTHROPIC_API_KEY;

const strip = (h: string | null | undefined) =>
  (h ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const RULES = `Ти — SEO-редактор інтернет-магазину мотозапчастин і запчастин до мотоблоків Crane-Moto (Україна; сайт на Хорошопі, магазин на Prom; реклама Google Shopping/Performance Max).
Для кожного товару склади:
1. nameUa — назва українською за формулою: [Деталь, що це] [розмір/ключовий параметр] [бренд деталі, якщо є] на [вид техніки] [Марка Модель]. Приклади:
   «Зірка задня 520×42 CHOHO на мотоцикл Musstang Challenge GT250»
   «Колодки гальмівні передні SharX на квадроцикл ATV 250»
   «Ланцюг привідний 428H×116L GOLD SFR на мотоцикл»
   Правила: найважливіше в перших ~70 символах; разом не довше 110 символів; розмір записуй однаково: 520×42, 428×15, 428H×116L; модель техніки — повністю латиницею, як у вихідній назві; якщо деталь підходить до кількох моделей — у назві 1–2 головні; без внутрішніх кодів постачальника в дужках (типу (CM0213)) — якщо такий код є, винеси в note «код у назві: …»; без CAPS, «Акція», «!!!», без повторів; кирилиці-транслітерації моделей у назві НЕ пиши.
2. nameRu — та сама назва російською (модель і розміри без змін).
3. kwUa — 10–20 пошукових фраз українською через кому, як шукають люди на Prom: кирилицею моделі (теккен 250, ліфан сітіер 200, мустанг челендж 250, кові адванс 250, геон гнс 300), різні форми розміру (520 42, 520-42, 520x42), розмовні назви (звезда/зірочка, ведена/ведуча), «купити …». Без брендів конкурентів, без «бу», «ремонт».
4. kwRu — те саме російською (можна змішувати укр/рос написання моделей).
5. seoTitleUa / seoTitleRu — до 65 символів: коротка назва + « — Crane-Moto».
6. seoDescUa / seoDescRu — до 155 символів: що це, для якої техніки, «В наявності, відправка в день замовлення. Оплата при отриманні.»
7. note — коротко українською, чого бракує для кращої картки (напр. «немає кількості зубів у характеристиках», «не вказано до якої моделі»), або порожньо.
ВАЖЛИВО: не вигадуй розміри, кількість зубів, моделі, бренд — бери ТІЛЬКИ з вихідної назви, характеристик, опису й списку сумісності. Якщо чогось немає — не пиши цього в назві, а згадай у note. Вид техніки (мотоцикл, мопед, скутер, мотоблок, квадроцикл, пітбайк, генератор) визнач з категорії/назви; якщо незрозуміло — не пиши.
Відповідь — ЛИШЕ JSON-масив об'єктів {"id": число, "nameUa", "nameRu", "kwUa", "kwRu", "seoTitleUa", "seoTitleRu", "seoDescUa", "seoDescRu", "note"} у тому ж порядку, без пояснень.`;

export async function productContext(ids: number[]) {
  const ps = await db.product.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      nameTranslate: true,
      categoryName: true,
      manufacturer: true,
      sku: true,
      params: true,
      description: true,
      keywords: true,
      keywordsUa: true,
    },
  });
  const fit = await db.vehiclePart.findMany({
    where: { productId: { in: ids } },
    select: { productId: true, type: true, params: true, vehicle: { select: { kind: true, brand: true, model: true, engine: true } } },
  });
  return ps.map((p) => ({
    id: p.id,
    // у «Складі» name — основна (RU), nameTranslate — українська
    nameUa: p.nameTranslate ?? "",
    nameRu: p.name,
    category: p.categoryName ?? "",
    brand: p.manufacturer ?? "",
    params: parseParams(p.params)
      .filter((x) => x.value?.trim())
      .map((x) => `${x.name}: ${x.value}`)
      .slice(0, 25),
    description: strip(p.description).slice(0, 700),
    keywordsNow: [p.keywordsUa, p.keywords].filter(Boolean).join(" | ").slice(0, 300),
    fits: fit
      .filter((f) => f.productId === p.id)
      .map((f) => `${f.vehicle.kind} ${f.vehicle.brand} ${f.vehicle.model}${f.vehicle.engine ? " (" + f.vehicle.engine + ")" : ""}${f.params ? ": " + f.type + " " + f.params : ""}`),
  }));
}

/** Зберегти готові чернетки (згенеровані будь-де) */
export async function saveDrafts(arr: (Partial<CardData> & { id: number })[]) {
  let ok = 0;
  const s = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  for (const c of arr) {
    const id = Number(c.id);
    if (!id || !s(c.nameUa, 140)) continue;
    const data: CardData = {
      nameUa: s(c.nameUa, 140),
      nameRu: s(c.nameRu, 140),
      kwUa: s(c.kwUa, 1000),
      kwRu: s(c.kwRu, 1000),
      seoTitleUa: s(c.seoTitleUa, 80),
      seoTitleRu: s(c.seoTitleRu, 80),
      seoDescUa: s(c.seoDescUa, 180),
      seoDescRu: s(c.seoDescRu, 180),
      note: s(c.note, 300),
    };
    if (!(await db.product.findUnique({ where: { id }, select: { id: true } }))) continue;
    await db.cardDraft.upsert({
      where: { productId: id },
      create: { productId: id, data: JSON.stringify(data) },
      update: { data: JSON.stringify(data), status: "draft", error: null, appliedAt: null },
    });
    ok++;
  }
  return ok;
}

/** Згенерувати чернетки для товарів (до 10 за раз) і зберегти в CardDraft */
export async function generateCards(ids: number[]): Promise<{ ok: number; errors: string[] }> {
  if (!cardgenConfigured()) throw new Error("Не задано ANTHROPIC_API_KEY у Vercel");
  const ctx = await productContext(ids.slice(0, 10));
  if (!ctx.length) return { ok: 0, errors: [] };
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.CARDGEN_MODEL || "claude-sonnet-5-5",
      max_tokens: 8000,
      system: RULES,
      messages: [{ role: "user", content: "Товари (JSON):\n" + JSON.stringify(ctx) }],
    }),
    signal: AbortSignal.timeout(170_000),
  });
  const j = (await r.json().catch(() => null)) as { content?: { type: string; text?: string }[]; error?: { message?: string } } | null;
  if (!r.ok || !j) throw new Error(`Claude API: HTTP ${r.status} ${j?.error?.message ?? ""}`.trim());
  const text = (j.content ?? []).map((c) => c.text ?? "").join("");
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) throw new Error("Claude API: відповідь без JSON");
  const arr = JSON.parse(m[0]) as (CardData & { id: number })[];
  let ok = 0;
  const errors: string[] = [];
  for (const c of arr) {
    if (!ctx.some((p) => p.id === Number(c.id))) continue;
    const s = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    const data: CardData = {
      nameUa: s(c.nameUa, 140),
      nameRu: s(c.nameRu, 140),
      kwUa: s(c.kwUa, 1000),
      kwRu: s(c.kwRu, 1000),
      seoTitleUa: s(c.seoTitleUa, 80),
      seoTitleRu: s(c.seoTitleRu, 80),
      seoDescUa: s(c.seoDescUa, 180),
      seoDescRu: s(c.seoDescRu, 180),
      note: s(c.note, 300),
    };
    if (!data.nameUa) {
      errors.push(`#${c.id}: порожня назва`);
      continue;
    }
    await db.cardDraft.upsert({
      where: { productId: Number(c.id) },
      create: { productId: Number(c.id), data: JSON.stringify(data) },
      update: { data: JSON.stringify(data), status: "draft", error: null, appliedAt: null },
    });
    ok++;
  }
  return { ok, errors };
}

export function draftData(raw: string): CardData {
  try {
    return JSON.parse(raw) as CardData;
  } catch {
    return { nameUa: "", nameRu: "", kwUa: "", kwRu: "", seoTitleUa: "", seoTitleRu: "", seoDescUa: "", seoDescRu: "" };
  }
}
