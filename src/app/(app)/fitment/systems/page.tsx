import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { SYSTEMS, guessSystem, loadSystemMap } from "@/lib/fitSystems";
import { saveSystems } from "./actions";

/** Категорія товару → вузол техніки (гальмівна система, двигун…) */
export default async function SystemsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const [cats, map] = await Promise.all([
    db.product.groupBy({ by: ["categoryName"], where: { deletedAt: null, baseProductId: null }, _count: { _all: true }, orderBy: { categoryName: "asc" } }),
    loadSystemMap(),
  ]);
  const list = cats.filter((c) => c.categoryName);
  const none = cats.find((c) => !c.categoryName)?._count._all ?? 0;

  return (
    <>
      <div className="toolbar">
        <Link href="/fitment">← Моделі</Link>
        <h1 style={{ margin: 0 }}>Вузли за категоріями</h1>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      <div className="panel small">
        За вузлом запчастини групуються на сторінці моделі (Гальмівна система, Двигун…), а згодом — у фільтрі на сайті. Вузол визначається за
        категорією товару; тут видно, що вибрано автоматично за назвою категорії, і можна змінити. Якщо категорія збірна (напр. «Запчастини»), вузол
        береться з назви самого товару.
        {none > 0 && <> Товарів без категорії: {none} — для них вузол визначається лише за назвою.</>}
      </div>
      <form action={saveSystems}>
        <table>
          <thead>
            <tr>
              <th>Категорія</th>
              <th>Товарів</th>
              <th>Вузол</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c, i) => {
              const auto = guessSystem(c.categoryName);
              const cur = map[c.categoryName!] ?? "";
              return (
                <tr key={c.categoryName}>
                  <td>
                    {c.categoryName}
                    <input type="hidden" name={`c_${i}`} value={c.categoryName!} />
                  </td>
                  <td className="small">{c._count._all}</td>
                  <td>
                    <select name={`s_${i}`} defaultValue={cur}>
                      <option value="">авто: {auto === "Інше" ? "за назвою товару" : auto}</option>
                      {SYSTEMS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <input type="hidden" name="n" value={list.length} />
        <button className="btn primary" style={{ marginTop: 10 }}>
          Зберегти
        </button>
      </form>
    </>
  );
}
