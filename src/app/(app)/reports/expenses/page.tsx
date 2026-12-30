import Link from "next/link";
import { db } from "@/lib/db";
import { MONEY_KINDS, type MoneyKind } from "@/lib/finance-consts";
import { ensureStockSnapshot, inflowsByAccount, monthSummary, stockSnapshot, stockValueNow } from "@/lib/finance";
import { dateInput, dateUa, money } from "@/lib/util";
import { deleteExpense, saveOpeningBalances } from "./actions";
import { cachedStatuses } from "@/lib/orders";
import { BAL_GROUPS, cashTotal, loadBalances, sumGroup, type BalGroup } from "@/lib/balances";
import MoneyForm from "./MoneyForm";
import ReconPanel from "./ReconPanel";
import { resyncOrdersYear } from "../sales/actions";

type SP = Promise<{ month?: string; kind?: string; msg?: string; err?: string }>;

// Гроші за місяць: прибуток, рух коштів, витрати, виведене власником
export default async function MoneyPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const now = new Date();
  const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : cur;
  const [y, m] = month.split("-").map(Number);
  const from = new Date(y, m - 1, 1);
  const to = new Date(y, m, 1);
  const prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}`;
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}`;
  const defKind = (sp.kind && sp.kind in MONEY_KINDS ? sp.kind : "expense") as MoneyKind;

  if (month === cur) await ensureStockSnapshot(now);
  const [stockStart, stockEndSnap, stockNow] = await Promise.all([stockSnapshot(month), stockSnapshot(next), month === cur ? stockValueNow() : null]);
  const stockEnd = stockNow ?? stockEndSnap;
  const [bal, balNext] = await Promise.all([loadBalances(month), loadBalances(next)]);
  // Передоплати сервісам (баланси Google Ads, Horoshop/SalesDrive наперед, SMS) — без Prom: поповнення Prom у прибутку не рахуються взагалі.
  // Витрата місяця = поповнення/оплати за місяць + (передоплачено на 1 число − передоплачено на 1 число наступного)
  const prepaid = (b: typeof bal) =>
    b ? b.rows.filter((r) => r.group === "services" && !/^prom/i.test(r.name)).reduce((x, r) => x + r.amount, 0) : null;
  const pStart = prepaid(bal);
  const pEnd = prepaid(balNext);
  const prepaidDelta = pStart !== null && pEnd !== null ? Math.round((pStart - pEnd) * 100) / 100 : null;
  // Відкриті заявки зараз (з синхронізованих SalesDrive): без дати продажу, створені за 45 днів
  const openOrders =
    month === cur
      ? await (async () => {
          const [g, st] = await Promise.all([
            db.sdOrder.groupBy({
              by: ["statusId"],
              where: { saleDate: null, orderTime: { gte: new Date(Date.now() - 45 * 864e5) } },
              _count: { _all: true },
              _sum: { amount: true },
            }),
            cachedStatuses(),
          ]);
          const name = new Map(st.map((x) => [x.id, x.name]));
          return g
            .map((r) => ({ name: name.get(r.statusId) ?? `статус ${r.statusId}`, n: r._count._all, sum: r._sum.amount ?? 0 }))
            .sort((a, b) => b.n - a.n);
        })()
      : [];
  const [rows, usedRaw, s, accRaw, inflows] = await Promise.all([
    db.expense.findMany({ where: { date: { gte: from, lt: to } }, orderBy: { date: "desc" }, include: { createdBy: { select: { name: true } } } }),
    db.expense.findMany({ distinct: ["kind", "category"], select: { kind: true, category: true } }),
    monthSummary(from, to),
    db.expense.findMany({ distinct: ["account"], where: { account: { not: null } }, select: { account: true } }),
    inflowsByAccount(from, to, month === cur),
  ]);
  const net = s.net - (prepaidDelta ?? 0);
  const accounts = accRaw.map((a) => a.account as string);
  const used: Record<string, string[]> = {};
  for (const u of usedRaw) (used[u.kind] ??= []).push(u.category);
  const byCat = new Map<string, number>();
  for (const r of rows.filter((r) => r.kind === "expense")) byCat.set(r.category, (byCat.get(r.category) ?? 0) + r.amount);
  const defDate = month === cur ? dateInput(now) : dateInput(new Date(y, m, 0));
  const red = (v: number) => (v < 0 ? { color: "var(--err)" } : undefined);

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>Гроші за місяць</h1>
        <span className="spacer" />
        <Link className="btn sm" href={`/reports/expenses?month=${prev}`}>
          ←
        </Link>
        <b>{from.toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}</b>
        <Link className="btn sm" href={`/reports/expenses?month=${next}`}>
          →
        </Link>
        <Link className="btn" href={`/reports/sales?from=${dateInput(from)}&to=${dateInput(new Date(y, m, 0))}`}>
          Продажі за місяць
        </Link>
      </div>
      {sp.msg && <div className="msg ok">{sp.msg}</div>}
      {sp.err && <div className="msg err">{sp.err}</div>}

      <div className="grid2">
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Прибуток</h2>
          <table className="small">
            <tbody>
              <tr>
                <td>Продажі ({s.sales} заявок)</td>
                <td className="num">{money(s.revenue)}</td>
              </tr>
              <tr>
                <td>− Собівартість проданого</td>
                <td className="num">{money(s.cogs)}</td>
              </tr>
              {s.commission > 0 && (
                <tr>
                  <td>− Комісія Prom</td>
                  <td className="num">{money(s.commission)}</td>
                </tr>
              )}
              <tr>
                <td>
                  <b>= Валовий прибуток</b>
                </td>
                <td className="num">
                  <b>{money(s.gross)}</b>
                </td>
              </tr>
              {s.income > 0 && (
                <tr>
                  <td>+ Інші доходи</td>
                  <td className="num">{money(s.income)}</td>
                </tr>
              )}
              <tr>
                <td>
                  − Витрати бізнесу
                  {s.prosale > 0 && <div className="small muted">без поповнень Prom {money(s.prosale)}: комісія Prom уже віднята вище по кожному замовленню</div>}
                </td>
                <td className="num">{money(s.expense)}</td>
              </tr>
              <tr>
                <td>
                  {prepaidDelta === null ? "± Передоплати сервісам" : prepaidDelta >= 0 ? "− Витрачено з передоплат сервісам" : "+ Оплачено наперед (витрата наступних місяців)"}
                  <div className="small muted">
                    {prepaidDelta === null
                      ? "Уточниться, коли внесете залишки на 1 число наступного місяця: баланси Google Ads, SMS, оплачене наперед Horoshop / SalesDrive."
                      : `Баланси Google Ads, SMS, оплачене наперед Horoshop / SalesDrive: на 1 число ${money(pStart!)} → на 1 число наступного ${money(pEnd!)}. Поповнення — це ще не витрата, витрата — те, що реально використано за місяць.`}
                  </div>
                </td>
                <td className="num">{prepaidDelta === null ? "—" : money(Math.abs(prepaidDelta))}</td>
              </tr>
              <tr>
                <td>
                  <b>= Чистий прибуток</b>
                </td>
                <td className="num">
                  <b style={red(net)}>{money(net)}</b>
                </td>
              </tr>
              <tr>
                <td className="muted">Виведено собі / особисте</td>
                <td className="num muted">{money(s.owner)}</td>
              </tr>
              <tr>
                <td>Лишилось у бізнесі з прибутку</td>
                <td className="num" style={red(net - s.owner)}>
                  {money(net - s.owner)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="muted small" style={{ marginBottom: 0 }}>
            Прибуток — з проданого товару. Закупівля — не витрата, а товар на складі: витратою він стає, коли продається.
          </p>
        </div>

        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Рух грошей</h2>
          <table className="small">
            <tbody>
              <tr>
                <td>+ Продажі</td>
                <td className="num">{money(s.revenue)}</td>
              </tr>
              {s.income > 0 && (
                <tr>
                  <td>+ Інші доходи</td>
                  <td className="num">{money(s.income)}</td>
                </tr>
              )}
              {s.invest > 0 && (
                <tr>
                  <td>+ Вклав власні</td>
                  <td className="num">{money(s.invest)}</td>
                </tr>
              )}
              <tr>
                <td>
                  − Оплата товару ({s.receiptsCounted} з {s.receipts} <Link href="/receipts">приходів</Link>
                  {s.supplierPaid > 0 ? ` + оплати постачальникам ${money(s.supplierPaid)}` : ""})
                  <div className="small muted">без приходів «оплачено раніше» і в борг постачальнику</div>
                </td>
                <td className="num">{money(s.purchases)}</td>
              </tr>
              {s.cashProm > 0 && (
                <tr>
                  <td>
                    − {s.prosale > 0 ? "Prom: поповнення балансу (з нього списується комісія)" : "Комісія Prom"}
                  </td>
                  <td className="num">{money(s.cashProm)}</td>
                </tr>
              )}
              <tr>
                <td>− Витрати бізнесу</td>
                <td className="num">{money(s.expense)}</td>
              </tr>
              <tr>
                <td>− Виведено собі / особисте</td>
                <td className="num">{money(s.owner)}</td>
              </tr>
              <tr>
                <td>
                  <b>= Різниця за місяць</b>
                </td>
                <td className="num">
                  <b style={red(s.cashNet)}>{money(s.cashNet)}</b>
                </td>
              </tr>
            </tbody>
          </table>
          <p className="muted small" style={{ marginBottom: 0 }}>
            Скільки грошей прийшло і пішло. Мінус при плюсовому прибутку — нормально, якщо гроші вкладено в товар (закупівлі).
          </p>
        </div>
      </div>

      <div className="panel small">
        <b>Склад за собівартістю:</b> на 1 число — {stockStart ? <b>{money(stockStart.value)}</b> : <span className="muted">не знято</span>}
        {" · "}
        {month === cur ? "зараз" : "на кінець місяця"} — {stockEnd ? <b>{money(stockEnd.value)}</b> : <span className="muted">не знято</span>}
        {stockStart && stockEnd && (
          <>
            {" · "}зміна{" "}
            <b style={red(stockEnd.value - stockStart.value)}>
              {stockEnd.value - stockStart.value >= 0 ? "+" : ""}
              {money(stockEnd.value - stockStart.value)}
            </b>
          </>
        )}
        {stockEnd && stockEnd.noCost > 0 && <span className="muted"> · без собівартості {stockEnd.noCost} шт (не пораховано)</span>}
        <div className="muted">
          Знімок робиться сам 1-го числа. Гроші «в товарі»: якщо склад виріс, частина прибутку лежить на полицях, а не на рахунку.
        </div>
      </div>


      {month === cur && <ReconPanel />}

      {inflows.length > 0 && (
        <div className="panel" id="inflows">
          <h2 style={{ marginTop: 0 }}>Надходження по рахунках</h2>
          <table className="small">
            <thead>
              <tr>
                <th>Куди приходять гроші</th>
                <th className="num">Отримано за місяць</th>
                <th className="num">Сума заявок</th>
                <th className="num">Комісія Prom</th>
                {month === cur && <th className="num">Ще в дорозі</th>}
              </tr>
            </thead>
            <tbody>
              {inflows.map((f) => (
                <tr key={f.account}>
                  <td>
                    <b>{f.account}</b>
                    {f.methods.length > 0 && <div className="muted">{f.methods.join(", ")}</div>}
                  </td>
                  <td className="num">{f.sold}</td>
                  <td className="num">
                    <b>{money(f.soldSum)}</b>
                  </td>
                  <td className="num">{f.commission ? money(f.commission) : "—"}</td>
                  {month === cur && (
                    <td className="num">
                      {f.transit ? (
                        <>
                          {money(f.transitSum)} <span className="muted">({f.transit})</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Спосіб оплати береться із заявки в SalesDrive. Звіряйте з випискою: NovaPay (післяплата), картка (Пром-оплата), рахунок Моно. Сервіси віднімають
            свої комісії, тож на рахунок приходить трохи менше. Рядок «не вказано» — заявки, де в SalesDrive не вибрано спосіб оплати.
          </p>
          <form action={resyncOrdersYear}>
            <input type="hidden" name="days" value="60" />
            <input type="hidden" name="back" value="expenses" />
            <button className="btn sm">Оновити заявки за 60 днів (підтягнути спосіб оплати)</button>
          </form>
        </div>
      )}

      <div className="panel" id="bal">
        <h2 style={{ marginTop: 0 }}>Залишки на 1 число</h2>
        {bal ? (
          <table className="small">
            <tbody>
              {(Object.keys(BAL_GROUPS) as BalGroup[]).map((g) => (
                <tr key={g}>
                  <td>{BAL_GROUPS[g].title}</td>
                  <td className="num">
                    <b style={red(sumGroup(bal, g))}>{money(sumGroup(bal, g))}</b>
                  </td>
                </tr>
              ))}
              <tr>
                <td>
                  <b>Живі гроші на 1 число</b> <span className="muted">(рахунки + в дорозі)</span>
                </td>
                <td className="num">
                  <b>{money(cashTotal(bal))}</b>
                </td>
              </tr>
              <tr>
                <td>
                  Очікувано {month === cur ? "зараз" : "на кінець місяця"} <span className="muted">(1 число + різниця за місяць)</span>
                </td>
                <td className="num">{money(cashTotal(bal) + s.cashNet)}</td>
              </tr>
              {balNext && (
                <>
                  <tr>
                    <td>Фактично на 1 число наступного місяця</td>
                    <td className="num">{money(cashTotal(balNext))}</td>
                  </tr>
                  <tr>
                    <td>
                      <b>Розбіжність</b> <span className="muted">(чого не внесли: витрати, повернення, вивели собі)</span>
                    </td>
                    <td className="num">
                      <b style={red(cashTotal(balNext) - (cashTotal(bal) + s.cashNet))}>{money(cashTotal(balNext) - (cashTotal(bal) + s.cashNet))}</b>
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        ) : (
          <p className="small">
            Ще не внесено. Вранці 1-го числа, до перших продажів, впишіть суми на всіх рахунках і сервісах — тоді в кінці місяця видно, скільки мало
            бути і скільки є насправді.
          </p>
        )}
        {bal?.orders && <p className="small">Незакриті заявки: {bal.orders}</p>}
        {bal?.savedAt && (
          <p className="muted small">
            Внесено {new Date(bal.savedAt).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" })}
            {bal.by ? ` · ${bal.by}` : ""}
          </p>
        )}
        <details open={!bal}>
          <summary className="btn sm">{bal ? "Змінити залишки" : "Внести залишки"}</summary>
          <form action={saveOpeningBalances} style={{ marginTop: 8 }}>
            <input type="hidden" name="month" value={month} />
            {(Object.keys(BAL_GROUPS) as BalGroup[]).map((g) => {
              const saved = (bal?.rows ?? []).filter((r) => r.group === g);
              const names: string[] = [...BAL_GROUPS[g].rows];
              for (const r of saved) if (!names.includes(r.name)) names.push(r.name);
              names.push("", "");
              return (
                <div key={g} style={{ marginBottom: 10 }}>
                  <b className="small">{BAL_GROUPS[g].title}</b>
                  <table className="small">
                    <tbody>
                      {names.slice(0, 12).map((n, i) => {
                        const r = saved.find((x) => x.name === n && n !== "");
                        return (
                          <tr key={i}>
                            <td>
                              <input name={`${g}_n_${i}`} defaultValue={n} placeholder="ще рахунок / сервіс" style={{ width: 260 }} />
                            </td>
                            <td>
                              <input name={`${g}_a_${i}`} defaultValue={r ? String(r.amount) : ""} inputMode="decimal" placeholder="грн" style={{ width: 110 }} />
                            </td>
                            <td>
                              <input name={`${g}_c_${i}`} defaultValue={r?.note ?? ""} placeholder="примітка" style={{ width: 200 }} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })}
            {openOrders.length > 0 && (
              <div className="small" style={{ marginBottom: 6 }}>
                <b>Заявки зараз за статусами</b> <span className="muted">(з SalesDrive, створені за 45 днів, ще без дати продажу — перепишіть потрібні статуси в поле нижче)</span>
                <table className="small">
                  <tbody>
                    {openOrders.map((o) => (
                      <tr key={o.name}>
                        <td>{o.name}</td>
                        <td className="num">{o.n} шт</td>
                        <td className="num">{money(o.sum)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <label className="small">
              Незакриті заявки в SalesDrive (статуси, кількість, сума)
              <textarea name="orders" defaultValue={bal?.orders ?? ""} rows={3} style={{ width: "100%" }} placeholder="напр. Нові 3 — 2 400; Відправлені 12 — 9 800; Повернення 1 — 650" />
            </label>
            <p className="muted small">
              Порожні суми не зберігаються. Борг постачальнику — з мінусом. Баланс Google Ads/сервісів — це вже сплачені гроші, вони не входять у «живі
              гроші».
            </p>
            <button className="btn primary">Зберегти залишки</button>
          </form>
        </details>
      </div>

      <MoneyForm defDate={defDate} defKind={defKind} used={used} accounts={accounts} />
      <p className="muted small">
        Рекламу вносьте <b>сумою поповнення</b> в день поповнення, зі статтею з назвою кампанії («Реклама: Google Ads — horoshop_pmax / prom_pmax»). Фактичні витрати окремо не вносьте — буде двічі. Закупівлі товару сюди не вносьте — вони
        беруться з приходів.
      </p>

      {byCat.size > 0 && (
        <div className="stats">
          {[...byCat.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([c, v]) => (
              <div key={c} className="stat">
                {c}
                <b>{money(v)}</b>
              </div>
            ))}
        </div>
      )}

      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Дата</th>
              <th>Тип</th>
              <th>Стаття</th>
              <th className="num">Сума</th>
              <th>Рахунок</th>
              <th>Примітка</th>
              <th>Записав</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = MONEY_KINDS[r.kind as MoneyKind] ?? MONEY_KINDS.expense;
              return (
                <tr key={r.id}>
                  <td>{dateUa(r.date)}</td>
                  <td className="small">{k.title}</td>
                  <td>{r.category}</td>
                  <td className="num" style={{ color: k.sign > 0 ? "var(--ok)" : k.sign === 0 ? "var(--muted)" : undefined }}>
                    {k.sign > 0 ? "+" : k.sign < 0 ? "−" : "⇄ "}
                    {money(r.amount)}
                  </td>
                  <td className="small">{r.account}</td>
                  <td className="small">{r.note}</td>
                  <td className="small muted">{r.createdBy.name}</td>
                  <td>
                    <form action={deleteExpense}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="month" value={month} />
                      <button className="btn sm" title="Видалити">
                        ×
                      </button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="muted">
                  За цей місяць записів ще немає
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
