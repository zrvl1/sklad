import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { can, requirePerm } from "@/lib/auth";
import { ua } from "@/lib/names";
import { PART_TYPES, VEHICLE_KINDS, vehicleTitle } from "@/lib/fitment";
import { addParts, attachToPlatform, copyPartToVehicle, deletePart, deleteVehicle, detachFromPlatform, updatePart, updateVehicle } from "../actions";
import { PLATFORM_KIND } from "@/lib/fitmentGroups";
import FitmentPhotos from "../FitmentPhotos";
import { salesByBase, stockByProduct } from "@/lib/demand";
import { SYSTEMS, loadSystemMap, systemOf } from "@/lib/fitSystems";

export default async function VehiclePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; err?: string }>;
}) {
  const user = await requirePerm("fitment.view");
  const canEdit = can(user, "products.edit");
  const { id } = await params;
  const sp = await searchParams;
  const v = await db.vehicleModel.findUnique({
    where: { id: Number(id) },
    include: {
      parts: {
        include: {
          product: { select: { id: true, name: true, nameTranslate: true, sku: true, price: true } },
          photos: { select: { id: true }, orderBy: { createdAt: "asc" } },
        },
        orderBy: [{ type: "asc" }, { id: "asc" }],
      },
      photos: { select: { id: true }, orderBy: { createdAt: "asc" } },
      platform: {
        select: {
          id: true,
          brand: true,
          model: true,
          parts: { select: { id: true, type: true, params: true, oem: true, product: { select: { id: true, name: true, nameTranslate: true, sku: true } } }, orderBy: [{ type: "asc" }, { id: "asc" }] },
        },
      },
      members: { select: { id: true, brand: true, model: true, years: true, kind: true }, orderBy: [{ brand: "asc" }, { model: "asc" }] },
    },
  });
  if (!v) notFound();
  const isPlatform = v.kind === PLATFORM_KIND;
  const allVehicles = await db.vehicleModel.findMany({
    where: { id: { not: v.id } },
    select: { id: true, brand: true, model: true, kind: true, platformId: true },
    orderBy: [{ brand: "asc" }, { model: "asc" }],
  });
  const platforms = allVehicles.filter((o) => o.kind === PLATFORM_KIND);

  // скільки інших моделей мають таку саму деталь (тип + параметри)
  const keys = v.parts.filter((p) => p.paramsKey).map((p) => ({ type: p.type, paramsKey: p.paramsKey! }));
  const same = keys.length
    ? await db.vehiclePart.findMany({
        where: { vehicleId: { not: v.id }, OR: keys },
        select: { type: true, paramsKey: true, vehicle: { select: { brand: true, model: true } } },
      })
    : [];
  // наші товари на цю модель (і на її платформу), згруповані за вузлом
  const productIds = [...new Set([...v.parts, ...(v.platform?.parts ?? [])].flatMap((p) => (p.product ? [p.product.id] : [])))];
  const [fitProducts, sales, stock, sysMap] = productIds.length
    ? await Promise.all([
        db.product.findMany({
          where: { id: { in: productIds }, deletedAt: null },
          select: { id: true, name: true, nameTranslate: true, sku: true, price: true, categoryName: true },
        }),
        salesByBase(90),
        stockByProduct(),
        loadSystemMap(),
      ])
    : [[], new Map<number, { qty: number }>(), new Map<number, number>(), {} as Record<string, string>];
  const bySystem = new Map<string, typeof fitProducts>();
  for (const fp of fitProducts) {
    const sys = systemOf(fp, sysMap);
    bySystem.set(sys, [...(bySystem.get(sys) ?? []), fp]);
  }
  const systemsOrdered = SYSTEMS.filter((s) => bySystem.has(s));
  const missingSystems = SYSTEMS.filter((s) => s !== "Інше" && !bySystem.has(s));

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
        {v.platform && (
          <Link className="badge" href={`/fitment/${v.platform.id}`}>
            платформа {v.platform.brand} {v.platform.model}
          </Link>
        )}
        <span className="spacer" />
        <Link className="btn sm" href={`/fitment/parts?m=${encodeURIComponent(isPlatform ? v.model : `${v.brand} ${v.model}`)}`}>
          Усі деталі {isPlatform ? "платформи" : "моделі"} з продажами
        </Link>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}

      <div className="panel">
        <div className="small muted" style={{ marginBottom: 6 }}>
          Фото моделі (загальний вигляд, табличка з номером двигуна)
        </div>
        <FitmentPhotos ids={v.photos.map((x) => x.id)} vehicleId={v.id} readOnly={!canEdit} />
      </div>

      <div className="panel">
        <div className="toolbar" style={{ marginBottom: 6 }}>
          <b>Наші товари на {isPlatform ? "цю платформу" : "цю модель"} за вузлами ({fitProducts.length})</b>
          {v.platform && <span className="small muted">разом з товарами платформи {v.platform.model}</span>}
          <span className="spacer" />
          {canEdit && (
            <Link className="btn sm" href="/fitment/detect">
              + Знайти в назвах товарів
            </Link>
          )}
        </div>
        {!fitProducts.length && (
          <div className="small muted">
            Ще немає прив&apos;язаних товарів. Відкрийте «Знайти в назвах товарів» — Склад запропонує товари, в назві чи описі яких є ця модель.
          </div>
        )}
        {systemsOrdered.map((sys) => (
          <details key={sys} open style={{ marginBottom: 6 }}>
            <summary>
              <b>{sys}</b> <span className="small muted">({bySystem.get(sys)!.length})</span>
            </summary>
            <table style={{ marginTop: 4 }}>
              <thead>
                <tr>
                  <th>Товар</th>
                  <th>Артикул</th>
                  <th>Ціна</th>
                  <th>Залишок</th>
                  <th title="Продано за 90 робочих днів">Продано</th>
                </tr>
              </thead>
              <tbody>
                {bySystem
                  .get(sys)!
                  .sort((a, b) => (sales.get(b.id)?.qty ?? 0) - (sales.get(a.id)?.qty ?? 0))
                  .map((fp) => (
                    <tr key={fp.id}>
                      <td className="small">
                        <Link href={`/products/${fp.id}`}>{ua(fp)}</Link>
                      </td>
                      <td className="small">{fp.sku ?? "—"}</td>
                      <td className="small">{fp.price}</td>
                      <td className="small" style={{ color: (stock.get(fp.id) ?? 0) > 0 ? undefined : "var(--danger, #c00)" }}>
                        {stock.get(fp.id) ?? 0}
                      </td>
                      <td className="small">{sales.get(fp.id)?.qty ?? 0}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>
        ))}
        {fitProducts.length > 0 && missingSystems.length > 0 && (
          <div className="small" style={{ marginTop: 6 }}>
            <b>Ще немає товарів:</b> {missingSystems.join(", ")} <span className="muted">— кандидати на дозакупівлю під цю модель</span>
          </div>
        )}
      </div>

      {isPlatform && (
        <div className="panel">
          <b>Моделі на цій платформі ({v.members.length})</b>
          <div className="small muted" style={{ margin: "4px 0 8px" }}>
            Деталі, додані тут, автоматично підходять усім цим моделям. Деталі, які відрізняються (вилка, колеса, пластик), додавайте в саму модель.
          </div>
          {v.members.map((m) => (
            <form key={m.id} action={canEdit ? detachFromPlatform : undefined} className="row" style={{ gap: 6, marginBottom: 4 }}>
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="back" value={`/fitment/${v.id}`} />
              <Link href={`/fitment/${m.id}`}>
                {m.brand} {m.model}
                {m.years ? ` (${m.years})` : ""}
              </Link>
              <span className="small muted">{m.kind}</span>
              {canEdit && <button className="btn sm">відв&apos;язати</button>}
            </form>
          ))}
          {canEdit && (
          <form action={attachToPlatform} className="row" style={{ marginTop: 8, alignItems: "flex-start" }}>
            <input type="hidden" name="platformId" value={v.id} />
            <select name="vehicleIds" multiple size={6} style={{ minWidth: 260 }}>
              {allVehicles
                .filter((o) => o.kind !== PLATFORM_KIND && o.platformId !== v.id)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.brand} {o.model}
                    {o.platformId ? " (інша платформа)" : ""}
                  </option>
                ))}
            </select>
            <div>
              <button className="btn">Додати вибрані моделі</button>
              <div className="small muted" style={{ marginTop: 4 }}>
                Ctrl/Shift — вибрати кілька
              </div>
            </div>
          </form>
          )}
        </div>
      )}

      {v.platform && (
        <div className="panel">
          <div className="toolbar" style={{ marginBottom: 6 }}>
            <b>
              Деталі платформи {v.platform.brand} {v.platform.model} ({v.platform.parts.length})
            </b>
            <span className="small muted">підходять і цій моделі</span>
            <span className="spacer" />
            <Link className="btn sm" href={`/fitment/${v.platform.id}`}>
              Відкрити платформу
            </Link>
          </div>
          <table>
            <tbody>
              {v.platform.parts.map((p) => (
                <tr key={p.id}>
                  <td className="small">
                    <b>{p.type}</b>
                  </td>
                  <td className="small">
                    {p.params ?? "—"}
                    {p.oem && <span className="muted"> · {p.oem}</span>}
                  </td>
                  <td className="small">
                    {p.product ? (
                      <Link href={`/products/${p.product.id}`}>
                        {ua(p.product)} {p.product.sku ? `(${p.product.sku})` : ""}
                      </Link>
                    ) : (
                      <span className="muted">товар не прив&apos;язано</span>
                    )}
                  </td>
                </tr>
              ))}
              {!v.platform.parts.length && (
                <tr>
                  <td className="muted small">У платформи ще немає деталей.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <datalist id="part-types">
        {PART_TYPES.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      {canEdit && (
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
      )}

      {v.parts.length === 0 && canEdit && <p className="muted">Деталей ще немає. Додайте першу вище — з фото, як у гілці Telegram.</p>}
      {v.parts.map((p) => {
        const also = p.paramsKey ? others.get(`${p.type}|${p.paramsKey}`) ?? [] : [];
        const q = [p.type.split(" ")[0], p.params].filter(Boolean).join(" ");
        return (
          <div key={p.id} className="panel">
            <div className="toolbar" style={{ marginBottom: 6 }}>
              <b>{p.type}</b>
              {p.params && <span>{p.params}</span>}
              {p.oem && <span className="badge">{p.oem}</span>}
              {p.verified && <span className="badge ok">перевірено</span>}
              <span className="spacer" />
              {canEdit && (
                <Link className="btn sm" href={`/fitment/search?q=${encodeURIComponent(q)}`} title="Знайти аналоги в постачальників і в нашому каталозі">
                  Де купити дешевше
                </Link>
              )}
            </div>
            {p.note && <div className="small">{p.note}</div>}
            <div className="small" style={{ margin: "4px 0" }}>
              Наш товар:{" "}
              {p.product ? (
                <Link href={`/products/${p.product.id}`}>
                  {ua(p.product)} {p.product.sku ? `(${p.product.sku})` : ""}
                </Link>
              ) : (
                <span className="muted">не прив&apos;язано</span>
              )}
              {also.length > 0 && (
                <>
                  {" · "}така сама в: <b>{also.join(", ")}</b>
                </>
              )}
            </div>
            <FitmentPhotos ids={p.photos.map((x) => x.id)} partId={p.id} readOnly={!canEdit} />
            {canEdit && (
            <details style={{ marginTop: 8 }}>
              <summary className="small">Змінити · підходить ще до іншої моделі · видалити</summary>
              <form action={updatePart} className="row" style={{ gap: 6, marginTop: 8 }}>
                <input type="hidden" name="id" value={p.id} />
                <input name="type" list="part-types" defaultValue={p.type} style={{ width: 170 }} />
                <input name="params" defaultValue={p.params ?? ""} placeholder="параметри" style={{ width: 200 }} />
                <input name="oem" defaultValue={p.oem ?? ""} placeholder="маркування" style={{ width: 130 }} />
                <input name="note" defaultValue={p.note ?? ""} placeholder="примітка: де купив, ціна, відмінності" style={{ width: 240 }} />
                <input name="product" placeholder={p.product ? "«-» відв'язати товар" : "артикул нашого товару"} style={{ width: 160 }} />
                <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <input type="checkbox" name="verified" defaultChecked={p.verified} /> перевірено
                </label>
                <button className="btn sm">Зберегти</button>
              </form>
              <form action={copyPartToVehicle} className="row" style={{ gap: 6, marginTop: 8 }}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="back" value={`/fitment/${v.id}`} />
                <select name="vehicleId" defaultValue="">
                  <option value="" disabled>
                    підходить також до моделі…
                  </option>
                  {allVehicles.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.brand} {o.model}
                    </option>
                  ))}
                </select>
                <button className="btn sm">Додати до цієї моделі</button>
              </form>
              <form action={deletePart} style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={p.id} />
                <button className="btn sm danger">Видалити деталь</button>
              </form>
            </details>
            )}
          </div>
        );
      })}

      {canEdit && (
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
          <label title="Інші написання й заводські коди через кому — за ними модель впізнається в назвах і описах товарів">
            Інші назви / коди
            <input name="aliases" defaultValue={v.aliases ?? ""} placeholder="LF200-10B, KP 200" style={{ width: 180 }} />
          </label>
          {!isPlatform && (
            <label>
              Платформа
              <select name="platformId" defaultValue={v.platformId ?? ""}>
                <option value="">—</option>
                {platforms.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.brand} {o.model}
                  </option>
                ))}
              </select>
            </label>
          )}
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
      )}
    </>
  );
}
