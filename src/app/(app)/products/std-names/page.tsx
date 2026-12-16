import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";
import { productPartType } from "@/lib/partParams";
import { STD_TYPES, buildStd, partBrand, type StdType } from "@/lib/stdNames";
import { applyStd } from "./actions";
import { verifiedFits } from "@/lib/fitsText";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

// Стандарт назв і описів для зірок і ланцюгів: «було → стане», галочки, застосувати порцією
export default async function StdNamesPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const type = (STD_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as StdType) : STD_TYPES[0];
  const show = sp.show ?? "changed"; // changed | all
  const q = (sp.q ?? "").trim().toLowerCase(); // фільтр за назвою/артикулом, напр. «SFR»
  const dAll = sp.dall === "1"; // відмітити опис у всіх рядках
  const vehicleBrands = new Set((await db.vehicleModel.findMany({ select: { brand: true }, distinct: ["brand"] })).map((v) => v.brand.toLowerCase()));
  const all = await db.product.findMany({
    where: { deletedAt: null, draft: false },
    select: { id: true, name: true, nameTranslate: true, partType: true, params: true, manufacturer: true, sku: true, baseProductId: true, description: true, descriptionTranslate: true },
    orderBy: { name: "asc" },
  });
  const counts: Record<string, number> = {};
  const mine = [];
  for (const p of all) {
    const t = productPartType(p);
    if (!(STD_TYPES as readonly string[]).includes(t)) continue;
    counts[t] = (counts[t] ?? 0) + 1;
    if (t !== type) continue;
    if (q && !`${p.nameTranslate ?? ""} ${p.name} ${p.sku ?? ""}`.toLowerCase().includes(q)) continue;
    mine.push(p);
  }
  const fitsMap = await verifiedFits(mine);
  const rows = [];
  for (const p of mine) {
    const fits = fitsMap.get(p.id) ?? null;
    const r = buildStd(type, { name: p.name, nameTranslate: p.nameTranslate, params: parseParams(p.params) }, partBrand(p.nameTranslate || p.name, p.manufacturer, vehicleBrands), fits);
    const oldUa = p.nameTranslate || p.name;
    const changed = r.ok && (r.nameUa !== oldUa || r.nameRu !== p.name);
    if (show === "changed" && !dAll && r.ok && !changed && !r.addParams.length) continue;
    const descLen = (p.descriptionTranslate || p.description || "").replace(/<[^>]+>/g, "").trim().length;
    rows.push({ p, r, oldUa, changed, descLen, nFits: (fits?.models.length ?? 0) + (fits?.engines.length ?? 0) });
  }
  const qs = (o: Record<string, string>) => {
    const u = new URLSearchParams({ type, show, ...(q ? { q: sp.q!.trim() } : {}), ...(dAll ? { dall: "1" } : {}), ...o });
    for (const [k, v] of [...u]) if (!v) u.delete(k);
    return `/products/std-names?${u}`;
  };
  const back = qs({});

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Стандарт назв: зірки й ланцюги</h1>
      </div>
      <p className="small muted">
        Формат: <b>Зірка передня 520-14T SFR моделі</b>, <b>Ланцюг привідний 428H-132L SFR GOLD посилений</b>. Розмір — з полів «Параметри», а де їх немає — з назви
        (тоді він додасться і в характеристики). Моделі й двигуни лишаються з поточної назви. Перевірте «стане», зніміть галочки з невдалих і застосовуйте
        порціями по 20–30: так видно, як Prom реагує на нові назви.
      </p>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.warn && <div className="msg warn">{sp.warn}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}
      <div className="toolbar">
        {STD_TYPES.map((t) => (
          <Link key={t} className={`btn sm ${t === type ? "primary" : ""}`} href={`/products/std-names?type=${encodeURIComponent(t)}&show=${show}`}>
            {t} ({counts[t] ?? 0})
          </Link>
        ))}
        <span className="spacer" />
        <form method="get" style={{ display: "flex", gap: 6 }}>
          <input type="hidden" name="type" value={type} />
          <input type="hidden" name="show" value={show} />
          {dAll && <input type="hidden" name="dall" value="1" />}
          <input name="q" defaultValue={sp.q ?? ""} placeholder="SFR, CM0272…" style={{ width: 140 }} />
          <button className="btn sm">Знайти</button>
        </form>
        <Link className="btn sm" href={qs({ show: show === "all" ? "changed" : "all" })}>
          {show === "all" ? "Лише ті, що зміняться" : "Показати всі"}
        </Link>
        <Link className="btn sm" href={qs({ dall: dAll ? "" : "1" })}>
          {dAll ? "Описи: лише короткі" : "Відмітити всі описи"}
        </Link>
      </div>
      <form action={applyStd}>
        <input type="hidden" name="back" value={back} />
        <table>
          <thead>
            <tr>
              <th title="Застосувати нову назву">Назва</th>
              <th title="Замінити опис стандартним (вступ, характеристики, підходить до, як підібрати)">Опис</th>
              <th>Було (UA)</th>
              <th>Стане (UA / RU)</th>
              <th>Довжина</th>
              <th>Додасться в характеристики</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, r, oldUa, changed, descLen, nFits }) => {
              const len = Math.max(r.nameUa.length, r.nameRu.length);
              return (
                <tr key={p.id}>
                  <td>{r.ok && changed ? <input type="checkbox" name="n" value={p.id} defaultChecked={len <= 110} /> : <span className="muted">—</span>}</td>
                  <td title={`Зараз опис: ${descLen} знаків`}>
                    {r.ok ? <input type="checkbox" name="d" value={p.id} defaultChecked={dAll || descLen < 80} /> : null}
                    <div className="small muted">{descLen}</div>
                  </td>
                  <td className="small">
                    <Link href={`/products/${p.id}`}>{oldUa}</Link>
                    <div className="muted">
                      {p.sku ?? ""}
                      {p.baseProductId ? " · картка" : ""}
                    </div>
                  </td>
                  <td className="small">
                    {r.ok ? (
                      <>
                        <b>{r.nameUa}</b>
                        <div className="muted">{r.nameRu}</div>
                        <details>
                          <summary className="muted">
                            опис ({nFits ? `підходить до: ${nFits} ✓ з бази` : "підходить до: з назви"})
                          </summary>
                          <div className="panel" style={{ maxWidth: 560 }} dangerouslySetInnerHTML={{ __html: r.descUa }} />
                        </details>
                      </>
                    ) : (
                      <span className="muted">{r.why}</span>
                    )}
                  </td>
                  <td className="small" style={{ color: len > 110 ? "#c00" : undefined }}>
                    {r.ok ? len : ""}
                  </td>
                  <td className="small">{r.addParams.map((x) => `${x.name}: ${x.value}`).join(", ") || <span className="muted">—</span>}</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted">
                  Немає товарів, у яких назва зміниться.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="toolbar" style={{ marginTop: 10 }}>
          <button className="btn primary">Застосувати вибране й відправити в SalesDrive</button>
          <span className="small muted">
            Опис за замовчуванням ставиться лише там, де він порожній або дуже короткий — готові описи не чіпаємо. Назви понад 110 знаків не відмічені.
          </span>
        </div>
      </form>
    </>
  );
}
