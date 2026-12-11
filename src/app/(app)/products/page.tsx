import { ua } from "@/lib/names";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { searchWords } from "@/lib/util";
import { mainImage } from "@/lib/images";
import { langIssues } from "@/lib/langcheck";
import ProductTable from "./ProductTable";
import { promCommissions } from "@/lib/commission";
import { can, requireUser } from "@/lib/auth";

const PAGE = 50;

type SP = Promise<{ sort?: string; q?: string; page?: string; print?: string; nobarcode?: string; errors?: string; kits?: string }>;

export default async function ProductsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const user = await requireUser();
  const q = (sp.q ?? "").trim().toLowerCase();
  const page = Math.max(1, Number(sp.page) || 1);

  const where: Prisma.ProductWhereInput = { deletedAt: null };
  if (q) where.OR = [searchWords(q), { barcode: q }, { supplierCode: { contains: q, mode: "insensitive" } }];
  if (sp.nobarcode) where.AND = [{ OR: [{ barcode: null }, { barcode: "" }] }];
  if (sp.errors) where.syncError = { not: null };
  // картки-комплекти без пошуку ховаємо: менеджер бачить лише фізичні товари (у пошуку — показуємо з позначкою)
  if (!q && !sp.kits) where.baseProductId = null;

  const [total, inStock, pieces, products] = await Promise.all([
    db.product.count({ where }),
    // підсумки по всьому списку (з урахуванням пошуку), не лише по сторінці
    db.product.count({ where: { AND: [where, { stocks: { some: { qty: { gt: 0 } } } }] } }),
    db.stockBalance.aggregate({ _sum: { qty: true }, where: { qty: { gt: 0 }, product: where } }),
    db.product.findMany({
      where,
      orderBy: sp.sort === "new" ? [{ createdAt: "desc" }, { id: "desc" }] : sp.sort === "old" ? [{ createdAt: "asc" }, { id: "asc" }] : { name: "asc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: {
        stocks: true,
        cells: { include: { cell: true } },
        codes: { where: { type: "supplier" }, select: { code: true } },
        base: { select: { id: true, name: true, sku: true, images: true, cells: { where: { qty: { gt: 0 } }, include: { cell: true } } } },
        _count: { select: { kits: { where: { deletedAt: null } } } },
      },
    }),
  ]);
  const promMap = can(user, "costs") ? (await promCommissions(products.map((p) => p.id))).byProduct : new Map<number, { pct: number }>();
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => {
    const s = new URLSearchParams();
    if (sp.q) s.set("q", sp.q);
    if (sp.print) s.set("print", "1");
    if (sp.nobarcode) s.set("nobarcode", "1");
    if (sp.errors) s.set("errors", "1");
    if (sp.kits) s.set("kits", "1");
    if (sp.sort) s.set("sort", sp.sort);
    s.set("page", String(p));
    return `?${s}`;
  };

  return (
    <>
      <h1>{sp.print ? "Друк цінників" : "Товари"}</h1>
      <p className="muted small" style={{ marginTop: -6 }}>
        {q ? "Знайдено" : "Усього"} товарів: <b>{total.toLocaleString("uk-UA")}</b> · у наявності: <b>{inStock.toLocaleString("uk-UA")}</b> · немає:{" "}
        <b>{(total - inStock).toLocaleString("uk-UA")}</b> · штук на складі: <b>{(pieces._sum.qty ?? 0).toLocaleString("uk-UA", { maximumFractionDigits: 2 })}</b>
      </p>
      <form className="toolbar">
        <input name="q" defaultValue={sp.q} placeholder="Назва, SKU, штрихкод, ID…" style={{ width: 340 }} autoFocus />
        {sp.print && <input type="hidden" name="print" value="1" />}
        <select name="sort" defaultValue={sp.sort ?? ""} title="Сортування">
          <option value="">За назвою</option>
          <option value="new">Спочатку нові</option>
          <option value="old">Спочатку старі</option>
        </select>
        <button className="btn">Знайти</button>
        <Link className="btn sm" href={sp.kits ? "/products" : "/products?kits=1"}>
          {sp.kits ? "Сховати картки-комплекти" : "Показати й картки-комплекти"}
        </Link>
        {can(user, "products.edit") && (
          <Link className="btn sm" href="/products/kits">
            Комплекти
          </Link>
        )}
        <span className="spacer" />
        {can(user, "products.edit") && (
          <Link className="btn primary" href="/products/new">
            + Новий товар
          </Link>
        )}
      </form>
      {sp.print && <p className="muted small">Позначте товари, вкажіть кількість цінників і натисніть «Друкувати».</p>}

      {/* комісія Prom за категорією — для колонки «Маржа» */}
      <ProductTable
        canEdit={can(user, "products.edit")}
        showCost={can(user, "costs")}
        products={products.map((p) => ({
          id: p.id,
          sdId: p.sdId,
          manufacturer: p.manufacturer,
          country: p.country,
          keywords: p.keywords,
          keywordsUa: p.keywordsUa,
          image: mainImage(p.images) ?? mainImage(p.base?.images),
          langIssues: langIssues(p).map((x) => `${x.field}: ${x.words.join(", ")}`),
          name: p.draft ? `📝 ${ua(p)} (чернетка — не на сайті)` : ua(p),
          sku: p.sku,
          // артикул постачальника: код із фіду + коди з накладних (без повторів)
          supplierArt: [...new Set([p.supplierCode, ...p.codes.map((c) => c.code)].map((c) => c?.trim()).filter(Boolean))].join(", "),
          barcode: p.barcode,
          price: p.price,
          promPct: promMap.get(p.id)?.pct ?? null,
          cost: can(user, "costs") ? p.cost : 0,
          stock: p.stocks.reduce((s, x) => s + x.qty, 0),
          // для картки-комплекту комірки показуємо основного товару
          cells: (p.base ? p.base.cells : p.cells).filter((c) => c.qty > 0 || !p.base).map((c) => c.cell.code).join(", "),
          syncError: p.syncError,
          kitsCount: p._count.kits,
          base: p.base ? { id: p.base.id, sku: p.base.sku } : null,
        }))}
      />

      <div className="pager">
        {page > 1 && (
          <Link className="btn sm" href={qs(page - 1)}>
            ← Назад
          </Link>
        )}
        <span className="muted small">
          Сторінка {page} з {pages} · знайдено {total}
        </span>
        {page < pages && (
          <Link className="btn sm" href={qs(page + 1)}>
            Далі →
          </Link>
        )}
      </div>
    </>
  );
}
