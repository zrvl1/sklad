import Link from "next/link";
import { db } from "@/lib/db";
import { can, requirePerm } from "@/lib/auth";
import { PART_TYPES } from "@/lib/fitment";
import { modelsLine, partGroups } from "@/lib/fitmentGroups";
import { money } from "@/lib/util";
import { copyPartToVehicle } from "../actions";

export const dynamic = "force-dynamic";

type SP = Promise<{ m?: string; q?: string; type?: string; only?: string; sort?: string; cover?: string }>;

const ONLY = {
  "": "усі",
  shared: "спільні для 2+ моделей",
  need: "треба дозамовити",
  zero: "наш товар є, залишок 0",
  nostock: "ще немає нашого товару",
} as const;
const SORTS = { models: "Більше моделей", qty: "Більше продано", profit: "Більше прибутку", need: "Дозамовити, грн", type: "Тип і параметри" } as const;

// Пошук деталі за моделлю / двигуном / параметрами: одна деталь — усі моделі, продажі, залишок і скільки докупити (ящиками чи імпортом)
export default async function PartsSearchPage({ searchParams }: { searchParams: SP }) {
  const user = await requirePerm("fitment.view");
  const canEdit = can(user, "products.edit");
  const sp = await searchParams;
  const m = sp.m?.trim() ?? "";
  const q = sp.q?.trim() ?? "";
  const only = sp.only && sp.only in ONLY ? sp.only : "";
  const sort = sp.sort && sp.sort in SORTS ? sp.sort : "models";
  const cover = Math.min(Math.max(Number(sp.cover) || 90, 7), 365);
  const showCost = can(user, "costs");

  const { list, days, matchedModels } = await partGroups({ m, q, type: sp.type, only, sort, cover });
  const allVehicles = await db.vehicleModel.findMany({ select: { id: true, brand: true, model: true }, orderBy: [{ brand: "asc" }, { model: "asc" }] });

  const qs = new URLSearchParams(Object.entries({ m, q, type: sp.type ?? "", only, sort, cover: String(cover) }).filter(([, v]) => v)).toString();
  const totalNeed = list.reduce((s, g) => s + g.needSum, 0);
  const totalNeedQty = list.reduce((s, g) => s + g.needQty, 0);

  return (
    <>
      <div className="toolbar">
        <Link href="/fitment">← Моделі</Link>
        <h1 style={{ margin: 0 }}>Пошук деталі</h1>
        <span className="spacer" />
        {canEdit && showCost && (
          <a className="btn" href={`/api/report/fitment-parts?${qs}`}>
            CSV для закупки
          </a>
        )}
        {canEdit && (
          <Link className="btn" href="/fitment/search">
            Пошук у постачальників
          </Link>
        )}
      </div>
      <p className="small muted">
        Шукайте за моделлю або двигуном («KP200», «172FMM», «168F») — покаже і деталі її платформи. Або за параметрами («428 15», «D8TC», «3.00-18»). Однакові
        деталі (тип + параметри) з усіх моделей зведені в один рядок; продажі — за {days} робочих днів по всіх прив&apos;язаних товарах.
      </p>
      <form className="row" style={{ marginBottom: 8 }}>
        <input name="m" defaultValue={m} placeholder="Модель / двигун" style={{ width: 170 }} />
        <select name="type" defaultValue={sp.type ?? ""}>
          <option value="">усі типи</option>
          {PART_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <input name="q" defaultValue={q} placeholder="параметри або маркування" style={{ width: 190 }} />
        <select name="only" defaultValue={only}>
          {Object.entries(ONLY).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select name="sort" defaultValue={sort}>
          {Object.entries(SORTS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label className="small" style={{ display: "flex", gap: 4, alignItems: "center" }}>
          запас на
          <input name="cover" type="number" min={7} max={365} defaultValue={cover} style={{ width: 64 }} />
          дн.
        </label>
        <button className="btn primary">Знайти</button>
      </form>
      {m && (
        <div className="small" style={{ marginBottom: 8 }}>
          {matchedModels.length ? (
            <>
              Знайдено:{" "}
              {matchedModels.map((v, i) => (
                <span key={v.id}>
                  {i > 0 && ", "}
                  <Link href={`/fitment/${v.id}`}>
                    {v.brand} {v.model}
                  </Link>
                </span>
              ))}
            </>
          ) : (
            <span className="muted">Моделі чи двигуна «{m}» у базі ще немає.</span>
          )}
        </div>
      )}
      <div className="small" style={{ marginBottom: 8 }}>
        Деталей: <b>{list.length}</b>
        {totalNeedQty > 0 && (
          <>
            {" "}
            · щоб вистачило на {cover} дн., дозамовити <b>{totalNeedQty} шт</b>
            {showCost && (
              <>
                {" "}
                на <b>{money(totalNeed)} грн</b>
              </>
            )}
          </>
        )}
      </div>

      <table>
        <thead>
          <tr>
            <th>Деталь</th>
            <th>Підходить до</th>
            <th>Наш товар</th>
            <th style={{ textAlign: "right" }}>Продано</th>
            <th style={{ textAlign: "right" }}>Залишок</th>
            <th style={{ textAlign: "right" }}>Дозамовити на {cover} дн.</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((g) => {
            const realModels = g.models.filter((x) => !x.platform);
            const plats = g.models.filter((x) => x.platform);
            return (
              <tr key={g.key}>
                <td>
                  <b>{g.type}</b>
                  <div className="small">{g.params || <span className="muted">параметри не вказано</span>}</div>
                  {g.oem.length > 0 && <div className="small muted">{g.oem.join(", ")}</div>}
                  {g.verified > 0 && <span className="badge ok">перевірено</span>} {g.photos > 0 && <span className="badge">фото {g.photos}</span>}
                </td>
                <td className="small" style={{ maxWidth: 320 }}>
                  {plats.map((p) => (
                    <div key={p.id}>
                      <Link href={`/fitment/${p.id}`}>
                        <b>
                          {p.brand} {p.model}
                        </b>
                      </Link>{" "}
                      <span className="muted">(платформа)</span>
                    </div>
                  ))}
                  {realModels.map((x, j) => (
                    <span key={x.id}>
                      {j > 0 && ", "}
                      <Link href={`/fitment/${x.id}`}>
                        {x.brand} {x.model}
                      </Link>
                    </span>
                  ))}
                  {realModels.length > 1 && <div className="muted">моделей: {realModels.length}</div>}
                  <details>
                    <summary className="muted">назва картки</summary>
                    <div>{`${g.type} ${g.params} ${modelsLine(g.models)}`.trim()}</div>
                  </details>
                </td>
                <td className="small">
                  {g.products.length ? (
                    g.products.map((p) => (
                      <div key={p.id}>
                        <Link href={`/products/${p.id}`}>{p.label}</Link>
                        {p.sku && <span className="muted"> ({p.sku})</span>} · {money(p.price)} грн
                      </div>
                    ))
                  ) : (
                    <span className="muted">немає</span>
                  )}
                </td>
                <td style={{ textAlign: "right" }}>{g.qty || "—"}</td>
                <td style={{ textAlign: "right", color: g.products.length && g.stock <= 0 ? "#c0392b" : undefined }}>{g.products.length ? g.stock : "—"}</td>
                <td style={{ textAlign: "right" }}>
                  {g.needQty > 0 ? (
                    <>
                      <b>{g.needQty} шт</b>
                      {showCost && g.needSum > 0 && <div className="small muted">{money(g.needSum)} грн</div>}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  {canEdit && (
                  <>
                  <Link className="btn sm" href={`/fitment/search?q=${encodeURIComponent([g.type.split(" ")[0], g.params].filter(Boolean).join(" "))}`}>
                    Де дешевше
                  </Link>
                  <form action={copyPartToVehicle} style={{ marginTop: 6 }}>
                    <input type="hidden" name="id" value={g.firstId} />
                    <input type="hidden" name="back" value="/fitment/parts" />
                    <select name="vehicleId" defaultValue="" style={{ maxWidth: 150 }}>
                      <option value="" disabled>
                        + ще модель…
                      </option>
                      {allVehicles
                        .filter((o) => !g.models.some((x) => x.id === o.id))
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.brand} {o.model}
                          </option>
                        ))}
                    </select>
                    <button className="btn sm">OK</button>
                  </form>
                  </>
                  )}
                </td>
              </tr>
            );
          })}
          {!list.length && (
            <tr>
              <td colSpan={7} className="muted">
                Нічого не знайдено. {m ? "Перевірте, чи модель є в базі і чи в неї записані деталі." : "Спробуйте коротше: лише числа («428 15»)."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
