import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { cardgenConfigured, draftData, productContext } from "@/lib/cardgen";
import { applySelected, exportForClaude, generateSelected, importDrafts, skipDraft } from "./actions";
import CopyBox from "@/components/CopyBox";
import HtmlField from "@/components/HtmlField";

export const maxDuration = 300;

type SP = Promise<{ q?: string; cat?: string; view?: string; msg?: string; all?: string; old?: string; ids?: string }>;

const len = (s: string, max: number) => (
  <span className="muted" style={{ color: s.length > max ? "var(--danger, #c0392b)" : undefined }}>
    {s.length}/{max}
  </span>
);

export default async function CardsPage({ searchParams }: { searchParams: SP }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const view = sp.view === "drafts" ? "drafts" : sp.view === "export" ? "export" : sp.view === "import" ? "import" : "pick";
  const q = (sp.q ?? "").trim().toLowerCase();
  const counts = await db.cardDraft.groupBy({ by: ["status"], _count: { _all: true } });
  const cnt = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;

  return (
    <>
      <h1>Генератор карток: назва, пошукові запити й опис</h1>
      {sp.msg && <div className="msg">{sp.msg}</div>}
      <p className="muted small">
        Формула назви: <b>[Деталь] [розмір] [бренд] на [вид техніки] [Марка Модель]</b>, напр. «Зірка задня 520×42 CHOHO на мотоцикл Musstang Challenge GT250».
        Кирилиця моделей (теккен, мустанг челендж…) — лише в прихованих пошукових запитах Prom. Береться тільки те, що є в назві, характеристиках і базі
        сумісності — розміри не вигадуються; чого бракує — видно в підказці. Застосування: «Склад» → SalesDrive, назва — одразу в Хорошоп (адреса
        сторінки не змінюється), на Prom — з наступним імпортом фіду. SEO title/опис не змінюються — їх будують шаблони Хорошопу й Prom з назви.
        Опис для сайту — у єдиному стилі: вступ, таблиця «Характеристики», «Підходить до» (за марками), «Як підібрати». У чернетці можна застосувати
        лише назву, лише опис або все разом.
      </p>
      {!cardgenConfigured() && (
        <div className="msg">
          Ключа ANTHROPIC_API_KEY у Vercel немає, тож безкоштовно так: виберіть товари → «Дані для Claude» → скопіюйте й надішліть Claude в
          розмові → його відповідь вставте у «Вставити чернетки» → перегляньте й застосуйте.
        </div>
      )}
      <div className="toolbar">
        <Link className={`btn sm${view === "pick" ? " primary" : ""}`} href="/products/cards">
          1. Вибрати товари
        </Link>
        <Link className={`btn sm${view === "drafts" ? " primary" : ""}`} href="/products/cards?view=drafts">
          2. Переглянути й застосувати ({cnt("draft")})
        </Link>
        <Link className={`btn sm${view === "import" ? " primary" : ""}`} href="/products/cards?view=import">
          Вставити чернетки від Claude
        </Link>
        <span className="muted small">
          застосовано: {cnt("applied")} · відкинуто: {cnt("skipped")}
        </span>
      </div>
      {view === "pick" ? (
        <Pick q={q} cat={sp.cat ?? ""} all={sp.all === "1"} oldDesc={sp.old === "1"} />
      ) : view === "export" ? (
        <Export ids={(sp.ids ?? "").split(",").map(Number).filter(Boolean)} />
      ) : view === "import" ? (
        <form action={importDrafts}>
          <p className="small muted">Вставте відповідь Claude — JSON-масив чернеток (можна разом з текстом навколо, зайве відкинеться).</p>
          <textarea name="json" rows={16} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} placeholder='[{"id": 47, "nameUa": "…", "descUa": "<p>…</p>", …}]' />
          <button className="btn primary">Додати чернетки</button>
        </form>
      ) : (
        <Drafts all={sp.all === "1"} />
      )}
    </>
  );
}

/** Опис уже в новому стилі (є заголовок розділу) */
const newStyle = (d: string | null) => /<h3>\s*(Характеристики|Подходит к|Підходить до)/i.test(d ?? "");

async function Pick({ q, cat, all, oldDesc }: { q: string; cat: string; all: boolean; oldDesc: boolean }) {
  const since = new Date(Date.now() - 365 * 864e5);
  const sold = await db.sdOrderLine.groupBy({
    by: ["productId"],
    where: { productId: { not: null }, order: { orderTime: { gte: since } } },
    _sum: { qty: true },
  });
  const soldMap = new Map(sold.map((s) => [s.productId as number, s._sum.qty ?? 0]));
  const [products, drafts, cats] = await Promise.all([
    db.product.findMany({
      where: {
        deletedAt: null,
        baseProductId: null,
        sdId: { not: null },
        ...(q ? { search: { contains: q } } : {}),
        ...(cat ? { categoryName: cat } : {}),
      },
      select: { id: true, name: true, nameTranslate: true, categoryName: true, description: true },
    }),
    db.cardDraft.findMany({ select: { productId: true, status: true } }),
    db.product.groupBy({ by: ["categoryName"], where: { deletedAt: null, baseProductId: null }, _count: { _all: true }, orderBy: { categoryName: "asc" } }),
  ]);
  const dmap = new Map(drafts.map((d) => [d.productId, d.status]));
  const rows = products
    .map((p) => ({ ...p, sold: soldMap.get(p.id) ?? 0, st: dmap.get(p.id) }))
    .filter((p) => all || !p.st)
    .filter((p) => !oldDesc || !newStyle(p.description))
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 100);
  return (
    <>
      <form className="toolbar" method="get">
        <input name="q" defaultValue={q} placeholder="пошук: зірка, колодки, lifan…" style={{ width: 260 }} />
        <select name="cat" defaultValue={cat}>
          <option value="">усі категорії</option>
          {cats
            .filter((c) => c.categoryName)
            .map((c) => (
              <option key={c.categoryName} value={c.categoryName!}>
                {c.categoryName} ({c._count._all})
              </option>
            ))}
        </select>
        <label className="small">
          <input type="checkbox" name="all" value="1" defaultChecked={all} /> показати й ті, що вже мають чернетку
        </label>
        <label className="small">
          <input type="checkbox" name="old" value="1" defaultChecked={oldDesc} /> лише зі старим описом
        </label>
        <button className="btn sm">Показати</button>
      </form>
      <form action={generateSelected}>
        <input type="hidden" name="q" value={new URLSearchParams({ ...(q ? { q } : {}), ...(cat ? { cat } : {}) }).toString()} />
        <p className="small muted">Відсортовано за продажами за рік. Вибрано за замовчуванням перші 10. Не більше 10 за раз (1–3 хв: разом з описом відповідь довша).</p>
        <table className="small">
          <thead>
            <tr>
              <th></th>
              <th>Товар (зараз)</th>
              <th>Категорія</th>
              <th className="num">Продано за рік</th>
              <th>Опис</th>
              <th>Чернетка</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id}>
                <td>
                  <input type="checkbox" name="pid" value={p.id} defaultChecked={i < 10 && !p.st} />
                </td>
                <td>
                  <Link href={`/products/${p.id}`}>{p.nameTranslate || p.name}</Link>
                </td>
                <td className="muted">{p.categoryName}</td>
                <td className="num">{p.sold || "—"}</td>
                <td className="muted">{newStyle(p.description) ? "новий" : p.description ? "старий" : "немає"}</td>
                <td className="muted">{p.st === "applied" ? "застосовано" : p.st === "draft" ? "є чернетка" : p.st === "skipped" ? "відкинуто" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary">Згенерувати для вибраних</button>
          <button className="btn" formAction={exportForClaude} title="Без ключа API: дані товарів, щоб надіслати Claude в розмові">
            Дані для Claude (безкоштовно)
          </button>
        </div>
      </form>
    </>
  );
}

async function Drafts({ all }: { all: boolean }) {
  const drafts = await db.cardDraft.findMany({
    where: all ? {} : { status: "draft" },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  const ps = await db.product.findMany({
    where: { id: { in: drafts.map((d) => d.productId) } },
    select: { id: true, name: true, nameTranslate: true, keywords: true, keywordsUa: true, descriptionTranslate: true, description: true },
  });
  type PP = { name: string; nameTranslate: string | null; description: string | null; descriptionTranslate: string | null };
  const pm = new Map<number, PP>(ps.map((p: PP & { id: number }) => [p.id, p]));
  if (!drafts.length)
    return (
      <p className="muted">
        Чернеток немає. <Link href="/products/cards">Виберіть товари</Link> і згенеруйте.{" "}
        {!all && <Link href="/products/cards?view=drafts&all=1">Показати застосовані</Link>}
      </p>
    );
  return (
    <form action={applySelected}>
      <p className="small muted">
        Поправте, якщо треба, зніміть галочку з тих, що не підходять, і натисніть «Застосувати вибрані». Червоне число — задовго.{" "}
        {!all ? <Link href="/products/cards?view=drafts&all=1">показати й застосовані</Link> : <Link href="/products/cards?view=drafts">лише нові</Link>}
      </p>
      {drafts.map((dr) => {
        const d = draftData(dr.data);
        const p = pm.get(dr.productId);
        const id = dr.productId;
        return (
          <div key={dr.id} className="panel" style={{ marginBottom: 10 }}>
            <div className="toolbar" style={{ justifyContent: "space-between" }}>
              <label>
                <input type="checkbox" name="apply" value={id} defaultChecked={dr.status === "draft"} /> <b>Застосувати</b>{" "}
                {dr.status === "applied" && <span className="muted small">(застосовано {dr.appliedAt?.toLocaleDateString("uk-UA")})</span>}
              </label>
              <span>
                <Link className="small" href={`/products/${id}`}>
                  картка в «Складі»
                </Link>{" "}
                <button className="btn sm" formAction={skipDraft} name="id" value={id}>
                  Відкинути
                </button>
              </span>
            </div>
            <div className="small muted">Зараз: {p ? p.nameTranslate || p.name : "товар видалено"}</div>
            <div className="row small" style={{ gap: 14, margin: "4px 0" }}>
              <label>
                <input type="checkbox" name={`doName_${id}`} defaultChecked={Boolean(d.nameUa) && (!p || d.nameUa !== (p.nameTranslate || p.name))} /> застосувати назву
                й запити
              </label>
              <label>
                <input type="checkbox" name={`doDesc_${id}`} defaultChecked={Boolean(d.descUa || d.descRu)} disabled={!(d.descUa || d.descRu)} /> застосувати
                опис {!(d.descUa || d.descRu) && <span className="muted">(у чернетці немає — згенеруйте ще раз)</span>}
              </label>
            </div>
            {d.note && <div className="small" style={{ color: "var(--warn, #b7791f)" }}>💡 {d.note}</div>}
            {dr.error && <div className="small" style={{ color: "var(--danger, #c0392b)" }}>{dr.error}</div>}
            <div className="grid2">
              <label>
                Назва UA {len(d.nameUa, 110)}
                <input name={`nameUa_${id}`} defaultValue={d.nameUa} style={{ width: "100%" }} />
              </label>
              <label>
                Назва RU {len(d.nameRu, 110)}
                <input name={`nameRu_${id}`} defaultValue={d.nameRu} style={{ width: "100%" }} />
              </label>
              <label>
                Пошукові запити UA (Prom)
                <textarea name={`kwUa_${id}`} defaultValue={d.kwUa} rows={2} style={{ width: "100%" }} />
              </label>
              <label>
                Пошукові запити RU (Prom)
                <textarea name={`kwRu_${id}`} defaultValue={d.kwRu} rows={2} style={{ width: "100%" }} />
              </label>
            </div>
            {(d.descUa || d.descRu) && (
              <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <div className="small muted" style={{ marginBottom: 4 }}>Опис UA (новий)</div>
                  <HtmlField name={`descUa_${id}`} defaultValue={d.descUa ?? ""} minHeight={200} />
                </div>
                <div>
                  <div className="small muted" style={{ marginBottom: 4 }}>Опис RU (новий)</div>
                  <HtmlField name={`descRu_${id}`} defaultValue={d.descRu ?? ""} minHeight={200} />
                </div>
              </div>
            )}
            {p && (d.descUa || d.descRu) && (
              <details style={{ marginTop: 6 }}>
                <summary className="small muted">Поточний опис (для порівняння)</summary>
                <div className="small html-editor" style={{ padding: 8, border: "1px dashed var(--line)", borderRadius: 6, marginTop: 4 }} dangerouslySetInnerHTML={{ __html: p.descriptionTranslate || p.description || "<i>порожньо</i>" }} />
              </details>
            )}
          </div>
        );
      })}
      <button className="btn primary">Застосувати вибрані</button>
    </form>
  );
}

async function Export({ ids }: { ids: number[] }) {
  if (!ids.length) return <p className="muted">Не вибрано товарів.</p>;
  const ctx = await productContext(ids);
  const text = `Згенеруй картки (назва, запити й опис для сайту) для цих товарів Crane-Moto за правилами генератора. Відповідь — JSON-масив чернеток.\n\n${JSON.stringify(ctx)}`;
  return (
    <>
      <p className="small">
        Товарів: <b>{ctx.length}</b>. Скопіюйте й надішліть Claude в розмові. Його відповідь вставте у{" "}
        <Link href="/products/cards?view=import">«Вставити чернетки від Claude»</Link>.
      </p>
      <CopyBox text={text} rows={12} />
    </>
  );
}
