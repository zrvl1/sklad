"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { logAction } from "@/lib/util";
import { VEHICLE_KINDS } from "@/lib/fitment";
import { guessPartType } from "@/lib/fitSystems";
import { norm, PLATFORM_BRAND } from "@/lib/modelDetect";

/** Примітка в деталі, створеній автоматично з назви товару: таку можна видаляти без втрати даних */
const AUTO_NOTE = "з назви/опису товару";

const back = (formData: FormData) => {
  const b = String(formData.get("back") ?? "");
  return b.startsWith("/") ? b : "/fitment/detect";
};
const withMsg = (url: string, key: "msg" | "err", text: string) => `${url}${url.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`;

/** Зберегти вибрані зв'язки «товар → модель»; нові моделі створюються з полів, які можна було виправити */
export async function saveDetected(formData: FormData) {
  const user = await requirePerm("products.edit");
  const links = formData
    .getAll("link")
    .map(String)
    .map((s) => {
      const [pid, ref] = s.split("|");
      return { productId: Number(pid), ref };
    })
    .filter((l) => l.productId && l.ref);
  if (!links.length) redirect(withMsg(back(formData), "err", "Нічого не вибрано"));

  const known = await db.vehicleModel.findMany({ select: { id: true, brand: true, model: true, kind: true, aliases: true } });
  const findKnown = (brand: string, model: string, kind: string) =>
    known.find((v) =>
      kind === "платформа" || brand === PLATFORM_BRAND
        ? v.kind === "платформа" && norm(v.model) === norm(model)
        : v.kind !== "платформа" && norm(v.brand) === norm(brand) && norm(v.model) === norm(model)
    );

  // нові моделі: n0, n1… → id
  const created = new Map<string, number | null>();
  let newCount = 0;
  const resolve = async (ref: string): Promise<number | null> => {
    if (ref.startsWith("v")) return Number(ref.slice(1)) || null;
    if (!ref.startsWith("n")) return null;
    if (created.has(ref)) return created.get(ref)!;
    const idx = ref.slice(1);
    if (formData.get(`use_${idx}`) !== "on") {
      created.set(ref, null);
      return null;
    }
    const brand = String(formData.get(`nb_${idx}`) ?? "").trim();
    let model = String(formData.get(`nm_${idx}`) ?? "").trim();
    const kindRaw = String(formData.get(`nk_${idx}`) ?? "");
    const kind = VEHICLE_KINDS.includes(kindRaw) ? kindRaw : "мотоцикл";
    const aliasList = String(formData.get(`na_${idx}`) ?? "")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);
    // «CityR 150 (LF150-2E)» у полі моделі: код з дужок → інші назви, модель — без нього
    model = model
      .replace(/\(([^)]+)\)/g, (m, inner: string) => {
        const t = inner.trim();
        if (/\d/.test(t) && /[A-Za-z]/.test(t) && !/^20\d{2}$/.test(t)) {
          aliasList.push(...t.split(/[,;]/).map((x) => x.trim()).filter(Boolean));
          return " ";
        }
        return m;
      })
      .replace(/\s+/g, " ")
      .trim();
    const alias = [...new Set(aliasList)].join(", ") || null;
    if (!brand || !model) {
      created.set(ref, null);
      return null;
    }
    let v = findKnown(brand, model, kind);
    if (v) {
      // модель уже є (виправили назву на існуючу) — лише допишемо заводський код
      const have = (v.aliases ?? "").split(",").map((a) => norm(a));
      const add = aliasList.filter((a) => !have.includes(norm(a)));
      if (add.length) {
        const aliases = [v.aliases, ...add].filter(Boolean).join(", ");
        await db.vehicleModel.update({ where: { id: v.id }, data: { aliases } });
        v.aliases = aliases;
      }
    } else {
      const nv = await db.vehicleModel.create({
        data: { brand: kind === "платформа" ? PLATFORM_BRAND : brand, model, kind, aliases: alias },
        select: { id: true, brand: true, model: true, kind: true, aliases: true },
      });
      known.push(nv);
      v = nv;
      newCount++;
    }
    created.set(ref, v.id);
    return v.id;
  };

  const products = await db.product.findMany({
    where: { id: { in: [...new Set(links.map((l) => l.productId))] } },
    select: { id: true, name: true, nameTranslate: true, baseProductId: true },
  });
  type P = { id: number; name: string; nameTranslate: string | null; baseProductId: number | null };
  const pmap = new Map<number, P>(products.map((p: P) => [p.id, p]));
  let linked = 0;
  const touched = new Set<number>();
  for (const l of links) {
    const p = pmap.get(l.productId);
    if (!p) continue;
    const productId = p.baseProductId ?? p.id; // сумісність ведемо на основному фізичному товарі
    const vehicleId = await resolve(l.ref);
    if (!vehicleId) continue;
    const exists = await db.vehiclePart.findFirst({ where: { vehicleId, productId }, select: { id: true } });
    if (exists) continue;
    await db.vehiclePart.create({
      data: { vehicleId, productId, type: guessPartType(p.nameTranslate || p.name), verified: false, note: AUTO_NOTE },
    });
    linked++;
    touched.add(vehicleId);
  }
  await logAction(user.id, "fitment-detect", "products", null, { linked, newModels: newCount });
  for (const id of touched) revalidatePath(`/fitment/${id}`);
  revalidatePath("/fitment");
  redirect(withMsg(back(formData), "msg", `Прив'язано: ${linked}${newCount ? ` · нових моделей: ${newCount}` : ""}`));
}

/** Прибрати товар з моделі: автоматичну деталь видаляємо, виміряну вручну (з параметрами чи фото) лише відв'язуємо від товару */
export async function unlinkPart(formData: FormData) {
  await requirePerm("products.edit");
  const id = Number(formData.get("partId"));
  const p = await db.vehiclePart.findUnique({ where: { id }, include: { _count: { select: { photos: true } } } });
  if (p) {
    if (p.note === AUTO_NOTE && !p.params && !p.oem && !p._count.photos) await db.vehiclePart.delete({ where: { id } });
    else await db.vehiclePart.update({ where: { id }, data: { productId: null } });
    revalidatePath(`/fitment/${p.vehicleId}`);
  }
  redirect(withMsg(back(formData), "msg", "Відв'язано"));
}
