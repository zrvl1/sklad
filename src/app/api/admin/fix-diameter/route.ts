import { db } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { logAction } from "@/lib/util";
import { isSalesDriveConfigured, productToSd, sdUpdateProducts } from "@/lib/salesdrive";
import { pushTextsToHoroshop } from "@/lib/hsTexts";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Google Merchant відхиляє товари із символом Ø. Замінюємо його в назвах і описах:
 * після «отвір / стрижень / діаметр…» знак просто прибираємо, інакше пишемо «діам.» (UA) / «диам.» (RU).
 * Назва не довша за 110 символів — якщо не влазить, пишемо «D110». ?dry=1 — лише показати.
 */
const AFTER_WORD = /(отвір|отвор\w*|отверст\w*|стрижень|стрижн\w*|стерж\w*|діаметр\w*|диаметр\w*|посадк\w*)\s*Ø\s*/gi;

function fix(s: string | null, lang: "ua" | "ru", max?: number) {
  if (!s || !s.includes("Ø")) return s;
  let out = s.replace(AFTER_WORD, "$1 ").replace(/Ø\s*(?=\d)/g, lang === "ua" ? "діам. " : "диам. ").replace(/Ø/g, "");
  if (max && out.length > max) out = s.replace(AFTER_WORD, "$1 ").replace(/Ø\s*(?=\d)/g, "D").replace(/Ø/g, "");
  return out.replace(/ {2,}/g, " ");
}

export async function GET(req: Request) {
  const u = await getUser();
  if (!u || u.role !== "admin") return new Response("forbidden", { status: 403 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const ps = await db.product.findMany({
    where: {
      deletedAt: null,
      OR: [{ name: { contains: "Ø" } }, { nameTranslate: { contains: "Ø" } }, { description: { contains: "Ø" } }, { descriptionTranslate: { contains: "Ø" } }],
    },
  });
  const plan = ps.map((p) => ({
    p,
    name: fix(p.name, "ru", 110),
    nameTranslate: fix(p.nameTranslate, "ua", 110),
    description: fix(p.description, "ru"),
    descriptionTranslate: fix(p.descriptionTranslate, "ua"),
  }));
  const sample = plan.slice(0, 12).map((x) => `${x.p.sku}: ${x.nameTranslate ?? ""}`);
  const nameChanged = plan.filter((x) => x.name !== x.p.name || x.nameTranslate !== x.p.nameTranslate);
  if (dry) return Response.json({ dry: true, products: plan.length, namesChanged: nameChanged.length, sample });

  const now = new Date();
  for (const x of plan) {
    await db.product.update({
      where: { id: x.p.id },
      data: {
        name: x.name ?? x.p.name,
        nameTranslate: x.nameTranslate,
        description: x.description,
        descriptionTranslate: x.descriptionTranslate,
        ...(nameChanged.includes(x) && x.p.syncedAt ? { nameChangedAt: now } : {}),
      },
    });
  }
  const fresh = await db.product.findMany({ where: { id: { in: plan.map((x) => x.p.id) } } });
  let sd = "";
  if (isSalesDriveConfigured()) {
    const synced = fresh.filter((p) => p.sdId);
    for (let i = 0; i < synced.length; i += 100) await sdUpdateProducts(synced.slice(i, i + 100).map((p) => productToSd(p, null, { withName: true, withDetails: true })));
    sd = `SalesDrive: ${synced.length}`;
  }
  const hs = await pushTextsToHoroshop(
    fresh.map((p) => p.id),
    { name: true, description: true },
  );
  await logAction(u.id, "fix-diameter", "products", null, { count: plan.length });
  return Response.json({ ok: true, products: plan.length, namesChanged: nameChanged.length, sd, hs, sample });
}
