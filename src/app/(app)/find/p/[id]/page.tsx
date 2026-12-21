import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, requirePerm } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";
import { productPartType } from "@/lib/partParams";
import { productImages } from "@/lib/images";
import { ua } from "@/lib/names";
import { money } from "@/lib/util";
import { findCss } from "../../Card";
import { cellsOf, vehLabel } from "../../data";

export const dynamic = "force-dynamic";

const SERVICE = /собівартість|себестоимость|закуп/i;

/** Деталь у підборі: усі фото, розміри, наявність, на які моделі підходить */
export default async function FindProductPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePerm("fitment.view");
  const id = Number((await params).id);
  const p = id
    ? await db.product.findFirst({
        where: { id, deletedAt: null },
        select: {
          id: true,
          name: true,
          nameTranslate: true,
          partType: true,
          params: true,
          sku: true,
          price: true,
          images: true,
          manufacturer: true,
          baseProductId: true,
          stocks: { select: { qty: true } },
          vehicleParts: { select: { verified: true, vehicle: { select: { id: true, brand: true, model: true, kind: true, engine: true } } } },
        },
      })
    : null;
  if (!p) notFound();
  if (p.baseProductId) {
    // картка-комплект: сумісність і фото — на базовому товарі
    redirect(`/find/p/${p.baseProductId}`);
  }
  const imgs = productImages(p.images);
  const params = parseParams(p.params).filter((x) => x.value.trim() && !SERVICE.test(x.name));
  const qty = p.stocks.reduce((s, x) => s + x.qty, 0);
  const cells = can(user, "picking") ? (await cellsOf([p.id])).get(p.id) : undefined;
  const fits = p.vehicleParts
    .filter((f) => f.vehicle)
    .sort((a, b) => Number(b.verified) - Number(a.verified) || vehLabel(a.vehicle).localeCompare(vehLabel(b.vehicle)));

  return (
    <>
      <style>{findCss}</style>
      <div className="toolbar">
        <Link href="/find">← Підбір</Link>
      </div>
      <h1 style={{ margin: "6px 0", fontSize: 19 }}>{ua(p)}</h1>
      <div className="small muted">
        {productPartType(p)}
        {p.sku ? ` · ${p.sku}` : ""}
        {p.manufacturer ? ` · ${p.manufacturer}` : ""}
      </div>
      <div className="frow" style={{ justifyContent: "flex-start", gap: 12, margin: "8px 0" }}>
        {qty > 0 ? <span className="badge ok">є {qty} шт</span> : <span className="badge">немає в наявності</span>}
        <b style={{ fontSize: 17 }}>{money(p.price)}</b>
        {cells && cells.length > 0 && <span>комірка {cells.join(", ")}</span>}
      </div>
      <div className="frow" style={{ justifyContent: "flex-start", gap: 8, marginBottom: 10 }}>
        <Link className="btn" href={`/find?like=${p.id}`}>
          Схожі деталі
        </Link>
        <Link className="btn" href={`/find?like=${p.id}&cmp=${p.id}`}>
          + Порівняти
        </Link>
        {user.role !== "mechanic" && (
          <Link className="btn" href={`/products/${p.id}`}>
            Картка товару
          </Link>
        )}
      </div>

      {imgs.length > 0 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 8, marginBottom: 12 }}>
          {imgs.map((u) => (
            <a key={u} href={u} target="_blank" rel="noreferrer" style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 8, display: "flex", justifyContent: "center" }}>
              <img src={u} alt="" style={{ maxWidth: "100%", maxHeight: 340, objectFit: "contain" }} />
            </a>
          ))}
        </div>
      ) : (
        <p className="muted">Фото ще немає.</p>
      )}

      {params.length > 0 && (
        <div className="panel" style={{ padding: 10 }}>
          <b>Характеристики</b>
          <table style={{ marginTop: 6 }}>
            <tbody>
              {params.map((x, i) => (
                <tr key={i}>
                  <td className="muted">{x.name}</td>
                  <td>
                    <b>{x.value}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel" style={{ padding: 10 }}>
        <b>Підходить до ({fits.length})</b>
        <div className="fchips">
          {fits.map((f) => (
            <Link key={f.vehicle.id} href={`/find?q=${encodeURIComponent(`${f.vehicle.brand} ${f.vehicle.model}`)}&m=${f.vehicle.id}`} style={{ background: f.verified ? "#e3f5e6" : "#fff4cc" }}>
              {f.verified ? "✓" : "?"} {vehLabel(f.vehicle)}
              {f.vehicle.engine ? ` · ${f.vehicle.engine}` : ""}
            </Link>
          ))}
          {!fits.length && <span className="muted small">У базі сумісності ще не прив'язано.</span>}
        </div>
        <div className="small muted">✓ — перевірено, ? — імовірно (з назви чи за розмірами), звір перед продажем.</div>
      </div>
    </>
  );
}
