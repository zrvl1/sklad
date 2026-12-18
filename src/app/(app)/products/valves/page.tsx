import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { parseParams } from "@/lib/salesdrive";
import { productPartType } from "@/lib/partParams";
import { allCategories } from "@/lib/categories";
import { verifiedFits } from "@/lib/fitsText";
import { VALVE_TYPE, buildValve, parseValveName, sizesFromParams } from "@/lib/valves";
import { ValveRow } from "./ValveRow";
import { applyValveTexts, createValveDrafts } from "./actions";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

const disp = (v: string) => v.replace(".", ",");

// Клапани на мотоцикли: чернетки з фіду (розміри впуску й випуску окремо) + назви/описи для тих, що вже в базі
export default async function ValvesPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const scope = sp.scope === "all" ? "all" : "moto"; // moto — лише мототехніка; all — і мотоблоки/трактори
  const linked = new Set((await db.productCode.findMany({ where: { type: "supplier" }, select: { code: true } })).map((c) => c.code));
  const items = (
    await db.supplierItem.findMany({
      where: { name: { startsWith: "Клапан", mode: "insensitive" }, ...(scope === "moto" ? { category: { contains: "мото", mode: "insensitive" } } : {}) },
      include: { supplier: { select: { name: true } } },
      orderBy: [{ available: "desc" }, { name: "asc" }],
    })
  ).filter((i) => !linked.has(i.code) && !(i.article && linked.has(i.article)) && /^клапан(и|а|ы)?(?![\p{L}])/iu.test(i.name) && !/пелюстк|пелюстков|мотопомп|помп|зворотн|перепускн|редукц|сапун|вакуум/i.test(i.name) && !/мотоблок|трактор|генератор/i.test(scope === "moto" ? i.category ?? "" : ""));

  const cats = await allCategories();
  const all = await db.product.findMany({
    where: { deletedAt: null },
    select: { id: true, baseProductId: true, name: true, nameTranslate: true, partType: true, params: true, manufacturer: true, sku: true, draft: true, categoryName: true, price: true, images: true },
    orderBy: { name: "asc" },
  });
  const mine = all.filter((p) => productPartType(p) === VALVE_TYPE);
  // категорія за замовчуванням — та, де вже лежать клапани на мото
  const catCount = new Map<string, number>();
  for (const p of mine) {
    const path = cats.find((c) => c.name === p.categoryName)?.path ?? "";
    if (path && (scope === "all" || !/мотоблок|трактор|генератор/i.test(path))) catCount.set(path, (catCount.get(path) ?? 0) + 1);
  }
  const defCat = [...catCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  const fits = await verifiedFits(mine);

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Клапани: розміри, назви, описи</h1>
        <span className="spacer" />
        <Link className="btn sm" href={`/products/valves?scope=${scope === "moto" ? "all" : "moto"}`}>
          {scope === "moto" ? "Показати і мотоблоки/трактори" : "Лише мото"}
        </Link>
        <Link className="btn sm" href="/products/drafts">
          Чернетки
        </Link>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.warn && <div className="msg warn">{sp.warn}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}
      <details className="panel small" style={{ marginBottom: 10 }}>
        <summary>
          <b>Як міряти і як відрізнити впускний від випускного</b>
        </summary>
        <ul>
          <li>
            <b>Впускний — тарілка більша</b> (головна ознака). Випускний темніший від нагару, стоїть з боку глушника; впускний — з боку карбюратора. Іноді на тарілці вибито IN / EX.
          </li>
          <li>
            <b>Ø тарілки</b> — найширше місце головки клапана; <b>Ø стрижня</b> — посередині стрижня; <b>L</b> — повна довжина від торця стрижня до низу тарілки. Міряйте
            штангенциркулем, з точністю до 0,1 мм.
          </li>
          <li>
            У назві: <b>Ø</b> — тарілка, <b>d</b> — стрижень, <b>L</b> — довжина. Наприклад: «впуск Ø24 d5,5 L72». Порожні поля просто не пишуться — розміри не вигадуємо.
          </li>
        </ul>
      </details>

      <h2>З фіду постачальника — ще не в базі ({items.length})</h2>
      <p className="small muted">
        Розміри, які є в назві постачальника, вже підставлено. Решту доміряйте й впишіть. Відмітьте рядки → «Створити чернетки». Чернетка не йде в SalesDrive і на сайт: далі
        фото, ціна, прихід → «Опублікувати» в картці.
      </p>
      <form action={createValveDrafts}>
        <label className="small">
          Категорія для нових карток:{" "}
          <input name="category" list="valve-cats" defaultValue={defCat} style={{ width: 380 }} placeholder="Почніть вводити: Мото › Двигун › Клапани" />
          <datalist id="valve-cats">
            {cats.map((c) => (
              <option key={c.id} value={c.path} />
            ))}
          </datalist>
        </label>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>Постачальник</th>
                <th>Двигун</th>
                <th>Моделі</th>
                <th title="Діаметр тарілки впускного, мм">Ø тар. впуск</th>
                <th title="Діаметр стрижня впускного, мм">Ø стр. впуск</th>
                <th title="Довжина впускного, мм">L впуск</th>
                <th title="Діаметр тарілки випускного, мм">Ø тар. випуск</th>
                <th title="Діаметр стрижня випускного, мм">Ø стр. випуск</th>
                <th title="Довжина випускного, мм">L випуск</th>
                <th>шт</th>
                <th>Назва (UA / RU)</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <ValveRow
                  key={i.id}
                  id={i.id}
                  ckey={`${i.supplierId}:${i.code}`}
                  supplierName={i.name}
                  article={i.article ?? i.code}
                  price={`${i.price} ${i.currency}`}
                  available={i.available}
                  init={parseValveName(i.name)}
                />
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={12} className="muted">
                    Усі клапани з фіду вже в базі.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="toolbar" style={{ marginTop: 8 }}>
          <button className="btn primary">Створити чернетки з відмічених</button>
          <span className="small muted">Галочка активна, коли є двигун або модель і обидва діаметри тарілок.</span>
        </div>
      </form>

      <h2 style={{ marginTop: 24 }}>Уже в базі ({mine.length})</h2>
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
                      впуск {[z.inD && `Ø${disp(z.inD)}`, z.inS && `d${disp(z.inS)}`, z.inL && `L${disp(z.inL)}`].filter(Boolean).join(" ") || "—"}
                    </div>
                    <div>
                      випуск {[z.exD && `Ø${disp(z.exD)}`, z.exS && `d${disp(z.exS)}`, z.exL && `L${disp(z.exL)}`].filter(Boolean).join(" ") || "—"}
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
