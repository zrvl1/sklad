// Окремий дроп-сайт (Horoshop, потім Prom): товари постачальника (TATA) з фіду → YML для імпорту з нашими цінами й текстами
import { db } from "./db";
import { getSetting, setSetting } from "./util";
import { getRates } from "./currency";
import { priceFromRrp } from "./supplierFeed";

export type DropCfg = {
  supplierId: number | null;
  cats: string[]; // повні шляхи категорій фіду (включно з підкатегоріями)
  adjPct: number; // коригування до РРЦ (або націнка до закупівлі), %
  roundTo: number;
  minPrice: number;
  onlyAvailable: boolean;
  shopName: string;
  shopUrl: string;
  footerUa: string; // доставка, графік, гарантія — у кінці кожного опису
  footerRu: string;
};

export const DEFAULT_DROP_FOOTER_UA = [
  "<h3>Доставка</h3>",
  "<p>Відправляємо Новою поштою щодня в робочі дні: замовлення, оформлене <b>до 13:00</b>, їде того ж дня. Відправка зі складу в Чернівцях або Харкові. Оплата при отриманні (накладений платіж) — перед оплатою можна оглянути товар на відділенні.</p>",
  "<h3>Гарантія та повернення</h3>",
  "<p>Обмін або повернення протягом 14 днів, якщо товар не був у використанні і збережено упаковку. Заводський брак — замінимо товар або повернемо гроші, доставку в цьому разі оплачуємо ми. Повернення без браку — доставку оплачує покупець. Гарантійні умови на кожен товар — у характеристиках і на сторінці «Гарантія». Оглядайте посилку на відділенні Нової пошти: при пошкодженні в дорозі — складайте акт з працівником пошти.</p>",
].join("\n");
export const DEFAULT_DROP_FOOTER_RU = [
  "<h3>Доставка</h3>",
  "<p>Отправляем Новой почтой ежедневно в рабочие дни: заказ, оформленный <b>до 13:00</b>, уходит в тот же день. Отправка со склада в Черновцах или Харькове. Оплата при получении (наложенный платёж) — перед оплатой можно осмотреть товар на отделении.</p>",
  "<h3>Гарантия и возврат</h3>",
  "<p>Обмен или возврат в течение 14 дней, если товар не был в использовании и сохранена упаковка. Заводской брак — заменим товар или вернём деньги, доставку в этом случае оплачиваем мы. Возврат без брака — доставку оплачивает покупатель. Гарантийные условия на каждый товар — в характеристиках и на странице «Гарантия». Осматривайте посылку на отделении Новой почты: при повреждении в пути — составляйте акт с сотрудником почты.</p>",
].join("\n");

export async function dropCfg(): Promise<DropCfg> {
  let c: Partial<DropCfg> = {};
  try {
    c = JSON.parse((await getSetting("dropCfg")) ?? "{}");
  } catch {}
  return {
    supplierId: c.supplierId ?? null,
    cats: c.cats ?? [],
    adjPct: c.adjPct ?? 0,
    roundTo: c.roundTo ?? 10,
    minPrice: c.minPrice ?? 0,
    onlyAvailable: c.onlyAvailable ?? true,
    shopName: c.shopName ?? "",
    shopUrl: c.shopUrl ?? "",
    footerUa: c.footerUa ?? DEFAULT_DROP_FOOTER_UA,
    footerRu: c.footerRu ?? DEFAULT_DROP_FOOTER_RU,
  };
}
export async function saveDropCfg(c: DropCfg) {
  await setSetting("dropCfg", JSON.stringify(c));
}

/** Категорія товару входить у вибрані (сама або як підкатегорія) */
export function inCats(cat: string | null, cats: string[]) {
  if (!cat) return false;
  return cats.some((c) => cat === c || cat.startsWith(c + " › "));
}

/** Ціна на дроп-сайті: РРЦ × курс (або закупівля × курс) × (1 + коригування %), округлено вгору */
export function dropPrice(
  price: number,
  currency: string,
  rates: Record<string, number>,
  priceType: string,
  adjPct: number,
  roundTo: number
): number | null {
  // priceType: rrp — у фіді РРЦ (adjPct — надбавка до неї), cost — закупівля (adjPct — націнка)
  const base = priceFromRrp(price, currency, rates, 1);
  if (!base || !priceType) return null;
  const want = base * (1 + adjPct / 100);
  if (priceType !== "rrp") {
    const step = roundTo > 0 ? roundTo : 1;
    return Math.ceil(want / step) * step;
  }
  // від РРЦ: не нижче РРЦ і не дорожче ніж на 3% (умова постачальника) — округлення вгору зменшуємо, якщо воно виводить за межу
  const max = base * 1.03;
  for (const step of [roundTo > 0 ? roundTo : 1, 5, 1]) {
    const p = Math.ceil(want / step) * step;
    if (p <= max) return p;
  }
  return Math.ceil(base);
}

/** Дерево категорій постачальника з кількістю товарів (усього / в наявності) */
export async function supplierCats(supplierId: number) {
  const g = await db.supplierItem.groupBy({ by: ["category", "available"], where: { supplierId }, _count: { _all: true } });
  const m = new Map<string, { total: number; avail: number }>();
  for (const r of g) {
    const path = r.category ?? "(без категорії)";
    // рахуємо і в усіх батьківських вузлах
    const parts = path.split(" › ");
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join(" › ");
      const v = m.get(p) ?? { total: 0, avail: 0 };
      v.total += r._count._all;
      if (r.available) v.avail += r._count._all;
      m.set(p, v);
    }
  }
  return [...m.entries()].map(([path, v]) => ({ path, depth: path.split(" › ").length - 1, ...v })).sort((a, b) => a.path.localeCompare(b.path, "uk"));
}

/** Товари, що йдуть на дроп-сайт, з розрахованими цінами */
export async function dropItems(cfg: DropCfg) {
  if (!cfg.supplierId || !cfg.cats.length) return [];
  const [sup, rates] = await Promise.all([db.supplier.findUnique({ where: { id: cfg.supplierId } }), getRates()]);
  if (!sup) return [];
  const items = await db.supplierItem.findMany({ where: { supplierId: cfg.supplierId, ...(cfg.onlyAvailable ? { available: true } : {}) } });
  return items
    .filter((i) => inCats(i.category, cfg.cats))
    .map((i) => ({ ...i, sale: dropPrice(i.price, i.currency, rates, sup.feedPriceType, cfg.adjPct, cfg.roundTo) }))
    .filter((i) => i.sale && i.sale >= cfg.minPrice);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (s: string) => `<![CDATA[${s.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
/** Стабільний числовий id категорії з її шляху */
function catId(path: string) {
  let h = 0;
  for (const ch of path) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return String((h >>> 0) % 900_000_000 + 100_000_000);
}

/** YML (формат Яндекс.Маркет / Horoshop / Prom) для імпорту на дроп-сайт */
export async function dropYml() {
  const cfg = await dropCfg();
  const items = await dropItems(cfg);
  const paths = new Set<string>();
  for (const i of items) {
    const parts = (i.category ?? "Інше").split(" › ");
    for (let k = 1; k <= parts.length; k++) paths.add(parts.slice(0, k).join(" › "));
  }
  const cats = [...paths].sort().map((p) => {
    const parts = p.split(" › ");
    const parent = parts.length > 1 ? ` parentId="${catId(parts.slice(0, -1).join(" › "))}"` : "";
    return `<category id="${catId(p)}"${parent}>${esc(parts[parts.length - 1])}</category>`;
  });
  const offers = items.map((i) => {
    const params: { name: string; value: string }[] = (() => {
      try {
        return JSON.parse(i.params ?? "[]");
      } catch {
        return [];
      }
    })();
    const pics: string[] = (() => {
      try {
        return JSON.parse(i.pictures ?? "[]");
      } catch {
        return [];
      }
    })();
    const desc = `${i.description ?? ""}\n${cfg.footerUa}`;
    return [
      `<offer id="${esc(i.code)}" available="${i.available ? "true" : "false"}">`,
      `<name>${esc(i.name)}</name>`,
      `<name_ua>${esc(i.name)}</name_ua>`,
      `<price>${i.sale}</price>`,
      `<currencyId>UAH</currencyId>`,
      `<categoryId>${catId(i.category ?? "Інше")}</categoryId>`,
      ...pics.slice(0, 10).map((u) => `<picture>${esc(u)}</picture>`),
      i.brand ? `<vendor>${esc(i.brand)}</vendor>` : "",
      `<vendorCode>${esc(i.article || i.code)}</vendorCode>`,
      `<description>${cdata(desc)}</description>`,
      `<description_ua>${cdata(desc)}</description_ua>`,
      ...params.filter((p) => p.name && p.value).map((p) => `<param name="${esc(p.name)}">${esc(p.value)}</param>`),
      `</offer>`,
    ]
      .filter(Boolean)
      .join("");
  });
  const date = new Date().toISOString().slice(0, 16).replace("T", " ");
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<yml_catalog date="${date}"><shop>`,
    `<name>${esc(cfg.shopName || "Shop")}</name>`,
    cfg.shopUrl ? `<url>${esc(cfg.shopUrl)}</url>` : "",
    `<currencies><currency id="UAH" rate="1"/></currencies>`,
    `<categories>${cats.join("")}</categories>`,
    `<offers>${offers.join("\n")}</offers>`,
    `</shop></yml_catalog>`,
  ].join("\n");
}
