"use server";

import crypto from "node:crypto";
import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { setSetting } from "@/lib/util";
import { dropCfg, saveDropCfg, DEFAULT_DROP_FOOTER_RU, DEFAULT_DROP_FOOTER_UA } from "@/lib/drop";

const back = (m: string) => redirect("/settings/drop?msg=" + encodeURIComponent(m));

export async function saveDrop(formData: FormData) {
  await requirePerm("settings");
  const c = await dropCfg();
  const n = (k: string, d: number) => {
    const v = Number(String(formData.get(k) ?? "").replace(",", "."));
    return Number.isFinite(v) ? v : d;
  };
  c.supplierId = Number(formData.get("supplierId")) || null;
  const sup = c.supplierId ? await (await import("@/lib/db")).db.supplier.findUnique({ where: { id: c.supplierId }, select: { feedPriceType: true } }) : null;
  // від РРЦ: від 0 до +3% (нижче РРЦ продавати не можна); від закупівлі — націнка
  c.adjPct = sup?.feedPriceType === "cost" ? Math.max(0, Math.min(300, n("adjPct", 30))) : Math.max(0, Math.min(3, n("adjPct", 0)));
  c.roundTo = Math.max(1, Math.round(n("roundTo", 10)));
  c.minPrice = Math.max(0, n("minPrice", 0));
  c.onlyAvailable = formData.get("onlyAvailable") === "on";
  c.shopName = String(formData.get("shopName") ?? "").trim().slice(0, 100);
  c.shopUrl = String(formData.get("shopUrl") ?? "").trim().slice(0, 200);
  const fu = String(formData.get("footerUa") ?? "").trim();
  const fr = String(formData.get("footerRu") ?? "").trim();
  c.footerUa = fu || DEFAULT_DROP_FOOTER_UA;
  c.footerRu = fr || DEFAULT_DROP_FOOTER_RU;
  if (formData.get("catsForm") === "1") c.cats = formData.getAll("cat").map(String).filter(Boolean);
  await saveDropCfg(c);
  back("Збережено");
}

export async function newDropKey() {
  const user = await requirePerm("settings");
  if (user.role !== "admin") back("Лише адміністратор");
  await setSetting("dropFeedKey", crypto.randomBytes(24).toString("base64url"));
  back("Створено посилання на фід");
}
