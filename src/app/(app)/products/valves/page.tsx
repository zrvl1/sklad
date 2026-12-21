import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";
import { productPartType } from "@/lib/partParams";
import { verifiedFits } from "@/lib/fitsText";
import { VALVE_TYPE, buildValve, parseValveName, sizesFromParams } from "@/lib/valves";
import { applyValveTexts } from "./actions";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

const disp = (v: string) => v.replace(".", ",");

// Клапани: розміри впуску й випуску окремо (у картці товару) → назви, описи, ключові й характеристики для фільтрів
export default async function ValvesPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const all = await db.product.findMany({
    where: { deletedAt: null },
    select: { id: true, baseProductId: true, name: true, nameTranslate: true, partType: true, params: true, manufacturer: true, sku: true, draft: true, categoryName: true, price: true, images: true },
    orderBy: { name: "asc" },
  });
  const mine = all.filter((p) => productPartType(p) === VALVE_TYPE);
  const fits = await verifiedFits(mine);

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Клапани: розміри, назви, описи</h1>
        <span className="spacer" />
        <Link className="btn sm primary" href="/products/new">
          + Новий товар
        </Link>
        <Link className="btn sm" href="/products/drafts">
          Чернетки
        </Link>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.warn && <div className="msg warn">{sp.warn}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}
      <div className="panel small" style={{ marginBottom: 10 }}>
        <b>Як додати клапани:</b>
        <ol style={{ margin: "6px 0 0 18px" }}>
          <li>«+ Новий товар» — назва починається зі слова «Клапани…» (як вам зручно, далі виправимо), ціну й фото можна потім.</li>
          <li>У картці товару, блок «Розміри й сумісність» (тип «Клапани»): двигун і для впускного й випускного окремо — довжина, діаметр тарілки, діаметр стрижня, кількість у комплекті.</li>
          <li>Тут — відмітити товар і «Оновити вибрані»: назва UA/RU, опис і ключові складуться за розмірами, на сайт підуть і характеристики для фільтрів.</li>
        </ol>
        <p style={{ margin: "6px 0 0" }}>
          <b>Впускний — тарілка більша</b>; випускний темніший від нагару, стоїть з боку глушника. Міряйте штангенциркулем до 0,1 мм: тарілку — у найширшому місці, стрижень — посередині,
          довжину — від торця стрижня до низу тарілки. У назві розміри пишуться як «тарілка x стрижень x довжина», без символу діаметра.
        </p>
      </div>

      <h2>Клапани в базі ({mine.length})</h2>
      <p className="small muted">
        Розміри редагуються в картці товару (блок «Розміри й сумісність», тип «Клапани»). Тут — оновити назву, опис і ключові за розмірами та відправити на сайт (опубліковані:
        SalesDrive + Хорошоп з характеристиками для фільтрів).
      </p>
      <form action={applyValveTexts}>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Зараз</th>
              <th>Розміри</th>
              <th>Моделі для назви</th>
              <th>Стане</th>
            </tr>
          </thead>
          <tbody>
            {mine.map((p) => {
              const params = parseParams(p.params);
              const ua = p.nameTranslate || p.name;
              const guess = parseValveName(ua);
              const z = sizesFromParams(params, { models: guess.models, brand: p.manufacturer === "YBX" || p.manufacturer === "TTG" ? p.manufacturer : guess.brand, plus: guess.plus, engine: guess.engine });
              const b = buildValve(z, fits.get(p.id));
              return (
                <tr key={p.id}>
                  <td>
                    <input type="checkbox" name="p" value={p.id} disabled={!b.ok} />
                  </td>
                  <td className="small" style={{ maxWidth: 300 }}>
                    <Link href={`/products/${p.id}`}>{ua}</Link>
                    <div className="muted">
                      {p.sku ?? ""} {p.draft ? "· чернетка" : ""} {p.price ? `· ${p.price} грн` : "· без ціни"} {p.images && p.images !== "[]" ? "· фото ✓" : "· без фото"}
                    </div>
                  </td>
                  <td className="small">
                    {z.engine && <div>Двигун {z.engine}</div>}
                    <div>
                      впуск {[z.inD && `тарілка ${disp(z.inD)}`, z.inS && `стрижень ${disp(z.inS)}`, z.inL && `довжина ${disp(z.inL)}`].filter(Boolean).join(", ") || "—"}
                    </div>
                    <div>
                      випуск {[z.exD && `тарілка ${disp(z.exD)}`, z.exS && `стрижень ${disp(z.exS)}`, z.exL && `довжина ${disp(z.exL)}`].filter(Boolean).join(", ") || "—"}
                    </div>
                  </td>
                  <td>
                    <input name={`m${p.id}`} defaultValue={guess.models} style={{ width: 140 }} />
                  </td>
                  <td className="small" style={{ minWidth: 300 }}>
                    {b.ok ? (
                      <>
                        <b>{b.nameUa}</b>
                        <div className="muted">{b.nameRu}</div>
                        <details>
                          <summary className="muted">опис</summary>
                          <div className="panel" style={{ maxWidth: 560 }} dangerouslySetInnerHTML={{ __html: b.descUa }} />
                        </details>
                      </>
                    ) : (
                      <span className="muted">{b.why}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="toolbar" style={{ marginTop: 8 }}>
          <button className="btn primary">Оновити вибрані</button>
        </div>
      </form>
    </>
  );
}
