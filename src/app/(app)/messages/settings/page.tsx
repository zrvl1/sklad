import Link from "next/link";
import { requirePerm } from "@/lib/auth";
import { SHOP_FIELDS, loadShop, loadTemplates } from "@/lib/messages";
import { saveMsgSettings } from "./actions";
import crypto from "node:crypto";
import { getSetting, setSetting } from "@/lib/util";
import { headers } from "next/headers";
import { sdListUsed24h } from "@/lib/orders";

export default async function MsgSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  await requirePerm("settings");
  const sp = await searchParams;
  const [tpls, shop] = await Promise.all([loadTemplates(), loadShop()]);
  let whKey = await getSetting("sdWebhookKey");
  if (!whKey) {
    whKey = crypto.randomBytes(18).toString("base64url");
    await setSetting("sdWebhookKey", whKey);
  }
  const host = (await headers()).get("host") ?? "sklad-tau.vercel.app";
  const whUrl = `https://${host}/api/sd/webhook?key=${whKey}`;
  let last: { at?: string; keys?: string[]; orderKeys?: string[] } | null = null;
  try {
    last = JSON.parse((await getSetting("sdWebhookLast")) ?? "null");
  } catch {}
  const used = await sdListUsed24h();
  return (
    <>
      <p>
        <Link href="/messages">← Повідомлення клієнту</Link>
      </p>
      <h1>Шаблони повідомлень</h1>
      {sp.saved && <div className="msg ok">Збережено</div>}
      <div className="panel">
        <b>Вебхук SalesDrive — список заявок без затримок і без ліміту</b>
        <p className="small muted">
          SalesDrive дозволяє лише 1000 запитів списку заявок за 24 год (наших за добу: {used}). З вебхуком SalesDrive сам надсилає кожну нову чи змінену
          заявку в додаток — список «Повідомлення клієнту» оновлюється миттєво і не витрачає ліміт. SalesDrive → Налаштування → Інтеграції/API → Вебхуки →
          додати адресу нижче, події: нова заявка, зміна заявки, зміна статусу. Посилання секретне.
        </p>
        <input readOnly value={whUrl} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} />
        <div className="small" style={{ marginTop: 6 }}>
          {last?.at ? `Останній вебхук: ${new Date(last.at).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" })} · поля: ${(last.orderKeys ?? []).slice(0, 12).join(", ")}` : "Вебхуків ще не надходило."}
        </div>
      </div>
      <p className="muted small">
        Змінні заявки: {"{номер} (зовнішній номер замовлення, якщо є) {номер_заявки} {відправка} (сьогодні до 12:00 / сьогодні до 17:00 / завтра до 12:00 — за часом надсилання) {ім'я} {піб} {телефон} {товари} {назви} {сума} {оплата} {доставка} {ттн} {до_сплати} {відгук}"} (відгук — Prom для заявок з
        Prom, інакше Google). Контакти магазину: {SHOP_FIELDS.map((f) => `{${f.key}}`).join(" ")}. Щоб повернути стандартний текст — очистіть поле.
      </p>
      <form action={saveMsgSettings}>
        <div className="panel grid2">
          {SHOP_FIELDS.map((f) => (
            <label key={f.key}>
              {f.label} <span className="muted small">{`{${f.key}}`}</span>
              <input name={`s_${f.key}`} defaultValue={shop[f.key] ?? ""} placeholder={f.ph} />
            </label>
          ))}
        </div>
        {tpls.map((t) => (
          <div key={t.key} className="panel">
            <b>{t.title}</b>
            <textarea name={`t_${t.key}`} defaultValue={t.text} rows={Math.min(20, t.text.split("\n").length + 2)} style={{ width: "100%", marginTop: 6, fontFamily: "inherit" }} />
          </div>
        ))}
        <button className="btn primary">Зберегти</button>
      </form>
    </>
  );
}
