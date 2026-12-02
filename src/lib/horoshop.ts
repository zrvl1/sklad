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
