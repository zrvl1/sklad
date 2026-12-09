import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { ua } from "@/lib/names";
import { mainImage, productImages } from "@/lib/images";
import { dateUa } from "@/lib/util";

/** Чернетки товарів: створили менеджер чи комірник під час приходу — власник заповнює й публікує */
export default async function DraftsPage() {
  await requirePerm("products.edit");
  const drafts = await db.product.findMany({
    where: { draft: true, deletedAt: null },
    select: {
      id: true,
      name: true,
      nameTranslate: true,
      sku: true,
      barcode: true,
      price: true,
      categoryName: true,
      description: true,
      images: true,
      draftBy: true,
      createdAt: true,
      codes: { select: { code: true, type: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  // у яких приходах лежать (поки чернетка — прихід не провести)
  const lines = drafts.length
    ? await db.receiptLine.findMany({
        where: { productId: { in: drafts.map((d) => d.id) }, receipt: { status: "draft" } },
        select: { productId: true, qty: true, receipt: { select: { id: true, number: true } } },
      })
    : [];
  const byProduct = new Map<number, { qty: number; receipts: { id: number; number: string }[] }>();
  for (const l of lines) {
    const cur = byProduct.get(l.productId) ?? { qty: 0, receipts: [] };
    cur.qty += l.qty;
    if (!cur.receipts.some((r) => r.id === l.receipt.id)) cur.receipts.push(l.receipt);
    byProduct.set(l.productId, cur);
  }

  return (
    <>
      <h1>Чернетки товарів ({drafts.length})</h1>
      <p className="small muted">
        Нові товари, які створив менеджер чи комірник під час приходу. Їх ще немає в SalesDrive, на сайті й на Prom. Відкрийте товар, допишіть
        назву (за потреби — через генератор карток), ціну, категорію, фото й опис, збережіть і натисніть «Опублікувати». Прихід із чернеткою можна
        провести лише після публікації.
      </p>
      <table>
        <thead>
          <tr>
            <th>Фото</th>
            <th>Товар</th>
            <th>Коди</th>
            <th>Чого бракує</th>
            <th>У приходах</th>
            <th>Створив</th>
          </tr>
        </thead>
        <tbody>
          {drafts.map((d) => {
            const miss = [
              !(d.price > 0) && "ціна",
              !d.categoryName && "категорія",
              !productImages(d.images).length && "фото",
              !d.description && "опис",
            ].filter(Boolean);
            const inR = byProduct.get(d.id);
            const img = mainImage(d.images);
            return (
              <tr key={d.id}>
                <td>
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt="" style={{ width: 44, height: 44, objectFit: "contain", background: "#fff", border: "1px solid var(--line)", borderRadius: 4 }} />
                  ) : (
                    <span className="muted small">—</span>
                  )}
                </td>
                <td>
                  <Link href={`/products/${d.id}`}>{ua(d)}</Link>
                  <div className="small muted">{d.categoryName ?? "без категорії"}</div>
                </td>
                <td className="small">
                  {[d.sku, d.barcode, ...d.codes.filter((c) => c.type === "supplier").map((c) => `пост.: ${c.code}`)].filter(Boolean).join(" · ")}
                </td>
                <td className="small" style={{ color: miss.length ? "var(--warn)" : "var(--ok)" }}>
                  {miss.length ? miss.join(", ") : "готово до публікації"}
                </td>
                <td className="small">
                  {inR ? (
                    <>
                      {inR.qty} шт ·{" "}
                      {inR.receipts.map((r, i) => (
                        <span key={r.id}>
                          {i > 0 && ", "}
                          <Link href={`/receipts/${r.id}`}>{r.number}</Link>
                        </span>
                      ))}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="small">
                  {d.draftBy ?? "—"}
                  <div className="muted">{dateUa(d.createdAt)}</div>
                </td>
              </tr>
            );
          })}
          {!drafts.length && (
            <tr>
              <td colSpan={6} className="muted">
                Чернеток немає.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
