import Link from "next/link";
import { db } from "@/lib/db";
import { can, requirePerm } from "@/lib/auth";
import { VEHICLE_KINDS, vehicleTitle } from "@/lib/fitment";
import { addVehicle } from "./actions";
import { PLATFORM_KIND } from "@/lib/fitmentGroups";
import { abcRows } from "@/lib/demand";

// База сумісності: моделі техніки → деталі з параметрами
export default async function FitmentPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; msg?: string; err?: string }> }) {
  const user = await requirePerm("fitment.view");
  const canEdit = can(user, "products.edit");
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
          { aliases: { contains: w, mode: "insensitive" as const } },
        ],
      })),
    },
    include: {
      parts: { select: { productId: true, verified: true } },
      platform: { select: { id: true, brand: true, model: true, _count: { select: { parts: true } } } },
      _count: { select: { members: true } },
    },
    orderBy: [{ kind: "asc" }, { brand: "asc" }, { model: "asc" }],
  });
  // платформи — першими
  vehicles.sort((a, b) => Number(b.kind === PLATFORM_KIND) - Number(a.kind === PLATFORM_KIND));
  const totalParts = vehicles.reduce((s, v) => s + v.parts.length, 0);
  const platforms = await db.vehicleModel.findMany({ where: { kind: PLATFORM_KIND }, select: { id: true, brand: true, model: true }, orderBy: { model: "asc" } });

  // хіти без сумісності: з чого починати заповнювати базу
  const [abc, linked] = await Promise.all([abcRows(90), db.vehiclePart.findMany({ where: { productId: { not: null } }, select: { product: { select: { id: true, baseProductId: true } } } })]);
  const linkedIds = new Set(linked.flatMap((l) => (l.product ? [l.product.baseProductId ?? l.product.id] : [])));
  const hitsA = abc.filter((r) => r.cls === "A");
  const hitsNoFit = hitsA.filter((r) => !linkedIds.has(r.id)).length;

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Моделі техніки й сумісність деталей</h1>
        <span className="spacer" />
        <Link className="btn primary" href="/fitment/pick" title="Підбір за моделлю і розмірами, як фільтри на сайті">
          Підбір
        </Link>
        <Link className="btn" href="/fitment/parts">
          Пошук деталі
        </Link>
        {canEdit && (
          <>
            <Link className="btn" href="/fitment/detect" title="Знайти моделі в назвах і описах товарів і прив'язати товари">
              Моделі з назв товарів
            </Link>
            <Link className="btn" href="/fitment/systems">
              Вузли
            </Link>
            <Link className="btn" href="/fitment/search">
              Пошук у постачальників
            </Link>
          </>
        )}
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}

      {!canEdit && (
        <div className="panel small">
          Клієнт питає, чи є запчастина? Введіть у пошук марку й модель його техніки (напр. «Lifan KP200», «Зубр 180N»), відкрийте модель — там усі наші
          товари на неї, згруповані за вузлами, з залишком на складі. Не знайшли — «Пошук деталі» за параметрами або передайте питання власнику.
        </div>
      )}
      {canEdit && (
      <div className="panel small">
        Хіти класу A (90 днів): <b>{hitsA.length}</b>, з них ще без сумісності: <b>{hitsNoFit}</b> —{" "}
        <Link href="/reports/abc?cls=A&fit=none&sort=qty">відкрити список</Link>. Починайте з них: товар уже на складі, лишається виміряти й
        прив&apos;язати.
      </div>
      )}

      {canEdit && (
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
          <label title="Інші написання й заводські коди через кому">
            Інші назви / коди
            <input name="aliases" placeholder="LF200-10B" style={{ width: 140 }} />
          </label>
          <label>
            Платформа
            <select name="platformId" defaultValue="">
              <option value="">—</option>
              {platforms.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.brand} {o.model}
                </option>
              ))}
            </select>
          </label>
          <label>
            Примітка
            <input name="note" />
          </label>
          <button className="btn primary">Додати</button>
        </form>
        <div className="small muted" style={{ marginTop: 6 }}>
          Платформа — це вид «платформа» (наприклад, марка «Двигун», модель «168F» або «CG 200»). Деталі, спільні для двигуна чи рами, додаєте один раз у
          платформу, а моделі прив&apos;язуєте до неї.
        </div>
      </details>
      )}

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
            <th>Платформа</th>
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
              <td className="small">
                {v.kind === PLATFORM_KIND ? (
                  <span className="muted">моделей: {v._count.members}</span>
                ) : v.platform ? (
                  <Link href={`/fitment/${v.platform.id}`}>
                    {v.platform.model} <span className="muted">+{v.platform._count.parts}</span>
                  </Link>
                ) : (
                  "—"
                )}
              </td>
              <td>{v.parts.length}</td>
              <td>{v.parts.filter((p) => p.productId).length}</td>
              <td>{v.parts.filter((p) => p.verified).length}</td>
            </tr>
          ))}
          {!vehicles.length && (
            <tr>
              <td colSpan={7} className="muted">
                {q ? `Нічого не знайдено за «${q}»` : "Ще немає моделей. Додайте першу — і випишіть її деталі."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
