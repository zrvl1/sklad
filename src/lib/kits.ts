import { db } from "./db";

/**
 * Основний товар і картки-комплекти.
 * У SalesDrive один фізичний товар зібраний у кілька карток (різні назви/описи під моделі для SEO).
 * Фізичні операції (прихід, комірки, наліпки, інвентаризація, списання) — лише на основному товарі.
 */

/** Для списку id повертає відповідність id → основний id (картка → основний, решта → сама) */
export async function baseMap(ids: number[]) {
  const rows = await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, baseProductId: true } });
  const map = new Map<number, number>();
  for (const id of ids) map.set(id, id);
  for (const r of rows) if (r.baseProductId) map.set(r.id, r.baseProductId);
  return map;
}

/** Замінити картки на основні товари (з урахуванням кількості в картці) у рядках документа */
export async function linesToBase<T extends { productId: number; qty?: number; counted?: number }>(lines: T[]) {
  const rows = await db.product.findMany({
    where: { id: { in: lines.map((l) => l.productId) }, baseProductId: { not: null } },
    select: { id: true, baseProductId: true, kitQty: true },
  });
  const kit = new Map<number, { id: number; baseProductId: number | null; kitQty: number }>(rows.map((r) => [r.id, r]));
  return lines.map((l) => {
    const k = kit.get(l.productId);
    if (!k) return l;
    return {
      ...l,
      productId: k.baseProductId!,
      ...(l.qty !== undefined ? { qty: l.qty * (k.kitQty || 1) } : {}),
      ...(l.counted !== undefined ? { counted: l.counted * (k.kitQty || 1) } : {}),
    };
  });
}

/**
 * Пропозиції зв'язок за артикулом: «CM0361-2» → «CM0361».
 * Перевіряємо, що основний існує, не є сам карткою, і що залишки схожі (картка = основний / к-сть).
 */
export async function detectKits() {
  const products = await db.product.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, sku: true, barcode: true, baseProductId: true, price: true, stocks: { select: { qty: true } } },
  });
  type P = (typeof products)[number];
  const bySku = new Map<string, P>(products.filter((p) => p.sku).map((p) => [p.sku!.toUpperCase(), p]));
  const out: { kit: P; base: P; stockMatch: boolean }[] = [];
  for (const p of products) {
    if (p.baseProductId || !p.sku) continue;
    const m = p.sku.match(/^(.+?)[-_/.](\d{1,3})$/);
    if (!m) continue;
    const base = bySku.get(m[1].toUpperCase());
    if (!base || base.id === p.id || base.baseProductId) continue;
    const ks = p.stocks.reduce((s, x) => s + x.qty, 0);
    const bs = base.stocks.reduce((s, x) => s + x.qty, 0);
    out.push({ kit: p, base, stockMatch: ks === bs });
  }
  return out;
}

export async function linkKit(kitId: number, baseId: number, qty = 1) {
  if (kitId === baseId) throw new Error("Товар не може бути карткою самого себе");
  const base = await db.product.findUniqueOrThrow({ where: { id: baseId } });
  if (base.baseProductId) throw new Error(`«${base.name}» сам є карткою іншого товару — оберіть основний`);
  const hasKits = await db.product.count({ where: { baseProductId: kitId } });
  if (hasKits) throw new Error("Цей товар уже є основним для інших карток — його не можна зробити карткою");
  await db.product.update({ where: { id: kitId }, data: { baseProductId: baseId, kitQty: qty > 0 ? qty : 1 } });
  // фізичне розміщення карток переносимо на основний товар
  await db.productCell.deleteMany({ where: { productId: kitId } });
}

/**
 * Нова ціна основного товару → на всі його картки (локально і в SalesDrive).
 * Повертає текст помилки SalesDrive або null.
 */
export async function propagatePriceToKits(baseIds: number[]) {
  if (!baseIds.length) return null;
  const { isSalesDriveConfigured, productToSd, sdUpdateProducts } = await import("./salesdrive");
  const bases = await db.product.findMany({ where: { id: { in: baseIds } }, select: { id: true, price: true, priceCurrency: true } });
  const changed: number[] = [];
  for (const b of bases) {
    const kits = await db.product.findMany({ where: { baseProductId: b.id, deletedAt: null }, select: { id: true, price: true, kitQty: true } });
    for (const k of kits) {
      const price = Math.round(b.price * (k.kitQty || 1) * 100) / 100;
      if (k.price === price) continue;
      await db.product.update({ where: { id: k.id }, data: { price, priceCurrency: b.priceCurrency } });
      changed.push(k.id);
    }
  }
  if (!changed.length || !isSalesDriveConfigured()) return null;
  const full = await db.product.findMany({ where: { id: { in: changed } } });
  try {
    await sdUpdateProducts(full.filter((p) => p.sdId).map((p) => productToSd(p, null, { withPrice: true })));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Зробити картку основним товаром групи: колишній основний і всі інші картки прив'язуються до неї.
 * Потрібно, коли в SalesDrive фізичний товар — інша картка, ніж визначив автопошук за артикулом.
 * Комірки колишнього основного переносяться на новий.
 */
export async function makeBase(kitId: number) {
  const kit = await db.product.findUniqueOrThrow({ where: { id: kitId } });
  if (!kit.baseProductId) throw new Error("Цей товар уже основний");
  const oldBaseId = kit.baseProductId;
  await db.$transaction(async (tx) => {
    await tx.product.update({ where: { id: kitId }, data: { baseProductId: null, kitQty: 1 } });
    await tx.product.updateMany({ where: { baseProductId: oldBaseId, id: { not: kitId } }, data: { baseProductId: kitId } });
    await tx.product.update({ where: { id: oldBaseId }, data: { baseProductId: kitId, kitQty: 1 } });
    // комірки — на новий основний товар
    const cells = await tx.productCell.findMany({ where: { productId: oldBaseId } });
    for (const c of cells) {
      await tx.productCell.upsert({
        where: { productId_cellId: { productId: kitId, cellId: c.cellId } },
        update: { qty: { increment: c.qty } },
        create: { productId: kitId, cellId: c.cellId, qty: c.qty },
      });
    }
    await tx.productCell.deleteMany({ where: { productId: oldBaseId } });
  });
}

/**
 * Картки, створені в додатку, у SalesDrive ще треба позначити «Комплект» і додати основний товар.
 * Після синхронізації перевіряємо: якщо залишок картки в SalesDrive = залишку основного / к-сть — значить уже налаштовано.
 */
export async function autoConfirmKits() {
  const pending = await db.product.findMany({
    where: { sdKitPending: true, deletedAt: null, baseProductId: { not: null } },
    select: { id: true, kitQty: true, baseProductId: true, stocks: { select: { qty: true } } },
  });
  if (!pending.length) return 0;
  const baseStocks = await db.stockBalance.groupBy({
    by: ["productId"],
    where: { productId: { in: pending.map((p) => p.baseProductId!) } },
    _sum: { qty: true },
  });
  const bs = new Map<number, number>(baseStocks.map((b) => [b.productId, b._sum.qty ?? 0]));
  const done: number[] = [];
  for (const p of pending) {
    const base = bs.get(p.baseProductId!) ?? 0;
    const kit = p.stocks.reduce((s, x) => s + x.qty, 0);
    if (base > 0 && kit === Math.floor(base / (p.kitQty || 1))) done.push(p.id);
  }
  if (done.length) await db.product.updateMany({ where: { id: { in: done } }, data: { sdKitPending: false } });
  return done.length;
}

/** Наступні вільні артикули карток: ОСНОВНИЙ-1, ОСНОВНИЙ-2… (пропускаючи зайняті будь-яким товаром чи кодом) */
export async function nextKitSkus(baseSku: string, count: number) {
  const { codeOwner } = await import("./codes");
  const rows = await db.product.findMany({ where: { sku: { startsWith: `${baseSku}-` } }, select: { sku: true } });
  let n = 0;
  for (const r of rows) {
    const m = r.sku!.slice(baseSku.length + 1);
    if (/^\d{1,3}$/.test(m)) n = Math.max(n, Number(m));
  }
  const out: string[] = [];
  while (out.length < count) {
    n++;
    const sku = `${baseSku}-${n}`;
    if (!(await codeOwner(sku))) out.push(sku);
  }
  return out;
}

type Tx = Pick<typeof db, "product" | "stockBalance">;

/**
 * Після зміни залишку основного товару (прихід, списання, інвентаризація) одразу перераховуємо залишок його карток
 * у нашій базі так, як це робить SalesDrive: залишок основного / к-сть у картці. Інакше до наступної синхронізації
 * картки показували б старе число.
 */
export async function setKitStocks(tx: Tx, baseId: number, warehouseId: number, baseQty: number) {
  const kits = await tx.product.findMany({ where: { baseProductId: baseId, deletedAt: null }, select: { id: true, kitQty: true } });
  for (const k of kits) {
    const qty = Math.max(0, Math.floor(baseQty / (k.kitQty || 1)));
    await tx.stockBalance.upsert({
      where: { productId_warehouseId: { productId: k.id, warehouseId } },
      update: { qty },
      create: { productId: k.id, warehouseId, qty },
    });
  }
}

/**
 * Змінили ціну на картці (не основному товарі) → основний отримує ціну картки ÷ кількість у картці,
 * далі ця ціна розходиться на всі картки групи. Так ціна однакова, на яку б картку не зайшли.
 * Повертає текст помилки SalesDrive або null.
 */
export async function syncCardPriceToGroup(cardId: number) {
  const card = await db.product.findUnique({ where: { id: cardId }, select: { id: true, baseProductId: true, price: true, priceCurrency: true, kitQty: true } });
  if (!card?.baseProductId || !(card.price > 0)) return null;
  const base = await db.product.findUnique({ where: { id: card.baseProductId } });
  if (!base) return null;
  const price = Math.round((card.price / (card.kitQty || 1)) * 100) / 100;
  let err: string | null = null;
  if (base.price !== price) {
    const upd = await db.product.update({ where: { id: base.id }, data: { price, priceCurrency: card.priceCurrency, priceLocked: true } });
    const { isSalesDriveConfigured, productToSd, sdUpdateProducts } = await import("./salesdrive");
    if (upd.sdId && isSalesDriveConfigured()) {
      try {
        await sdUpdateProducts([productToSd(upd, null, { withPrice: true })]);
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
      }
    }
  }
  const kitErr = await propagatePriceToKits([base.id]);
  return [err, kitErr].filter(Boolean).join("; ") || null;
}

/** Усі картки тієї ж групи (основний + картки), крім самого товару. Лише з кількістю 1 — комплекти ×2/×4 мають свої фото. */
export async function photoSiblings(productId: number) {
  const p = await db.product.findUnique({ where: { id: productId }, select: { id: true, baseProductId: true, kitQty: true } });
  if (!p || (p.baseProductId && (p.kitQty || 1) !== 1)) return [];
  const baseId = p.baseProductId ?? p.id;
  const group = await db.product.findMany({ where: { deletedAt: null, OR: [{ id: baseId }, { baseProductId: baseId }] } });
  return group.filter((g) => g.id !== productId && (g.id === baseId || (g.kitQty || 1) === 1));
}
