import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { getSetting, money } from "@/lib/util";
import { dropCfg, dropItems, inCats, supplierCats } from "@/lib/drop";
import { newDropKey, saveDrop } from "./actions";

export default async function DropPage({ searchParams }: { searchParams: Promise<{ msg?: string; q?: string }> }) {
  await requirePerm("settings");
  const sp = await searchParams;
  const [cfg, key, suppliers] = await Promise.all([
    dropCfg(),
    getSetting("dropFeedKey"),
    db.supplier.findMany({ where: { feedUrl: { not: null } }, select: { id: true, name: true, feedAt: true, feedPriceType: true, currency: true }, orderBy: { name: "asc" } }),
  ]);
  const supId = cfg.supplierId ?? suppliers.find((s) => /tata|тата/i.test(s.name))?.id ?? suppliers[0]?.id ?? null;
  const cats = supId ? await supplierCats(supId) : [];
  const items = await dropItems({ ...cfg, supplierId: supId });
  const url = key ? `${process.env.APP_URL || "https://sklad-tau.vercel.app"}/api/feed/drop?key=${key}` : null;
  const sup = suppliers.find((s) => s.id === supId);
  const q = (sp.q ?? "").toLowerCase();
  const shownCats = q ? cats.filter((c) => c.path.toLowerCase().includes(q)) : cats.filter((c) => c.depth <= 1 || inCats(c.path, cfg.cats));
  const sample = items.slice(0, 15);
  return (
    <>
      <p>
        <Link href="/settings">← Налаштування</Link>
      </p>
      <h1>Дроп-сайт (товари постачальника)</h1>
      {sp.msg && <div className="msg">{sp.msg}</div>}
      <p className="muted small">
        Окремий сайт на Horoshop (потім Prom) з товарами постачальника без власного складу: вибрані категорії з фіду → YML з вашими цінами й текстом про
        доставку та гарантію. Horoshop оновлює ціни й наявність сам за посиланням. Товари на Crane-Moto це не змінює.
      </p>

      <p>
        <Link className="btn sm" href="/settings/drop/sks">
          + Другий постачальник (SKS): {cfg.extra.supplierId ? `${cfg.extra.cats.length} категорій` : "вимкнено"}
        </Link>
      </p>
      <div className="stats">
        <div className="stat">
          Товарів у фіді дроп-сайту<b>{items.length}</b>
        </div>
        <div className="stat">
          Вибрано категорій<b>{cfg.cats.length}</b>
        </div>
        <div className="stat">
          Постачальник<b>{sup?.name ?? "—"}</b>
        </div>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Посилання на YML</h2>
        {url ? <input readOnly style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} value={url} /> : <p className="muted">Ще не створено.</p>}
        <form action={newDropKey} style={{ marginTop: 8 }}>
          <button className={`btn sm${url ? "" : " primary"}`}>{url ? "Створити нове (старе перестане працювати)" : "Створити посилання"}</button>
        </form>
        <p className="small muted">
          Horoshop → Імпорт/експорт → Імпорт з YML за посиланням → вставити посилання, автооновлення раз на день (ціни, наявність). Посилання секретне.
        </p>
      </div>

      <form action={saveDrop} className="panel">
        <h2 style={{ marginTop: 0 }}>Ціни й тексти</h2>
        <div className="grid2">
          <label>
            Постачальник
            <select name="supplierId" defaultValue={supId ?? ""}>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.feedPriceType === "cost" ? "у фіді закупівля" : "у фіді РРЦ"}, {s.currency})
                </option>
              ))}
            </select>
          </label>
          <label>
            {sup?.feedPriceType === "cost" ? "Націнка до закупівлі, %" : "Надбавка до РРЦ, % (0…3: нижче РРЦ не можна)"}
            <input name="adjPct" defaultValue={cfg.adjPct} inputMode="decimal" />
          </label>
          <label>
            Округлення вгору, грн
            <input name="roundTo" defaultValue={cfg.roundTo} inputMode="numeric" />
          </label>
          <label>
            Не показувати дешевше, грн
            <input name="minPrice" defaultValue={cfg.minPrice} inputMode="decimal" />
          </label>
          <label>
            Назва магазину
            <input name="shopName" defaultValue={cfg.shopName} />
          </label>
          <label>
            Адреса сайту
            <input name="shopUrl" defaultValue={cfg.shopUrl} placeholder="https://…" />
          </label>
        </div>
        <label className="small">
          <input type="checkbox" name="onlyAvailable" defaultChecked={cfg.onlyAvailable} /> лише товари в наявності у постачальника
        </label>
        <label>
          Текст у кінці кожного опису (UA): доставка, графік відправок, гарантія — перевірте з умовами постачальника
          <textarea name="footerUa" rows={6} defaultValue={cfg.footerUa} style={{ width: "100%" }} />
        </label>
        <label>
          Те саме RU
          <textarea name="footerRu" rows={4} defaultValue={cfg.footerRu} style={{ width: "100%" }} />
        </label>
        <button className="btn primary">Зберегти</button>
      </form>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Категорії постачальника</h2>
        <form className="toolbar" method="get">
          <input name="q" defaultValue={sp.q ?? ""} placeholder="пошук категорії: мотоблок, генератор, сад…" style={{ width: 320 }} />
          <button className="btn sm">Знайти</button>
          {sp.q && (
            <Link className="btn sm" href="/settings/drop">
              Скинути
            </Link>
          )}
        </form>
        <form action={saveDrop}>
          <input type="hidden" name="catsForm" value="1" />
          {/* щоб не загубити інші налаштування при збереженні категорій */}
          <input type="hidden" name="supplierId" value={supId ?? ""} />
          <input type="hidden" name="adjPct" value={cfg.adjPct} />
          <input type="hidden" name="roundTo" value={cfg.roundTo} />
          <input type="hidden" name="minPrice" value={cfg.minPrice} />
          {cfg.onlyAvailable && <input type="hidden" name="onlyAvailable" value="on" />}
          <input type="hidden" name="shopName" value={cfg.shopName} />
          <input type="hidden" name="shopUrl" value={cfg.shopUrl} />
          <input type="hidden" name="footerUa" value={cfg.footerUa} />
          <input type="hidden" name="footerRu" value={cfg.footerRu} />
          {/* вибрані, яких зараз не видно у списку, — зберігаються */}
          {cfg.cats
            .filter((c) => !shownCats.some((x) => x.path === c))
            .map((c) => (
              <input key={c} type="hidden" name="cat" value={c} />
            ))}
          <table className="small">
            <thead>
              <tr>
                <th></th>
                <th>Категорія</th>
                <th className="num">Усього</th>
                <th className="num">В наявності</th>
              </tr>
            </thead>
            <tbody>
              {shownCats.map((c) => (
                <tr key={c.path}>
                  <td>
                    <input type="checkbox" name="cat" value={c.path} defaultChecked={cfg.cats.includes(c.path)} />
                  </td>
                  <td style={{ paddingLeft: 8 + c.depth * 16 }}>
                    {inCats(c.path, cfg.cats) && !cfg.cats.includes(c.path) ? "✓ " : ""}
                    {c.path.split(" › ").pop()}
                  </td>
                  <td className="num">{c.total}</td>
                  <td className="num">{c.avail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">
            Галочка на категорії включає і всі її підкатегорії (позначені ✓). Показано 1–2 рівні й вибрані — для глибших користуйтеся пошуком.
          </p>
          <button className="btn primary">Зберегти категорії</button>
        </form>
      </div>

      {sample.length > 0 && (
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Приклад цін ({items.length} товарів)</h2>
          <table className="small">
            <thead>
              <tr>
                <th>Товар</th>
                <th>Категорія</th>
                <th className="num">У фіді</th>
                <th className="num">На сайті</th>
              </tr>
            </thead>
            <tbody>
              {sample.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td className="muted">{i.category?.split(" › ").pop()}</td>
                  <td className="num">
                    {i.price} {i.currency}
                  </td>
                  <td className="num">
                    <b>{money(i.sale ?? 0)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
