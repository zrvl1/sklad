// SKS (sks-service.org) API v2.0 — каталог товарів із закупівельними цінами в USD.
// Доступ: змінні Vercel SKS_CLIENT_ID і SKS_PASSWORD (секретне слово). У постачальника поле «Фід» = sks-api
import crypto from "node:crypto";
import type { FeedItem } from "./supplierFeed";

const URL_API = "https://sks-service.org/api/v2.0/";

function kyivNow() {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  return p.replace("T", " ").slice(0, 16); // YYYY-MM-DD HH:mm
}

export async function sksCall(typeRequest: string, extra: Record<string, string> = {}) {
  const clientID = process.env.SKS_CLIENT_ID ?? "";
  const password = process.env.SKS_PASSWORD ?? "";
  if (!clientID || !password) throw new Error("SKS: не задано SKS_CLIENT_ID / SKS_PASSWORD у Vercel");
  const dateTime = kyivNow();
  const signature = crypto.createHash("sha1").update(password + clientID + typeRequest + dateTime + password, "utf8").digest("base64");
  const r = await fetch(URL_API, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ clientID, typeRequest, ...extra, dateTime, signature }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await r.text();
  let j: Record<string, unknown> | null = null;
  try {
    j = JSON.parse(text);
  } catch {}
  if (!r.ok || !j) throw new Error(`SKS ${typeRequest}: HTTP ${r.status} ${text.slice(0, 200)}`);
  if (String(j.state).toUpperCase() !== "SUCCESS") throw new Error(`SKS ${typeRequest}: ${j.state} (помилка ${j.error ?? "?"}${j.error === 1 ? " — неверная сигнатура: перевірте clientID і секретне слово" : ""})`);
  return j;
}

type SksCat = { categoryID: string; categoryParentID: string; categoryName: string; categoryNameUA: string };
type SksProduct = {
  productID: string;
  categoryID: string;
  productName: string;
  productNameUA: string;
  vendorCode: string;
  article: string;
  brand: string;
  brandUA: string;
  imageURL: string;
  availability: number;
  priceUSD: number;
  weight: number;
  amountInPackage: number;
  newPosition?: number;
  sellOut?: number;
  vputi?: number;
  topsales?: number;
  markdown?: number;
  promotion?: number;
};

async function categories(): Promise<SksCat[]> {
  // у документації назва запиту з кириличною «С» — пробуємо обидва варіанти
  for (const t of ["reqCategories", "reqСategories"]) {
    try {
      const j = await sksCall(t);
      const list = (j.categories ?? j["сategories"] ?? []) as SksCat[];
      if (list.length) return list;
    } catch (e) {
      if (t !== "reqCategories") throw e;
    }
  }
  return [];
}

/** Увесь каталог SKS у форматі фіду постачальника (запит не частіше разу на годину) */
export async function fetchSksItems(): Promise<FeedItem[]> {
  const cats = await categories();
  const byId = new Map(cats.map((c) => [c.categoryID, c]));
  const pathOf = (id: string): string | null => {
    const parts: string[] = [];
    let cur = byId.get(id);
    for (let i = 0; cur && i < 8; i++) {
      parts.unshift((cur.categoryNameUA || cur.categoryName).trim());
      cur = cur.categoryParentID && cur.categoryParentID !== "1" ? byId.get(cur.categoryParentID) : undefined;
    }
    return parts.length ? parts.join(" › ") : null;
  };
  const j = await sksCall("reqAllProducts");
  const products = (j.products ?? []) as SksProduct[];
  // зразок сирих даних для діагностики (поля й формат цін)
  try {
    const { setSetting } = await import("./util");
    await setSetting("sksSample", JSON.stringify({ at: new Date().toISOString(), keys: Object.keys(j), sample: products.slice(0, 3) }));
  } catch {}
  const num = (v: unknown) => {
    const n = Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const priceOf = (p: SksProduct) => {
    const r = p as unknown as Record<string, unknown>;
    return num(r.priceUSD ?? r.priceUsd ?? r.price_usd ?? r.price);
  };
  return products.map((p) => {
    const params: { name: string; value: string }[] = [];
    if (p.weight > 0) params.push({ name: "Вага, кг", value: String(p.weight) });
    if (p.amountInPackage > 1) params.push({ name: "В упаковці, шт", value: String(p.amountInPackage) });
    if (p.vendorCode) params.push({ name: "Код SKS", value: p.vendorCode });
    const flags = [p.topsales ? "топ продажів" : "", p.newPosition ? "новинка" : "", p.sellOut ? "розпродаж" : "", p.markdown ? "уцінка" : "", p.promotion ? "акція" : "", p.vputi ? "в дорозі" : ""].filter(Boolean);
    if (flags.length) params.push({ name: "Позначки SKS", value: flags.join(", ") });
    return {
      code: String(p.article || p.productID),
      article: p.vendorCode || null,
      name: (p.productNameUA || p.productName || "").trim(),
      price: priceOf(p),
      currency: "USD",
      available: Number(p.availability) > 0,
      category: pathOf(p.categoryID),
      brand: (p.brandUA || p.brand || "").trim() || null,
      description: null,
      params,
      pictures: p.imageURL ? [p.imageURL.replace(/^http:/, "https:")] : [],
    };
  });
}
