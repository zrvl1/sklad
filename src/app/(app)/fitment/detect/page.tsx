import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { ua } from "@/lib/names";
import { VEHICLE_KINDS } from "@/lib/fitment";
import { detectModels, type Found } from "@/lib/modelDetect";
import { loadSystemMap, systemOf } from "@/lib/fitSystems";
import { saveDetected, unlinkPart } from "./actions";

const PAGE = 40;

type SP = { id?: string; q?: string; cat?: string; only?: string; page?: string; back?: string; msg?: string; err?: string };

/** Моделі техніки з назв і описів товарів → перевірити й прив'язати в базі сумісності */
export default async function DetectPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const single = Number(sp.id) || 0;
  const only = sp.only === "all" ? "all" : "nofit";
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number(sp.page) || 1);

  const [products, known, catRows, sysMap] = await Promise.all([
    db.product.findMany({
      where: {
        deletedAt: null,
        baseProductId: null,
        ...(single
          ? { id: single }
          : {
              ...(only === "nofit" ? { vehicleParts: { none: {} } } : {}),
              ...(sp.cat ? { categoryName: sp.cat } : {}),
              ...(q ? { AND: q.toLowerCase().split(/\s+/).map((w) => ({ search: { contains: w } })) } : {}),
            }),
      },
      select: {
        id: true,
        name: true,
        nameTranslate: true,
        description: true,
        descriptionTranslate: true,
        categoryName: true,
        sku: true,
        kits: { where: { deletedAt: null }, select: { name: true, nameTranslate: true } },
        vehicleParts: { select: { id: true, vehicleId: true, vehicle: { select: { brand: true, model: true } } } },
      },
      orderBy: [{ categoryName: "asc" }, { name: "asc" }],
      take: 4000,
    }),
    db.vehicleModel.findMany({ select: { id: true, brand: true, model: true, kind: true, engine: true, aliases: true } }),
    db.product.findMany({ where: { deletedAt: null, baseProductId: null, categoryName: { not: null } }, select: { categoryName: true }, distinct: ["categoryName"], orderBy: { categoryName: "asc" } }),
    loadSystemMap(),
  ]);

  // пропозиції для кожного товару (крім уже прив'язаних моделей)
  const all = products.map((p) => {
    const linked = new Set(p.vehicleParts.map((vp) => vp.vehicleId));
    const found = detectModels(
      [p.nameTranslate, p.name, p.descriptionTranslate, p.description, ...p.kits.flatMap((k) => [k.nameTranslate, k.name])],
      known
    ).filter((f) => !(f.vehicleId && linked.has(f.vehicleId)));
    return { p, found };
  });
  const withFound = single ? all : all.filter((r) => r.found.length);
  const pages = Math.max(1, Math.ceil(withFound.length / PAGE));
  const rows = withFound.slice((page - 1) * PAGE, page * PAGE);

  // нові моделі на цій сторінці — одним списком, щоб виправити назву один раз для всіх товарів
  const fresh = new Map<string, { idx: number; f: Found; count: number }>();
  for (const r of rows)
    for (const f of r.found)
      if (!f.vehicleId) {
        const cur = fresh.get(f.key);
        if (cur) cur.count++;
        else fresh.set(f.key, { idx: fresh.size, f, count: 1 });
      }
  const freshList = [...fresh.values()].sort((a, b) => a.f.brand.localeCompare(b.f.brand) || a.f.model.localeCompare(b.f.model, "uk", { numeric: true }));
  const ref = (f: Found) => (f.vehicleId ? `v${f.vehicleId}` : `n${fresh.get(f.key)!.idx}`);

  const qs = (o: Partial<SP>) => {
    const u = new URLSearchParams();
    const m = { id: sp.id, q: sp.q, cat: sp.cat, only: sp.only, page: sp.page, back: sp.back, ...o };
    for (const [k, v] of Object.entries(m)) if (v) u.set(k, String(v));
    return `/fitment/detect?${u}`;
  };
  const backUrl = sp.back && sp.back.startsWith("/") ? sp.back : qs({ msg: undefined, err: undefined });

  return (
    <>
      <div className="toolbar">
        <Link href={single && sp.back ? sp.back : "/fitment"}>← {single && sp.back ? "Товар" : "Моделі"}</Link>
        <h1 style={{ margin: 0 }}>Моделі з назв і описів товарів</h1>
        <span className="spacer" />
        <Link className="btn sm" href="/fitment/systems">
          Вузли за категоріями
        </Link>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}

      <div className="panel small">
        Склад шукає марки й моделі в назві, описі та назвах карток-комплектів: «Lifan KP150, KP200…», список у описі, коди двигунів (R190, 178F,
        172FMM). <b>✓</b> — модель уже є в базі, <b>+</b> — нова: перевірте марку й модель у таблиці «Нові моделі» (виправлення діє для всіх товарів) і
        зніміть галочки з того, що не підходить. Після збереження товар з&apos;явиться на сторінці моделі, згрупований за вузлом.
      </div>

      {!single && (
        <form className="row" style={{ marginBottom: 12 }}>
          <input name="q" defaultValue={q} placeholder="Назва, артикул" style={{ minWidth: 200 }} />
          <select name="cat" defaultValue={sp.cat ?? ""}>
            <option value="">усі категорії</option>
            {catRows.map((c) => (
              <option key={c.categoryName!}>{c.categoryName}</option>
            ))}
          </select>
          <select name="only" defaultValue={only}>
            <option value="nofit">ще без сумісності</option>
            <option value="all">усі товари</option>
          </select>
          <button className="btn">Показати</button>
          <span className="small muted">
            Товарів: {products.length} · з пропозиціями: {withFound.length}
          </span>
        </form>
      )}

      {!rows.length ? (
        <p className="muted">{single ? "Товар не знайдено." : "Немає товарів з новими моделями в назві чи описі."}</p>
      ) : (
        <form action={saveDetected}>
          <input type="hidden" name="back" value={backUrl} />

          {freshList.length > 0 && (
            <div className="panel">
              <b>Нові моделі ({freshList.length})</b>
              <span className="small muted"> — буде створено в базі. Виправте назву, якщо розпізнано неточно, або зніміть галочку.</span>
              <table style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>Створити</th>
                    <th>Марка</th>
                    <th>Модель</th>
                    <th>Вид</th>
                    <th>Інші назви / код</th>
                    <th>Товарів</th>
                  </tr>
                </thead>
                <tbody>
                  {freshList.map(({ idx, f, count }) => (
                    <tr key={idx}>
                      <td>
                        <input type="checkbox" name={`use_${idx}`} defaultChecked />
                      </td>
                      <td>
                        <input name={`nb_${idx}`} defaultValue={f.brand} style={{ width: 110 }} />
                      </td>
                      <td>
                        <input name={`nm_${idx}`} defaultValue={f.model} style={{ width: 170 }} />
                      </td>
                      <td>
                        <select name={`nk_${idx}`} defaultValue={f.kind}>
                          {VEHICLE_KINDS.map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input name={`na_${idx}`} defaultValue={f.alias ?? ""} placeholder="LF200-10B" style={{ width: 120 }} />
                      </td>
                      <td className="small">{count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="toolbar" style={{ margin: "8px 0" }}>
            <button className="btn primary">Прив&apos;язати вибране</button>
            {pages > 1 && (
              <span className="small">
                Сторінка {page} з {pages}
                {page > 1 && (
                  <>
                    {" "}
                    · <Link href={qs({ page: String(page - 1), msg: undefined, err: undefined })}>← попередня</Link>
                  </>
                )}
                {page < pages && (
                  <>
                    {" "}
                    · <Link href={qs({ page: String(page + 1), msg: undefined, err: undefined })}>наступна →</Link>
                  </>
                )}
              </span>
            )}
          </div>

          <table>
            <thead>
              <tr>
                <th>Товар</th>
                <th>Вузол</th>
                <th>Уже прив&apos;язано</th>
                <th>Знайдено в назві й описі</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, found }) => (
                <tr key={p.id}>
                  <td style={{ maxWidth: 360 }}>
                    <Link href={`/products/${p.id}`}>{ua(p)}</Link>
                    <div className="small muted">
                      {p.sku ?? ""}
                      {p.categoryName ? ` · ${p.categoryName}` : ""}
                      {p.kits.length ? ` · карток-комплектів: ${p.kits.length}` : ""}
                    </div>
                  </td>
                  <td className="small">{systemOf(p, sysMap)}</td>
                  <td className="small">
                    {p.vehicleParts.map((vp) => (
                      <span key={vp.id} style={{ whiteSpace: "nowrap", marginRight: 8 }}>
                        <Link href={`/fitment/${vp.vehicleId}`}>
                          {vp.vehicle.brand} {vp.vehicle.model}
                        </Link>
                        <button className="btn sm" formAction={unlinkPart} name="partId" value={vp.id} title="Відв'язати товар від цієї моделі" style={{ padding: "0 4px", marginLeft: 2 }}>
                          ✕
                        </button>
                      </span>
                    ))}
                    {!p.vehicleParts.length && <span className="muted">—</span>}
                  </td>
                  <td className="small">
                    {found.map((f) => (
                      <label key={f.key} style={{ display: "inline-flex", gap: 3, alignItems: "center", marginRight: 10, whiteSpace: "nowrap" }}>
                        <input type="checkbox" name="link" value={`${p.id}|${ref(f)}`} defaultChecked />
                        {f.vehicleId ? "✓" : "+"} {f.engine ? `двигун ${f.model}` : `${f.brand} ${f.model}`}
                      </label>
                    ))}
                    {!found.length && <span className="muted">нічого не знайдено — додайте модель у назву чи опис або прив&apos;яжіть на сторінці моделі</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="toolbar" style={{ marginTop: 8 }}>
            <button className="btn primary">Прив&apos;язати вибране</button>
          </div>
        </form>
      )}
    </>
  );
}
