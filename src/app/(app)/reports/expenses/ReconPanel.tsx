import { money } from "@/lib/util";
import { RECON_ACCOUNTS, expectedFrom, markSaleSeen, movesBetween, recons } from "@/lib/recon";
import { saveRecon, undoRecon } from "./actions";

const fmtAt = (iso: string) =>
  new Date(iso).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Diff({ v }: { v: number }) {
  if (Math.abs(v) < 1) return <b style={{ color: "var(--ok)" }}>✓ сходиться</b>;
  return (
    <b style={{ color: v < 0 ? "var(--danger, #c0392b)" : "var(--warn, #b7791f)" }}>
      {v > 0 ? "+" : "−"}
      {money(Math.abs(v))} {v < 0 ? "(не вистачає)" : "(зайве)"}
    </b>
  );
}

/** «Звірка зараз»: фактичні залишки на рахунках проти очікуваних від попередньої звірки */
export default async function ReconPanel() {
  await markSaleSeen();
  const list = await recons();
  const last = list[list.length - 1];
  const now = new Date();
  const mv = last ? await movesBetween(new Date(last.at), now) : null;
  const exp = last && mv ? expectedFrom(last, mv) : null;

  return (
    <div className="panel" id="recon">
      <h2 style={{ marginTop: 0 }}>Звірка зараз</h2>
      <p className="muted small">
        Впишіть, скільки зараз на кожному рахунку. «Склад» порахує, скільки мало б бути від попередньої звірки: + гроші за посилки, які стали «Продаж» (за
        способом оплати: післяплата → NovaPay, Пром-оплата → картка, mono оплата → Моно), − витрати й особисте з цього рахунку, ± перекази. Записи враховуються
        за часом, коли їх внесли.
      </p>

      {/* Результат останньої звірки */}
      {last?.expected && (
        <div style={{ marginBottom: 12 }}>
          <div className="small">
            Остання звірка: <b>{fmtAt(last.at)}</b> · {last.by}
          </div>
          <table className="small">
            <thead>
              <tr>
                <th>Рахунок</th>
                <th className="num">Мало бути</th>
                <th className="num">Було фактично</th>
                <th>Різниця</th>
              </tr>
            </thead>
            <tbody>
              {RECON_ACCOUNTS.map((a) => {
                const e = last.expected?.[a.key] ?? 0;
                const f = last.actual[a.key] ?? 0;
                return (
                  <tr key={a.key}>
                    <td>{a.name}</td>
                    <td className="num">{money(e)}</td>
                    <td className="num">{money(f)}</td>
                    <td>
                      <Diff v={f - e} />
                    </td>
                  </tr>
                );
              })}
              {(() => {
                const e = RECON_ACCOUNTS.reduce((s, a) => s + (last.expected?.[a.key] ?? 0), 0) + (last.unassigned ?? 0);
                const f = RECON_ACCOUNTS.reduce((s, a) => s + (last.actual[a.key] ?? 0), 0);
                return (
                  <tr>
                    <td>
                      <b>Разом</b>
                      {last.unassigned ? <div className="muted">враховано без рахунку: {money(last.unassigned)}</div> : null}
                    </td>
                    <td className="num">
                      <b>{money(e)}</b>
                    </td>
                    <td className="num">
                      <b>{money(f)}</b>
                    </td>
                    <td>
                      <Diff v={f - e} />
                    </td>
                  </tr>
                );
              })()}
            </tbody>
          </table>
          <p className="muted small">
            Невелика різниця на NovaPay або картці (1–3%) — це зазвичай комісії NovaPay/Prom. Більша — шукайте незаписану витрату, переказ або заявку без
            статусу «Продаж».
          </p>
        </div>
      )}

      <form action={saveRecon}>
        <table className="small">
          <thead>
            <tr>
              <th>Рахунок</th>
              {last && mv && exp && (
                <>
                  <th className="num">Було {fmtAt(last.at)}</th>
                  <th className="num">+ посилки</th>
                  <th className="num">− витрати / собі</th>
                  <th className="num">± перекази, дохід</th>
                  <th className="num">Мало б бути зараз</th>
                </>
              )}
              <th>Фактично зараз, грн</th>
            </tr>
          </thead>
          <tbody>
            {RECON_ACCOUNTS.map((a) => (
              <tr key={a.key}>
                <td>
                  {a.name}
                  {a.hint && <div className="muted">{a.hint}</div>}
                </td>
                {last && mv && exp && (
                  <>
                    <td className="num">{money(last.actual[a.key] ?? 0)}</td>
                    <td className="num">
                      {mv.received[a.key] ? (
                        <>
                          +{money(mv.received[a.key])} <span className="muted">({mv.receivedCount[a.key]})</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="num">{mv.out[a.key] ? `−${money(mv.out[a.key])}` : "—"}</td>
                    <td className="num">
                      {mv.inn[a.key] - mv.transferOut[a.key] ? `${mv.inn[a.key] - mv.transferOut[a.key] > 0 ? "+" : "−"}${money(Math.abs(mv.inn[a.key] - mv.transferOut[a.key]))}` : "—"}
                    </td>
                    <td className="num">
                      <b>{money(exp[a.key])}</b>
                    </td>
                  </>
                )}
                <td>
                  <input name={a.key} inputMode="decimal" placeholder="0,00" style={{ width: 120 }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {mv && (mv.unassigned || mv.receivedUnknown) ? (
          <p className="small muted">
            {mv.unassigned ? <>Без рахунку (оплати постачальникам, приходи, витрати без рахунку): {money(mv.unassigned)}. </> : null}
            {mv.receivedUnknown ? <>Продано без способу оплати в SalesDrive: {money(mv.receivedUnknown)} — вкажіть спосіб оплати в заявці.</> : null}
          </p>
        ) : null}
        <button className="btn primary">{last ? "Звірити" : "Зберегти як стартову точку"}</button>{" "}
        <span className="muted small">
          Перед звіркою «Склад» оновлює статуси заявок із SalesDrive. Рахунок можна не вписувати — тоді для нього лишиться очікувана сума.
        </span>
      </form>
      {last && (
        <form action={undoRecon} style={{ marginTop: 8 }}>
          <button className="btn sm">Видалити останню звірку ({fmtAt(last.at)})</button>
        </form>
      )}
    </div>
  );
}
