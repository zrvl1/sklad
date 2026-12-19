// Horoshop API (crane-moto.com): оновлення фото товарів напряму, бо SalesDrive фото на сайт не передає.
// Доступ: змінні середовища Vercel HOROSHOP_LOGIN, HOROSHOP_PASSWORD (користувач API в адмінці Хорошопа), HOROSHOP_DOMAIN (за замовч. crane-moto.com).
// Артикул товару в Хорошопі = ID товару в SalesDrive (sdId).

const domain = () => (process.env.HOROSHOP_DOMAIN || "crane-moto.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
export const isHoroshopConfigured = () => !!(process.env.HOROSHOP_LOGIN && process.env.HOROSHOP_PASSWORD);

let cached: { token: string; at: number } | null = null;

async function call(fn: string, body: Record<string, unknown>) {
  const r = await fetch(`https://${domain()}/api/${fn}/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await r.text();
  let j: { status?: string; response?: Record<string, unknown> } | null = null;
  try {
    j = JSON.parse(text);
  } catch {}
  if (!r.ok || !j) throw new Error(`Horoshop ${fn}: HTTP ${r.status} ${text.slice(0, 200)}`);
  // WARNING — частково з зауваженнями (напр., фото-дублікати), це не помилка
  if (j.status !== "OK" && j.status !== "WARNING") throw new Error(`Horoshop ${fn}: ${j.status} ${JSON.stringify(j.response ?? {}).slice(0, 300)}`);
  return j.response ?? {};
}

async function token() {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.token;
  const res = await call("auth", { login: process.env.HOROSHOP_LOGIN, password: process.env.HOROSHOP_PASSWORD });
  const t = String(res.token ?? "");
  if (!t) throw new Error("Horoshop: не отримано токен (перевірте логін/пароль користувача API)");
  cached = { token: t, at: Date.now() };
  return t;
}

/** Посилання на фото з розширенням (Хорошоп не бере фото без .jpg) */
const withExt = (u: string) => (/\.(jpe?g|png|webp)(\?|$)/i.test(u) ? u : `${u}.jpg`);

/** Замінити галерею товарів у Хорошопі (порядок як у додатку, перше — головне). Повертає помилки по артикулах. */
export async function hsSetImages(items: { article: string; urls: string[] }[]): Promise<{ ok: number; errors: string[] }> {
  const errors: string[] = [];
  let ok = 0;
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50);
    const res = await call("catalog/import", {
      token: await token(),
      products: chunk.map((it) => ({
        article: it.article,
        images: it.urls.length ? { links: it.urls.map(withExt), override: true } : { removeAll: true },
      })),
    });
    const log = (res.log ?? []) as { article?: string; status?: string; message?: string; info?: { code?: number; message?: string }[] }[];
    for (const l of log) {
      const info = l.info ?? [];
      // code 0 — оновлено; решта здебільшого інформаційні («галерею очищено», «дублікат»); помилка — лише якщо немає «оновлено»
      const updated = info.some((x) => x.code === 0);
      const bad = updated ? [] : info;
      if (bad.length || (l.status && !/ok|warning/i.test(String(l.status)) && !info.length)) errors.push(`${l.article}: ${bad.map((x) => x.message).join("; ") || l.message || l.status}`);
      else ok++;
    }
    if (!log.length) ok += chunk.length;
  }
  return { ok, errors };
}

/** Перевірка: які фото зараз у товару в Хорошопі */
export async function hsGetImages(article: string): Promise<unknown> {
  const res = await call("catalog/export", { token: await token(), expr: { article }, limit: 1 });
  const p = ((res.products ?? []) as Record<string, unknown>[])[0];
  return p ? { article: p.article, images: p.images, gallery_common: p.gallery_common } : null;
}

/** Товар з Хорошопу як є (для перевірки полів: назва, SEO, посилання) */
export async function hsGetProduct(article: string): Promise<Record<string, unknown> | null> {
  const res = await call("catalog/export", { token: await token(), expr: { article }, limit: 1 });
  const p = ((res.products ?? []) as Record<string, unknown>[])[0];
  if (!p) return null;
  const { images, gallery_common, description, short_description, ...rest } = p as Record<string, unknown>;
  void images;
  void gallery_common;
  const cut = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" ? x.slice(0, 200) : x])) : v);
  return { ...rest, description: cut(description), short_description: cut(short_description) };
}

export type HsTexts = {
  article: string;
  title?: Record<string, string>; // { ua, ru }
  description?: Record<string, string>;
  seo_title?: Record<string, string>;
  seo_description?: Record<string, string>;
  seo_keywords?: Record<string, string>;
  brand?: string; // назва бренду (системний атрибут Хорошопу, фільтр «Бренд»)
};

/** Оновити назву й SEO товарів у Хорошопі (артикул = ID SalesDrive) */
export async function hsSetTexts(items: HsTexts[]): Promise<{ ok: number; errors: string[] }> {
  const errors: string[] = [];
  let ok = 0;
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50);
    const res = await call("catalog/import", { token: await token(), products: chunk });
    const log = (res.log ?? []) as { article?: string; status?: string; message?: string; info?: { code?: number; message?: string }[] }[];
    for (const l of log) {
      const info = l.info ?? [];
      if (info.some((x) => x.code === 0) || (!info.length && /ok|warning/i.test(String(l.status ?? "ok")))) ok++;
      else errors.push(`${l.article}: ${info.map((x) => x.message).join("; ") || l.message || l.status}`);
    }
    if (!log.length) ok += chunk.length;
  }
  return { ok, errors };
}

/** Усі товари Хорошопу (артикул, назва, видимість, наявність) — сторінками по 500 */
export async function hsAllProducts(): Promise<{ article: string; title: string; display: boolean; presence: string }[]> {
  const out: { article: string; title: string; display: boolean; presence: string }[] = [];
  const txt = (v: unknown): string =>
    typeof v === "string" ? v : v && typeof v === "object" ? String((v as Record<string, unknown>).ua ?? (v as Record<string, unknown>).ru ?? Object.values(v)[0] ?? "") : v == null ? "" : String(v);
  for (let offset = 0; offset < 20000; offset += 500) {
    const res = await call("catalog/export", { token: await token(), limit: 500, offset });
    const list = (res.products ?? []) as Record<string, unknown>[];
    for (const p of list) {
      const d = p.display_in_showcase;
      out.push({
        article: String(p.article ?? "").trim(),
        title: txt(p.title).trim(),
        display: !(d === false || d === 0 || d === "0" || d === "false"),
        presence: txt(p.presence).trim(),
      });
    }
    if (list.length < 500) break;
  }
  return out;
}

/** Характеристики товарів (ключ — Name характеристики в шаблоні Хорошопу; кілька значень — через « ; ») */
export async function hsSetCharacteristics(items: { article: string; characteristics: Record<string, unknown> }[]): Promise<{ ok: number; errors: string[]; log: unknown[] }> {
  const errors: string[] = [];
  const all: unknown[] = [];
  let ok = 0;
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50);
    const res = await call("catalog/import", { token: await token(), products: chunk });
    const log = (res.log ?? []) as { article?: string; status?: string; message?: string; info?: { code?: number; message?: string }[] }[];
    all.push(...log);
    for (const l of log) {
      const info = l.info ?? [];
      if (info.some((x) => x.code === 0) || (!info.length && /ok|warning/i.test(String(l.status ?? "ok")))) ok++;
      else errors.push(`${l.article}: ${info.map((x) => x.message).join("; ") || l.message || l.status}`);
    }
    if (!log.length) ok += chunk.length;
  }
  return { ok, errors, log: all };
}

/** Товари з заповненим GTIN (артикул → GTIN) — сторінками по 500 */
export async function hsAllGtins(): Promise<{ article: string; gtin: string }[]> {
  const out: { article: string; gtin: string }[] = [];
  for (let offset = 0; offset < 20000; offset += 500) {
    const res = await call("catalog/export", { token: await token(), limit: 500, offset });
    const list = (res.products ?? []) as Record<string, unknown>[];
    for (const p of list) {
      const g = String(p.gtin ?? "").trim();
      if (g) out.push({ article: String(p.article ?? "").trim(), gtin: g });
    }
    if (list.length < 500) break;
  }
  return out;
}

/** Очистити поле GTIN (внутрішні штрихкоди Google не приймає як глобальний номер товару) */
export async function hsClearGtin(articles: string[]): Promise<{ ok: number; errors: string[]; log: unknown[] }> {
  const errors: string[] = [];
  const all: unknown[] = [];
  let ok = 0;
  for (let i = 0; i < articles.length; i += 50) {
    const chunk = articles.slice(i, i + 50).map((article) => ({ article, gtin: "" }));
    const res = await call("catalog/import", { token: await token(), products: chunk });
    const log = (res.log ?? []) as { article?: string; status?: string; message?: string; info?: { code?: number; message?: string }[] }[];
    all.push(...log);
    for (const l of log) {
      const info = l.info ?? [];
      if (info.some((x) => x.code === 0) || (!info.length && /ok|warning/i.test(String(l.status ?? "ok")))) ok++;
      else errors.push(`${l.article}: ${info.map((x) => x.message).join("; ") || l.message || l.status}`);
    }
    if (!log.length) ok += chunk.length;
  }
  return { ok, errors, log: all };
}
