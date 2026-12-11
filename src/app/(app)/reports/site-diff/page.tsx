import Link from "next/link";
import { requirePerm } from "@/lib/auth";
import { db } from "@/lib/db";
import { ua } from "@/lib/names";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Звірка «Склад» ↔ Хорошоп (crane-moto.com). Артикул товару в Хорошопі = ID SalesDrive (sdId).
 * Лише читання: нічого не змінює ні в «Складі», ні на сайті.
 */
export default async function SiteDiffPage() {
  await requirePerm("reports");
  const { isHoroshopConfigured, hsAllProducts } = await import("@/lib/horoshop");
  if (!isHoroshopConfigured()) return <p>Хорошоп не налаштовано (HOROSHOP_LOGIN / HOROSHOP_PASSWORD у Vercel).</p>;

  let site: Awaited<ReturnType<typeof hsAllProducts>> = [];
  let error = "";
  try {
    site = await hsAllProducts();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const products = await db.product.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, nameTranslate: true, sku: true, sdId: true, draft: true, baseProductId: true, stocks: { select: { qty: true } } },
    orderBy: { name: "asc" },
  });
  const stock = (p: (typeof products)[number]) => p.stocks.reduce((s, x) => s + x.qty, 0);
  const siteMap = new Map(site.map((s) => [s.article, s]));
  const ours = new Set(products.map((p) => p.sdId).filter(Boolean) as string[]);

  const notInSd = products.filter((p) => !p.sdId);
  const notOnSite = products.filter((p) => p.sdId && !siteMap.has(p.sdId));
  const hidden = products.filter((p) => p.sdId && siteMap.get(p.sdId) && !siteMap.get(p.sdId)!.display);
  const onlySite = site.filter((s) => s.article && !ours.has(s.article));

  const Row = ({ p }: { p: (typeof products)[number] }) => (
    <tr>
      <td>
        <Link href={`/products/${p.id}`}>{ua(p)}</Link>
        {p.baseProductId && <span className="badge"> картка-комплект</span>}
        {p.draft && <span className="badge warn"> чернетка</span>}
      </td>
      <td>{p.sku ?? "—"}</td>
      <td className="small">{p.sdId ?? "—"}</td>
      <td className="num">{stock(p)}</td>
    </tr>
  );
  const Table = ({ list, empty }: { list: typeof products; empty: string }) =>
    list.length ? (
      <table>
        <thead>
          <tr>
            <th>Назва</th>
            <th>SKU</th>
            <th>ID SalesDrive (артикул на сайті)</th>
            <th className="num">Залишок</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <Row key={p.id} p={p} />
          ))}
        </tbody>
      </table>
    ) : (
      <p className="muted">{empty}</p>
    );

  return (
    <>
      <h1>Звірка: «Склад» і сайт crane-moto.com</h1>
      <p className="muted small">
        У «Складі» товарів (з картками-комплектами): <b>{products.length}</b> · на сайті (Хорошоп): <b>{site.length}</b>. Порівнюємо за ID SalesDrive — він
        же артикул товару в Хорошопі. Нічого не змінюється.
      </p>
      {error && <p className="badge err">Хорошоп: {error}</p>}

      <h2>Є в «Складі», але немає на сайті ({notOnSite.length})</h2>
      <p className="muted small">Товар уже в SalesDrive, але Хорошоп його не має: не підтягнувся або його видалили на сайті.</p>
      <Table list={notOnSite} empty="Таких немає." />

      <h2>Є в «Складі», але ще не в SalesDrive ({notInSd.length})</h2>
      <p className="muted small">Нові товари й чернетки: на сайт вони потраплять лише після передачі в SalesDrive.</p>
      <Table list={notInSd} empty="Таких немає." />

      <h2>На сайті, але приховані (не відображаються) ({hidden.length})</h2>
      <Table list={hidden} empty="Таких немає." />

      <h2>Є на сайті, але немає в «Складі» ({onlySite.length})</h2>
      <p className="muted small">Можливо, видалені в «Складі», але лишилися на сайті, або створені напряму в Хорошопі.</p>
      {onlySite.length ? (
        <table>
          <thead>
            <tr>
              <th>Назва на сайті</th>
              <th>Артикул</th>
              <th>Відображати</th>
              <th>Наявність</th>
            </tr>
          </thead>
          <tbody>
            {onlySite.map((s) => (
              <tr key={s.article}>
                <td>{s.title || "—"}</td>
                <td>{s.article}</td>
                <td>{s.display ? "так" : "ні"}</td>
                <td className="small">{s.presence || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Таких немає.</p>
      )}
    </>
  );
}
