import { db } from "./db";
import { parseParams } from "./salesdrive";
import { paramValue, productPartType } from "./partParams";
import { verifiedFits } from "./fitsText";

/**
 * Характеристики товарів → Хорошоп (фільтри й SEO-сторінки за моделями та розмірами).
 * Ключі — Name характеристик у шаблоні «КАТАЛОГ: Товар»; значення-списки Хорошоп сам додає в довідники.
 * Моделі, марки й двигуни — лише перевірені (✓) з бази сумісності основного товару.
 */
const PARAM_TO_HS: { param: string; key: string; unit?: string }[] = [
  { param: "Крок ланцюга", key: "krokLancuga" },
  { param: "Кількість зубів", key: "klkstZubv" },
  { param: "Кількість ланок", key: "klkstLanok" },
  { param: "Діаметр центрального отвору, мм", key: "dametrCentralnogoOtvoru", unit: "мм" },
  { param: "Кількість шліців", key: "klkstShlcv" },
];

const MULTI = " ; ";

export async function charsFor(ids: number[]) {
  const ps = await db.product.findMany({
    where: { id: { in: ids }, deletedAt: null, sdId: { not: null }, syncedAt: { not: null } },
    select: { id: true, sdId: true, baseProductId: true, params: true, partType: true, name: true, nameTranslate: true },
  });
  // розміри — з основного товару (картки-комплекти мають ті самі)
  const baseIds = [...new Set(ps.map((p) => p.baseProductId).filter((x): x is number => x !== null))];
  const bases = new Map(
    (await db.product.findMany({ where: { id: { in: baseIds } }, select: { id: true, params: true, partType: true, name: true, nameTranslate: true } })).map((b) => [b.id, b])
  );
  const fits = await verifiedFits(ps);
  // марка моделі — з бази (бренд записаний окремо від назви моделі)
  const links = await db.vehiclePart.findMany({
    where: { productId: { in: [...new Set(ps.map((p) => p.baseProductId ?? p.id))] }, verified: true },
    select: { productId: true, vehicle: { select: { kind: true, brand: true } } },
  });
  const brandsBy = new Map<number, Set<string>>();
  for (const l of links) {
    if (l.vehicle.kind === "платформа") continue;
    const s = brandsBy.get(l.productId!) ?? new Set<string>();
    s.add(l.vehicle.brand);
    brandsBy.set(l.productId!, s);
  }
  return ps.map((p) => {
    const src = (p.baseProductId && bases.get(p.baseProductId)) || p;
    const params = parseParams(src.params);
    const c: Record<string, string> = {};
    const type = productPartType(src);
    if (type) c.tipZapchastini = type;
    for (const m of PARAM_TO_HS) {
      const v = paramValue(params, m.param);
      if (v) c[m.key] = m.unit ? `${v} ${m.unit}` : v;
    }
    const f = fits.get(p.id);
    if (f && (f.models.length || f.engines.length)) {
      c.sumsnstZModellu = f.models.join(MULTI);
      c.brendTexnki = [...(brandsBy.get(p.baseProductId ?? p.id) ?? [])].sort().join(MULTI);
      c.dvigun = f.engines.join(MULTI);
    }
    // код двигуна з характеристики «Двигун» (клапани тощо: «165FMJ/172FMM») — у фільтр «Двигун», якщо з бази двигунів немає
    const eng = paramValue(params, "Двигун");
    if (eng && !c.dvigun) c.dvigun = eng.split(/\s*[\/,;]\s*/).filter(Boolean).join(MULTI);
    return { id: p.id, article: String(p.sdId), characteristics: c };
  });
}

const PENDING_KEY = "hsCharsPending";
const PENDING_DAYS = 7;
// Хорошоп так відповідає, коли товару з цим артикулом ще немає: SalesDrive передає нові товари на сайт із затримкою
const NOT_YET = /категор/i;

async function readPending(): Promise<Record<string, number>> {
  const { getSetting } = await import("./util");
  try {
    return JSON.parse((await getSetting(PENDING_KEY)) || "{}");
  } catch {
    return {};
  }
}

/** Відправити характеристики на Хорошоп. Повертає текст помилки або "" */
export async function pushCharsToHoroshop(ids: number[]): Promise<string> {
  try {
    const { isHoroshopConfigured, hsSetCharacteristics } = await import("./horoshop");
    if (!isHoroshopConfigured() || !ids.length) return "";
    const items = (await charsFor(ids)).filter((x) => Object.keys(x.characteristics).length);
    if (!items.length) return "";
    const r = await hsSetCharacteristics(items.map(({ article, characteristics }) => ({ article, characteristics })));
    const idBy = new Map(items.map((x) => [x.article, x.id]));
    const missing: number[] = [];
    const other: string[] = [];
    for (const e of r.errors) {
      const id = idBy.get(e.split(":")[0].trim());
      if (id && NOT_YET.test(e)) missing.push(id);
      else other.push(e);
    }
    // черга повторів: товари, яких ще немає на сайті, — додаємо; решту відправлених — прибираємо
    const pending = await readPending();
    const before = JSON.stringify(pending);
    const now = Date.now();
    for (const x of items) if (!missing.includes(x.id)) delete pending[x.id];
    for (const id of missing) pending[id] ??= now;
    for (const [id, t] of Object.entries(pending)) if (now - t > PENDING_DAYS * 864e5) delete pending[id];
    if (JSON.stringify(pending) !== before) {
      const { setSetting } = await import("./util");
      await setSetting(PENDING_KEY, JSON.stringify(pending));
    }
    const msgs = other.slice(0, 3);
    if (missing.length)
      msgs.push(`товару ще немає на сайті — характеристики відправляться автоматично, щойно SalesDrive передасть його на Хорошоп`);
    return msgs.join("; ");
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Повторна відправка характеристик товарам, яких ще не було на Хорошопі (крон) */
export async function retryPendingHsChars() {
  const ids = Object.keys(await readPending()).map(Number).filter(Boolean);
  if (!ids.length) return { pending: 0 };
  const err = await pushCharsToHoroshop(ids);
  const left = Object.keys(await readPending()).length;
  return { pending: ids.length, left, err: err || undefined };
}
