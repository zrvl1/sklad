import { db } from "@/lib/db";

/**
 * Марки техніки, до яких підходить товар — для рядка «Підходить:» на наліпці.
 * Джерела: назва самого товару, назви його карток-комплектів (той самий фізичний товар під іншою моделлю)
 * і база сумісності (моделі; для платформи — усі моделі на ній).
 */

// Марки, які шукаємо в назвах (окрім марок з бази сумісності). Ключ — як писати на наліпці, далі — варіанти написання.
const KNOWN: [string, string[]][] = [
  ["Lifan", ["lifan", "ліфан", "лифан"]],
  ["Musstang", ["musstang", "mustang", "мусстанг", "мустанг"]],
  ["Kovi", ["kovi", "кові", "кови"]],
  ["Geon", ["geon", "геон"]],
  ["Tekken", ["tekken", "текен", "теккен"]],
  ["Shineray", ["shineray", "шинерай"]],
  ["Loncin", ["loncin", "лончин"]],
  ["Zongshen", ["zongshen", "зонгшен"]],
  ["Viper", ["viper", "вайпер"]],
  ["Spark", ["spark"]],
  ["Bajaj", ["bajaj", "баджадж"]],
  ["Honda", ["honda", "хонда"]],
  ["Yamaha", ["yamaha", "ямаха"]],
  ["Suzuki", ["suzuki", "сузукі", "сузуки"]],
  ["Kawasaki", ["kawasaki"]],
  ["Hornet", ["hornet"]],
  ["Sabur", ["sabur"]],
  ["Jawa", ["jawa", "ява"]],
  ["Мінськ", ["минск", "мінськ", "minsk"]],
  ["Crosser", ["crosser"]],
  ["Kayo", ["kayo"]],
  ["BSE", ["bse"]],
  ["Зубр", ["зубр", "zubr"]],
  ["Кентавр", ["кентавр", "kentavr"]],
  ["Forte", ["forte", "форте"]],
  ["ДТЗ", ["дтз", "dtz"]],
  ["Мотор Січ", ["мотор січ", "мотор сич"]],
  ["Булат", ["булат"]],
  ["Weima", ["weima", "вейма"]],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}([^\\p{L}\\p{N}]|$)`, "iu");

export async function compatBrands(productIds: number[], max = 5): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (!productIds.length) return out;

  const [own, kits] = await Promise.all([
    db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, nameTranslate: true } }),
    db.product.findMany({ where: { baseProductId: { in: productIds }, deletedAt: null }, select: { id: true, baseProductId: true, name: true, nameTranslate: true } }),
  ]);
  const baseOf = new Map<number, number>(productIds.map((id) => [id, id]));
  for (const k of kits) baseOf.set(k.id, k.baseProductId!);

  const parts = await db.vehiclePart.findMany({
    where: { productId: { in: [...baseOf.keys()] } },
    select: { productId: true, vehicle: { select: { brand: true, kind: true, members: { select: { brand: true } } } } },
  });
  const fitBrands = await db.vehicleModel.findMany({ where: { kind: { not: "платформа" } }, select: { brand: true }, distinct: ["brand"] });

  const patterns: [string, RegExp[]][] = KNOWN.map(([label, vars]) => [label, vars.map(wordRe)]);
  const knownLabels = new Set(KNOWN.map(([l]) => l.toLowerCase()));
  for (const { brand } of fitBrands) {
    const b = brand.trim();
    if (b && !knownLabels.has(b.toLowerCase())) patterns.push([b, [wordRe(b)]]);
  }
  const fromText = (t: string | null | undefined) => (t ? patterns.filter(([, res]) => res.some((r) => r.test(t))).map(([l]) => l) : []);

  // марка → «вага»: своя назва важить найбільше, щоб стояла першою
  const score = new Map<number, Map<string, number>>();
  const add = (pid: number, brands: string[], w: number) => {
    const m = score.get(pid) ?? new Map<string, number>();
    for (const b of brands) m.set(b, (m.get(b) ?? 0) + w);
    score.set(pid, m);
  };
  for (const p of own) add(p.id, [...new Set([...fromText(p.name), ...fromText(p.nameTranslate)])], 100);
  for (const k of kits) add(k.baseProductId!, [...new Set([...fromText(k.name), ...fromText(k.nameTranslate)])], 10);
  for (const pt of parts) {
    const pid = baseOf.get(pt.productId!);
    if (!pid) continue;
    const v = pt.vehicle;
    const brands: string[] = v.kind === "платформа" ? v.members.map((m: { brand: string }) => m.brand) : [v.brand as string];
    add(pid, [...new Set(brands.map((b: string) => b.trim()).filter(Boolean))], 5);
  }

  for (const [pid, m] of score) {
    // однакові марки з різним регістром — одна
    const merged = new Map<string, { label: string; w: number }>();
    for (const [b, w] of m) {
      const key = b.toLowerCase();
      const cur = merged.get(key);
      merged.set(key, { label: cur?.label ?? b, w: (cur?.w ?? 0) + w });
    }
    const list = [...merged.values()].sort((a, b) => b.w - a.w).map((x) => x.label);
    if (list.length >= 2) out.set(pid, list.slice(0, max));
  }
  return out;
}
