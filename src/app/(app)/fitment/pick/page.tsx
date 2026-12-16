import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";
import { PART_TEMPLATES, TEMPLATE_TYPES, matchField, paramValue, productPartType, sizeLine } from "@/lib/partParams";
import { ua } from "@/lib/names";
import { money } from "@/lib/util";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;
const KINDS = ["мотоцикл", "мопед", "скутер", "квадроцикл", "пітбайк", "мотоблок", "культиватор", "мінітрактор", "генератор", "інше"];

// Підбір запчастини як фільтри на сайті: від моделі (вид → марка → модель / двигун) і/або від розмірів
export default async function PickPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("fitment.view");
  const sp = await searchParams;
  const kind = sp.kind ?? "";
  const brand = sp.brand ?? "";
  const vid = Number(sp.v) || 0;
  const engine = (sp.engine ?? "").trim();
  const type = sp.type ?? "";
  const stock = sp.stock === "1";
  const looseTol = sp.tol === "1";
  const fields = PART_TEMPLATES[type] ?? [];
  const want = fields.map((_, i) => (sp[`p${i}`] ?? "").trim());

  const vehicles = await db.vehicleModel.findMany({
    where: { kind: { not: "платформа" } },
    select: { id: true, kind: true, brand: true, model: true, engine: true, years: true },
    orderBy: [{ brand: "asc" }, { model: "asc" }],
  });
  const brands = [...new Set(vehicles.filter((v) => !kind || v.kind === kind).map((v) => v.brand))].sort((a, b) => a.localeCompare(b));
  const models = vehicles.filter((v) => (!kind || v.kind === kind) && (!brand || v.brand === brand));
  const engines = [...new Set(vehicles.map((v) => v.engine?.trim()).filter((e): e is string => Boolean(e)))].sort();

  // які моделі вибрано фільтром техніки
  const byVehicle = Boolean(kind || brand || vid || engine);
  const vehIds = vehicles
    .filter((v) => (!kind || v.kind === kind) && (!brand || v.brand === brand) && (!vid || v.id === vid) && (!engine || (v.engine ?? "").toLowerCase().includes(engine.toLowerCase())))
    .map((v) => v.id);
  const searched = byVehicle || Boolean(type) || want.some(Boolean);

  type Row = {
    id: number;
    label: string;
    sku: string | null;
    price: number;
    qty: number;
    type: string;
    size: string;
    models: { id: number; label: string; verified: boolean }[];
  };
  let rows: Row[] = [];
  if (searched) {
    const products = await db.product.findMany({
      where: {
        deletedAt: null,
        baseProductId: null,
        draft: false,
        ...(byVehicle ? { vehicleParts: { some: { vehicleId: { in: vehIds.length ? vehIds : [-1] } } } } : {}),
      },
      select: {
        id: true,
        name: true,
        nameTranslate: true,
        partType: true,
        params: true,
        sku: true,
        price: true,
        stocks: { select: { qty: true } },
        vehicleParts: { select: { verified: true, vehicle: { select: { id: true, brand: true, model: true, kind: true } } } },
      },
    });
    for (const p of products) {
      const t = productPartType(p);
      if (type && t !== type) continue;
      const params = parseParams(p.params);
      if (fields.some((f, i) => want[i] && !matchField(f, paramValue(params, f.name), want[i], looseTol && f.tol ? f.tol * 3 : undefined))) continue;
      const qty = p.stocks.reduce((s, x) => s + x.qty, 0);
      if (stock && qty <= 0) continue;
      rows.push({
        id: p.id,
        label: ua(p),
        sku: p.sku,
        price: p.price,
        qty,
        type: t,
        size: sizeLine(t, params),
        models: p.vehicleParts
          .filter((vp) => vp.vehicle.kind !== "платформа")
          .map((vp) => ({ id: vp.vehicle.id, label: `${vp.vehicle.brand} ${vp.vehicle.model}`, verified: vp.verified }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      });
    }
    rows.sort((a, b) => a.type.localeCompare(b.type) || Number(b.qty > 0) - Number(a.qty > 0) || a.label.localeCompare(b.label));
  }
  const total = rows.length;
  rows = rows.slice(0, 300);
  // значення, що вже є в базі, — підказки для полів
  const known = new Map<string, Set<string>>();
  if (fields.length) {
    const ps = await db.product.findMany({ where: { deletedAt: null, baseProductId: null, params: { not: null } }, select: { params: true, partType: true, name: true, nameTranslate: true } });
    for (const p of ps) {
      if (productPartType(p) !== type) continue;
      const params = parseParams(p.params);
      for (const f of fields) {
        const v = paramValue(params, f.name);
        if (v) known.set(f.name, (known.get(f.name) ?? new Set<string>()).add(v));
      }
    }
  }

  return (
    <>
      <div className="toolbar">
        <Link href="/fitment">← Моделі</Link>
        <h1 style={{ margin: 0 }}>Підбір запчастини</h1>
      </div>
      <p className="small muted">
        Від моделі (вид → марка → модель або двигун), від розмірів, або разом. ✓ — перевірено, ≈ — імовірно (з назви чи за розмірами). Після вибору виду чи
        марки натисніть «Показати» — списки нижче звузяться.
      </p>
      <form className="panel">
        <div className="row" style={{ flexWrap: "wrap", gap: 8, alignItems: "end" }}>
          <label>
            Вид
            <br />
            <select name="kind" defaultValue={kind}>
              <option value="">усі</option>
              {KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Марка
            <br />
            <select name="brand" defaultValue={brand}>
              <option value="">усі</option>
              {brands.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
          <label>
            Модель
            <br />
            <select name="v" defaultValue={vid ? String(vid) : ""}>
              <option value="">усі</option>
              {models.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.brand} {v.model}
                  {v.years ? ` (${v.years})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Двигун
            <br />
            <input name="engine" list="pick-engines" defaultValue={engine} placeholder="163FML" style={{ width: 110 }} />
            <datalist id="pick-engines">
              {engines.map((e) => (
                <option key={e} value={e} />
              ))}
            </datalist>
          </label>
          <label>
            Тип деталі
            <br />
            <select name="type" defaultValue={type}>
              <option value="">усі</option>
              {TEMPLATE_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
            <input type="checkbox" name="stock" value="1" defaultChecked={stock} /> тільки в наявності
          </label>
          <button className="btn primary">Показати</button>
          <Link className="btn" href="/fitment/pick">
            Скинути
          </Link>
        </div>
        {fields.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap", gap: 8, alignItems: "end", marginTop: 8 }}>
            {fields.map((f, i) => (
              <label key={f.name} title={f.name}>
                {f.short}
                {f.tol ? <span className="muted"> ±{f.tol}</span> : null}
                <br />
                {f.kind === "select" ? (
                  <select name={`p${i}`} defaultValue={want[i]}>
                    <option value="">—</option>
                    {[...new Set([...(f.options ?? []), ...(known.get(f.name) ?? [])])].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <>
                    <input name={`p${i}`} defaultValue={want[i]} inputMode="decimal" list={`pk-${i}`} style={{ width: 90 }} />
                    <datalist id={`pk-${i}`}>
                      {[...(known.get(f.name) ?? [])].sort((a, b) => Number(a) - Number(b)).map((o) => (
                        <option key={o} value={o} />
                      ))}
                    </datalist>
                  </>
                )}
              </label>
            ))}
            <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <input type="checkbox" name="tol" value="1" defaultChecked={looseTol} /> ширший допуск (×3)
            </label>
          </div>
        )}
      </form>

      {!searched ? (
        <p className="muted">Виберіть модель, тип деталі або введіть розміри.</p>
      ) : (
        <>
          <div className="small" style={{ margin: "8px 0" }}>
            Знайдено: <b>{total}</b>
            {total > rows.length && <span className="muted"> (показано {rows.length})</span>}
            {byVehicle && !vehIds.length && <span className="muted"> · таких моделей у базі ще немає</span>}
          </div>
          <table>
            <thead>
              <tr>
                <th>Товар</th>
                <th>Тип і розміри</th>
                <th>Залишок</th>
                <th>Ціна</th>
                <th>Підходить до</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/products/${r.id}#fit`}>{r.label}</Link>
                    <div className="small muted">{r.sku ?? ""}</div>
                  </td>
                  <td className="small">
                    {r.type}
                    {r.size && <div className="muted">{r.size}</div>}
                  </td>
                  <td>{r.qty > 0 ? <b>{r.qty}</b> : <span className="muted">0</span>}</td>
                  <td>{money(r.price)}</td>
                  <td className="small">
                    {r.models.slice(0, 12).map((m, i) => (
                      <span key={m.id}>
                        {i > 0 && ", "}
                        <Link href={`/fitment/${m.id}`} style={vid === m.id ? { fontWeight: 700 } : undefined}>
                          {m.verified ? "✓" : "≈"} {m.label}
                        </Link>
                      </span>
                    ))}
                    {r.models.length > 12 && <span className="muted"> і ще {r.models.length - 12}</span>}
                    {!r.models.length && <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
