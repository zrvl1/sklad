import Link from "next/link";
import { can, requirePerm } from "@/lib/auth";
import { PART_TEMPLATES, toNum } from "@/lib/partParams";
import { money } from "@/lib/util";
import { db } from "@/lib/db";
import { findCss } from "../Card";
import { cellsOf, loadFindProducts, vehLabel } from "../data";
import { PhotoSlot } from "./PhotoSlot";

export const dynamic = "force-dynamic";

const SERVICE = /собівартість|себестоимость|закуп/i;
const low = (s: string) => s.trim().toLowerCase();

/** Порівняння 2–4 деталей поруч: фото, розміри (різні — підсвічені), моделі; плюс своє фото */
export default async function ComparePage({ searchParams }: { searchParams: Promise<{ ids?: string; back?: string }> }) {
  const user = await requirePerm("fitment.view");
  const sp = await searchParams;
  const ids = (sp.ids ?? "")
    .split(",")
    .map(Number)
    .filter((n) => n > 0)
    .slice(0, 4);
  const back = sp.back?.startsWith("/find") ? sp.back : "/find";
  const loaded = await loadFindProducts({ id: { in: ids } });
  const ps = ids.map((id) => loaded.find((p) => p.id === id)).filter((p): p is (typeof loaded)[number] => Boolean(p));
  const cells = can(user, "picking") ? await cellsOf(ps.map((p) => p.id)) : undefined;
  const vehIds = [...new Set(ps.flatMap((p) => p.fits.map((f) => f.vehicleId)))];
  const vehicles = new Map((await db.vehicleModel.findMany({ where: { id: { in: vehIds } }, select: { id: true, brand: true, model: true, kind: true } })).map((v) => [v.id, v]));

  // рядки характеристик: спершу поля шаблону першого товару, далі решта
  const names: string[] = [];
  const add = (n: string) => {
    if (!SERVICE.test(n) && !names.some((x) => low(x) === low(n))) names.push(n);
  };
  for (const p of ps) for (const f of PART_TEMPLATES[p.type] ?? []) if (p.params.some((x) => low(x.name) === low(f.name))) add(f.name);
  for (const p of ps) for (const x of p.params) if (x.value.trim()) add(x.name);
  const val = (p: (typeof ps)[number], n: string) => p.params.find((x) => low(x.name) === low(n))?.value.trim() ?? "";
  const differs = (n: string) => {
    const vs = ps.map((p) => val(p, n));
    const nums = vs.map((v) => (v ? toNum(v) : null));
    if (nums.every((x) => x !== null)) return new Set(nums).size > 1;
    return new Set(vs.map(low)).size > 1;
  };
  const col = `minmax(150px,1fr)`;
  const grid = { display: "grid", gridTemplateColumns: `120px repeat(${ps.length + 1}, ${col})`, gap: 8, alignItems: "start", minWidth: 120 + (ps.length + 1) * 160 } as const;

  return (
    <>
      <style>{findCss}</style>
      <div className="toolbar">
        <Link href={back}>← Назад до підбору</Link>
        <h1 style={{ margin: 0, fontSize: 18 }}>Порівняння</h1>
      </div>
      {!ps.length ? (
        <p className="muted">Нічого не вибрано. У підборі натисни «+ Порівняти» на картках.</p>
      ) : (
        <div style={{ overflowX: "auto", paddingBottom: 8 }}>
          <div style={grid}>
            <div />
            {ps.map((p) => (
              <div key={p.id} className="fcard">
                <Link href={`/find/p/${p.id}`} className="fimg" style={{ height: 180 }}>
                  {p.img ? <img src={p.img} alt="" style={{ maxHeight: 180 }} /> : <span className="small muted">без фото</span>}
                </Link>
                <div className="fbody">
                  <Link href={`/find/p/${p.id}`} className="fname">
                    {p.label}
                  </Link>
                  <div className="small muted">{p.sku}</div>
                  <div className="frow">
                    {p.qty > 0 ? <span className="badge ok">є {p.qty}</span> : <span className="badge">немає</span>}
                    <b>{money(p.price)}</b>
                  </div>
                  {cells?.get(p.id) && <div className="small">комірка {cells.get(p.id)!.join(", ")}</div>}
                  <Link className="small" href={`/find/compare?ids=${ids.filter((x) => x !== p.id).join(",")}&back=${encodeURIComponent(back)}`}>
                    прибрати
                  </Link>
                </div>
              </div>
            ))}
            <PhotoSlot />

            <div className="small muted">Тип</div>
            {ps.map((p) => (
              <div key={p.id} className="small">
                {p.type}
              </div>
            ))}
            <div />

            {names.map((n) => {
              const d = differs(n);
              return (
                <div key={n} style={{ display: "contents" }}>
                  <div className="small muted">{n}</div>
                  {ps.map((p) => (
                    <div key={p.id} style={{ background: d ? "#fff4cc" : "#e3f5e6", borderRadius: 4, padding: "2px 6px", fontWeight: 600 }}>
                      {val(p, n) || <span className="muted">—</span>}
                    </div>
                  ))}
                  <div />
                </div>
              );
            })}

            <div className="small muted">Підходить до</div>
            {ps.map((p) => (
              <div key={p.id} className="small">
                {p.fits
                  .map((f) => ({ f, v: vehicles.get(f.vehicleId) }))
                  .filter((x) => x.v)
                  .map((x, i) => (
                    <span key={x.f.vehicleId}>
                      {i > 0 && ", "}
                      {x.f.verified ? "✓" : "?"} {vehLabel(x.v!)}
                    </span>
                  ))}
                {!p.fits.length && <span className="muted">—</span>}
              </div>
            ))}
            <div />
          </div>
        </div>
      )}
      <p className="small muted">Зелене — однакове в усіх, жовте — відрізняється. Твоє фото нікуди не зберігається.</p>
    </>
  );
}
