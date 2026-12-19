import { getUser } from "@/lib/auth";
import { hsAllGtins, hsClearGtin, hsGetProduct, isHoroshopConfigured } from "@/lib/horoshop";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Очистити GTIN у Хорошопі (там стояли внутрішні штрихкоди 200… і 10-значні — Google їх відхиляє).
 * ?article=<ID SalesDrive> — один товар (до/після); ?all=1&dry=1 — лише порахувати; ?all=1 — очистити всі.
 * Штрихкоди в «Складі» й SalesDrive не змінюються. Лише адміністратор.
 */
export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  if (!isHoroshopConfigured()) return Response.json({ error: "Хорошоп API не налаштовано" }, { status: 400 });
  const sp = new URL(req.url).searchParams;
  try {
    const article = sp.get("article");
    if (article) {
      const before = (await hsGetProduct(article))?.gtin ?? null;
      const r = await hsClearGtin([article]);
      const after = (await hsGetProduct(article))?.gtin ?? null;
      return Response.json({ article, before, after, ...r });
    }
    if (sp.get("all") === "1") {
      const list = await hsAllGtins();
      const kinds = { internal200: list.filter((x) => /^2\d{12}$/.test(x.gtin)).length, len10: list.filter((x) => x.gtin.length === 10).length, other: list.filter((x) => !/^2\d{12}$/.test(x.gtin) && x.gtin.length !== 10).length };
      if (sp.get("dry") === "1") return Response.json({ withGtin: list.length, kinds, otherSample: list.filter((x) => !/^2\d{12}$/.test(x.gtin) && x.gtin.length !== 10).slice(0, 10) });
      const r = await hsClearGtin(list.map((x) => x.article));
      return Response.json({ withGtin: list.length, kinds, ok: r.ok, errors: r.errors.slice(0, 20) });
    }
    return Response.json({ error: "вкажіть ?article= або ?all=1" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
