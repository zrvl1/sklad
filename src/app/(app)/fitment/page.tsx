import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { VEHICLE_KINDS, vehicleTitle } from "@/lib/fitment";
import { addVehicle } from "./actions";

// База сумісності: моделі техніки → деталі з параметрами
export default async function FitmentPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; msg?: string; err?: string }> }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const words = q.split(/\s+/).filter(Boolean);
  const vehicles = await db.vehicleModel.findMany({
    where: {
      ...(sp.kind ? { kind: sp.kind } : {}),
      AND: words.map((w) => ({
        OR: [
          { brand: { contains: w, mode: "insensitive" as const } },
          { model: { contains: w, mode: "insensitive" as const } },
          { engine: { contains: w, mode: "insensitive" as const } },
        ],
      })),
    },
    include: { parts: { select: { productId: true, verified: true } } },
    orderBy: [{ brand: "asc" }, { model: "asc" }],
  });
  const totalParts = vehicles.reduce((s, v) => s + v.parts.length, 0);

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Моделі техніки й сумісність деталей</h1>
        <span className="spacer" />
        <Link className="btn" href="/fitment/parts">
          Деталі за параметрами
        </Link>
        <Link className="btn" href="/fitment/search">
          Пошук у постачальників
        </Link>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}

      <details className="panel" open={!vehicles.length}>
        <summary>
          <b>+ Додати модель</b>
        </summary>
        <form action={addVehicle} className="row" style={{ marginTop: 10 }}>
          <label>
            Вид
            <select name="kind" defaultValue="мотоцикл">
              {VEHICLE_KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Марка
            <input name="brand" required placeholder="Lifan" />
          </label>
          <label>
            Модель
            <input name="model" required placeholder="KP200" />
          </label>
          <label>
            Роки
            <input name="years" placeholder="2019–2024" style={{ width: 110 }} />
          </label>
          <label>
            Двигун
            <input name="engine" placeholder="163FML" style={{ width: 120 }} />
          </label>
          <label>
            Примітка
            <input name="note" />
          </label>
          <button className="btn primary">Додати</button>
        </form>
      </details>

      <form className="row" style={{ marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Марка, модель або двигун" style={{ minWidth: 240 }} />
        <select name="kind" defaultValue={sp.kind ?? ""}>
          <option value="">усі види</option>
          {VEHICLE_KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button className="btn">Знайти</button>
        <span className="small muted">
          Моделей: {vehicles.length} · деталей: {totalParts}
        </span>
      </form>

      <table>
        <thead>
          <tr>
            <th>Модель</th>
            <th>Вид</th>
            <th>Двигун</th>
            <th>Деталей</th>
            <th>Є в нас</th>
            <th>Перевірено</th>
          </tr>
        </thead>
        <tbody>
          {vehicles.map((v) => (
            <tr key={v.id}>
              <td>
                <Link href={`/fitment/${v.id}`}>
                  <b>{vehicleTitle(v)}</b>
                </Link>
                {v.note && <div className="small muted">{v.note}</div>}
              </td>
              <td className="small">{v.kind}</td>
              <td className="small">{v.engine ?? "—"}</td>
              <td>{v.parts.length}</td>
              <td>{v.parts.filter((p) => p.productId).length}</td>
              <td>{v.parts.filter((p) => p.verified).length}</td>
            </tr>
          ))}
          {!vehicles.length && (
            <tr>
              <td colSpan={6} className="muted">
                {q ? `Нічого не знайдено за «${q}»` : "Ще немає моделей. Додайте першу — і випишіть її деталі."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
