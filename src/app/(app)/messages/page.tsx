import Link from "next/link";
import { Suspense } from "react";
import OrderList, { type ListRow } from "./OrderList";
import Retry from "./Retry";
import { can, requirePerm } from "@/lib/auth";
import { db } from "@/lib/db";
import { cachedStatuses, fetchOrderLive, fetchOrdersByStatusLive, fetchStatuses, fieldOptions, normTtn } from "@/lib/orders";
import { fill, listStatusIds, loadShop, loadTemplates, parseOrder, suggestTemplate } from "@/lib/messages";
import { saveListStatuses } from "./settings/actions";
import MessageCards from "./MessageCards";

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ order?: string; debug?: string }> }) {
  const user = await requirePerm("picking");
  const sp = await searchParams;
  const q = (sp.order ?? "").trim();
  let orderId: number | null = null;
  let error: string | null = null;
  if (q) {
    if (/^\d{1,9}$/.test(q)) orderId = Number(q);
    else {
      const t = await db.orderTtn.findUnique({ where: { ttn: normTtn(q) } });
      if (t) orderId = t.orderId;
      else error = `Не знайшов заявку за «${q}». Вкажіть номер заявки SalesDrive або ТТН.`;
    }
  }
  let cards: { key: string; title: string; text: string }[] = [];
  let info: ReturnType<typeof parseOrder> | null = null;
  let keys: string[] = [];
  if (orderId) {
    try {
      const raw = await fetchOrderLive(orderId, true);
      if (!raw) error = `Заявку №${orderId} не знайдено в SalesDrive`;
      else {
        keys = Object.keys(raw);
        info = parseOrder(raw, await fieldOptions());
        const [tpls, shop] = await Promise.all([loadTemplates(), loadShop()]);
        cards = tpls.map((t) => ({ key: t.key, title: t.title, text: fill(t.text, info!, shop) }));
      }
    } catch (e) {
      error = `SalesDrive: ${e instanceof Error ? e.message : e}`;
    }
  }

  // список заявок у вибраних статусах — наживо з SalesDrive (лише коли не відкрита конкретна заявка)
  let statuses = await cachedStatuses();
  if (!statuses.length) {
    try {
      statuses = await fetchStatuses();
    } catch {}
  }
  const listIds = await listStatusIds(statuses);
  const stName = (id: number) => statuses.find((s) => s.id === id)?.name ?? `статус ${id}`;
  const suggested = info ? suggestTemplate(info) : null;

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Повідомлення клієнту</h1>
        <span className="spacer" />
        {can(user, "settings") && (
          <Link className="btn sm" href="/messages/settings">
            ✎ Шаблони й контакти
          </Link>
        )}
      </div>
      <p className="muted small">
        Введіть номер заявки або відскануйте ТТН — шаблони заповняться даними заявки. «Копіювати й відкрити Viber/Telegram» скопіює текст і відкриє чат
        клієнта: залишиться вставити (Ctrl+V) і надіслати. Дані клієнта беруться з SalesDrive і в додатку не зберігаються.
      </p>
      <form className="panel toolbar">
        <input name="order" defaultValue={q} placeholder="№ заявки або ТТН" autoFocus style={{ minWidth: 240 }} />
        <button className="btn primary">Заповнити</button>
      </form>
      {error && <div className="msg err">{error}</div>}
      {q && (
        <p>
          <Link href="/messages">← До списку заявок</Link>
        </p>
      )}
      {!q && (
        <div className="panel">
          <div className="toolbar" style={{ marginTop: 0, flexWrap: "wrap" }}>
            <b>Заявки: {listIds.map(stName).join(", ") || "статус не вибрано"}</b>
            <span className="small muted">— оновлюються з SalesDrive при кожному відкритті сторінки; клік по заявці одразу відкриває шаблони</span>
            <span className="spacer" />
            {can(user, "settings") && statuses.length > 0 && (
              <form action={saveListStatuses} className="toolbar" style={{ margin: 0 }}>
                <select name="st" multiple defaultValue={listIds.map(String)} size={4} style={{ minWidth: 200 }} title="Ctrl+клік — кілька статусів (до 3)">
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button className="btn sm">Показувати ці статуси</button>
              </form>
            )}
          </div>
          <Suspense fallback={<p className="muted">Завантажую заявки з SalesDrive…</p>}>
            <LiveList statusIds={listIds} />
          </Suspense>
        </div>
      )}
      {info && (
        <>
          <div className="panel">
            <b>
              Заявка №{info.id}
              {info.extId && info.extId !== String(info.id) ? ` (замовлення ${info.extId})` : ""} · {info.name || "без імені"}
            </b>{" "}
            · {info.phone || "немає телефону"} · {info.delivery}
            {info.ttn ? ` · ТТН ${info.ttn}` : ""}
            {sp.debug && (
              <div className="small muted">
                Поля заявки: {keys.join(", ")}
                <br />
                Довідники: {JSON.stringify(await fieldOptions()).slice(0, 600)}
              </div>
            )}
          </div>
          <MessageCards cards={cards} phone={info.phone} suggested={suggested} />
        </>
      )}
    </>
  );
}

/** Список заявок вантажиться окремо (сторінка відкривається одразу), шаблони для кожної заявки готуються тут же — відкриваються без нового запиту */
async function LiveList({ statusIds }: { statusIds: number[] }) {
  if (!statusIds.length) return <p className="muted">Виберіть статус, заявки якого показувати.</p>;
  let rows: ListRow[] = [];
  try {
    const [raw, opts, tpls, shop] = await Promise.all([fetchOrdersByStatusLive(statusIds, true), fieldOptions(), loadTemplates(), loadShop()]);
    rows = raw
      .map((o) => parseOrder(o, opts))
      .sort((a, b) => b.time.localeCompare(a.time))
      .map((info) => ({
        id: info.id,
        extId: info.extId,
        time: info.time,
        name: info.name,
        phone: info.phone,
        total: info.total,
        payment: info.payment,
        cod: info.cod,
        delivery: info.delivery,
        ttn: info.ttn,
        site: info.site,
        cards: tpls.map((t) => ({ key: t.key, title: t.title, text: fill(t.text, info, shop) })),
        suggested: suggestTemplate(info),
      }));
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return (
      <div className="msg err">
        SalesDrive: {m} {/обмежив запити/.test(m) && <Retry seconds={30} />}
      </div>
    );
  }
  if (!rows.length) return <p className="muted">Заявок у цьому статусі немає.</p>;
  return (
    <>
      <div className="small muted" style={{ marginBottom: 6 }}>
        Заявок: {rows.length}
      </div>
      <OrderList rows={rows} />
    </>
  );
}
