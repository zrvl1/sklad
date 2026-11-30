"use client";

import { Fragment, useState } from "react";
import MessageCards from "./MessageCards";

export type ListRow = {
  id: number;
  extId: string;
  time: string;
  name: string;
  phone: string;
  total: number;
  payment: string;
  cod: number;
  delivery: string;
  ttn: string;
  site: string;
  cards: { key: string; title: string; text: string }[];
  suggested: string | null;
};

/** Список заявок: клік по рядку одразу відкриває шаблони цієї заявки — без нового запиту в SalesDrive */
export default function OrderList({ rows }: { rows: ListRow[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <table>
      <thead>
        <tr>
          <th>№</th>
          <th>Дата</th>
          <th>Клієнт</th>
          <th className="num">Сума</th>
          <th>Оплата</th>
          <th>Доставка</th>
          <th>Звідки</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((o) => (
          <Fragment key={o.id}>
            <tr onClick={() => setOpen(open === o.id ? null : o.id)} style={{ cursor: "pointer", ...(open === o.id ? { background: "#eff6ff" } : {}) }}>
              <td>
                <b style={{ color: "#2563eb" }}>{o.id}</b>
                {o.extId && o.extId !== String(o.id) && <div className="small muted">зам. {o.extId}</div>}
              </td>
              <td className="small">{o.time.slice(0, 16)}</td>
              <td>
                <span style={{ color: "#2563eb" }}>{o.name || "—"}</span>
                <div className="small muted">{o.phone}</div>
              </td>
              <td className="num">{o.total.toLocaleString("uk-UA")}</td>
              <td className="small">
                {o.payment || "—"}
                {o.cod > 0 && <div className="badge warn">накладений</div>}
              </td>
              <td className="small">{o.delivery}</td>
              <td className="small">{o.site || "—"}</td>
            </tr>
            {open === o.id && (
              <tr>
                <td colSpan={7} style={{ background: "#f8fafc" }}>
                  <div className="small" style={{ marginBottom: 8 }}>
                    <b>
                      Заявка №{o.id} · {o.name || "без імені"}
                    </b>{" "}
                    · {o.phone || "немає телефону"} · {o.delivery}
                    {o.ttn ? ` · ТТН ${o.ttn}` : ""}
                  </div>
                  <MessageCards cards={o.cards} phone={o.phone} suggested={o.suggested} />
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
