import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { ua } from "@/lib/names";
import { PART_TYPES, VEHICLE_KINDS, vehicleTitle } from "@/lib/fitment";
import { addParts, deletePart, deleteVehicle, updatePart, updateVehicle } from "../actions";

export default async function VehiclePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; err?: string }>;
}) {
  await requirePerm("products.edit");
  const { id } = await params;
  const sp = await searchParams;
  const v = await db.vehicleModel.findUnique({
    where: { id: Number(id) },
    include: {
      parts: {
        include: { product: { select: { id: true, name: true, nameTranslate: true, sku: true, price: true } } },
        orderBy: [{ type: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!v) notFound();

  // скільки інших моделей мають таку саму деталь (тип + параметри)
  const keys = v.parts.filter((p) => p.paramsKey).map((p) => ({ type: p.type, paramsKey: p.paramsKey! }));
  const same = keys.length
    ? await db.vehiclePart.findMany({
        where: { vehicleId: { not: v.id }, OR: keys },
        select: { type: true, paramsKey: true, vehicle: { select: { brand: true, model: true } } },
      })
    : [];
  const others = new Map<string, string[]>();
  for (const s of same) {
    const k = `${s.type}|${s.paramsKey}`;
    others.set(k, [...(others.get(k) ?? []), `${s.vehicle.brand} ${s.vehicle.model}`]);
  }

  return (
    <>
      <div className="toolbar">
        <Link href="/fitment">← Моделі</Link>
        <h1 style={{ margin: 0 }}>{vehicleTitle(v)}</h1>
        <span className="badge">{v.kind}</span>
        {v.engine && <span className="badge">двигун {v.engine}</span>}
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}

      <datalist id="part-types">
        {PART_TYPES.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      <div className="panel">
        <b>Додати деталь</b>
        <form action={addParts} className="row" style={{ marginTop: 8 }}>
          <input type="hidden" name="vehicleId" value={v.id} />
          <label>
            Тип
            <input name="type" list="part-types" placeholder="Зірка передня" />
          </label>
          <label>
            Параметри
            <input name="params" placeholder="428×15, шліци 20 мм" style={{ minWidth: 220 }} />
          </label>
          <label>
            Маркування / оригінальний номер
            <input name="oem" />
          </label>
          <label>
            Примітка
            <input name="note" />
          </label>
          <button className="btn primary">Додати</button>
        </form>
        <details style={{ marginTop: 10 }}>
          <summary className="small">Вставити багато рядків одразу (з нотаток телефону)</summary>
          <form action={addParts} style={{ marginTop: 8 }}>
            <input type="hidden" name="vehicleId" value={v.id} />
            <textarea
              name="bulk"
              rows={8}
              style={{ width: "100%", fontFamily: "monospace" }}
              placeholder={"Зірка передня: 428x15, шліци 20 мм\nЗірка задня: 428x46, 4 болти\nЛанцюг привідний: 428H-118\nСвічка запалювання: D8TC\nФільтр масляний: 80×45 мм [16510-KRM-840]"}
            />
            <div className="small muted">Один рядок — одна деталь: «Тип: параметри». Маркування можна дописати в кінці в квадратних дужках.</div>
            <button className="btn" style={{ marginTop: 6 }}>
              Додати рядки
            </button>
          </form>
        </details>
      </div>

      <table>
        <thead>
          <tr>
            <th>Деталь і параметри</th>
            <th>Наш товар</th>
            <th>Така сама в</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {v.parts.map((p) => {
            const also = p.paramsKey ? others.get(`${p.type}|${p.paramsKey}`) ?? [] : [];
            const q = [p.type.split(" ")[0], p.params].filter(Boolean).join(" ");
            return (
              <tr key={p.id}>
                <td>
                  <form action={updatePart} className="row" style={{ gap: 6 }}>
                    <input type="hidden" name="id" value={p.id} />
                    <input name="type" list="part-types" defaultValue={p.type} style={{ width: 170 }} />
                    <input name="params" defaultValue={p.params ?? ""} placeholder="параметри" style={{ width: 200 }} />
                    <input name="oem" defaultValue={p.oem ?? ""} placeholder="маркування" style={{ width: 130 }} />
                    <input name="note" defaultValue={p.note ?? ""} placeholder="примітка" style={{ width: 130 }} />
                    <input name="product" placeholder={p.product ? "«-» відв'язати" : "артикул нашого товару"} style={{ width: 150 }} />
                    <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
                      <input type="checkbox" name="verified" defaultChecked={p.verified} /> перевірено
                    </label>
                    <button className="btn sm">Зберегти</button>
                  </form>
                </td>
                <td className="small">
                  {p.product ? (
                    <Link href={`/products/${p.product.id}`}>
                      {ua(p.product)} {p.product.sku ? `(${p.product.sku})` : ""}
                    </Link>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="small">{also.length ? also.join(", ") : <span className="muted">—</span>}</td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    <Link className="btn sm" href={`/fitment/search?q=${encodeURIComponent(q)}`} title="Знайти аналоги в постачальників і в нашому каталозі">
                      Аналоги
                    </Link>
                    <form action={deletePart}>
                      <input type="hidden" name="id" value={p.id} />
                      <button className="btn sm danger">✕</button>
                    </form>
                  </div>
                </td>
              </tr>
            );
          })}
          {!v.parts.length && (
            <tr>
              <td colSpan={4} className="muted">
                Деталей ще немає.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <details className="panel" style={{ marginTop: 16 }}>
        <summary>Редагувати модель</summary>
        <form action={updateVehicle} className="row" style={{ marginTop: 10 }}>
          <input type="hidden" name="id" value={v.id} />
          <label>
            Вид
            <select name="kind" defaultValue={v.kind}>
              {VEHICLE_KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Марка
            <input name="brand" defaultValue={v.brand} required />
          </label>
          <label>
            Модель
            <input name="model" defaultValue={v.model} required />
          </label>
          <label>
            Роки
            <input name="years" defaultValue={v.years ?? ""} style={{ width: 110 }} />
          </label>
          <label>
            Двигун
            <input name="engine" defaultValue={v.engine ?? ""} style={{ width: 120 }} />
          </label>
          <label>
            Примітка
            <input name="note" defaultValue={v.note ?? ""} />
          </label>
          <button className="btn">Зберегти</button>
        </form>
        <form action={deleteVehicle} style={{ marginTop: 10 }}>
          <input type="hidden" name="id" value={v.id} />
          <button className="btn sm danger">Видалити модель разом з деталями</button>
        </form>
      </details>
    </>
  );
}
