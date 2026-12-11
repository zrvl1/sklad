"use client";

import { printUrl } from "@/components/PrintButton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteProducts } from "./actions";
import TemplateSelect, { useTemplate } from "@/components/TemplateSelect";

type Row = {
  id: number;
  sdId: string | null;
  name: string;
  sku: string | null;
  supplierArt?: string;
  barcode: string | null;
  manufacturer?: string | null;
  country?: string | null;
  keywords?: string | null;
  keywordsUa?: string | null;
  image?: string | null;
  langIssues?: string[];
  price: number;
  cost: number;
  promPct?: number | null; // комісія Prom за категорією товару
  stock: number;
  cells: string;
  syncError: string | null;
  kitsCount?: number;
  base?: { id: number; sku: string | null } | null;
};

const mColor = (m: number) => (m < 15 ? "var(--err)" : m < 30 ? "var(--warn)" : "var(--ok)");

/** Маржа: звичайна і з комісією Prom (якщо товар на Prom і для його категорії вписана ставка) */
function marginCell(p: { price: number; cost: number; promPct?: number | null }) {
  if (!(p.price > 0) || !(p.cost > 0)) return <span className="muted">—</span>;
  const m = Math.round(((p.price - p.cost) / p.price) * 100);
  const pc = p.promPct ? (p.price * p.promPct) / 100 : 0;
  const mp = Math.round(((p.price - p.cost - pc) / p.price) * 100);
  return (
    <>
      <div style={{ color: mColor(m), whiteSpace: "nowrap" }}>
        {m}% · {Math.round(p.price - p.cost)} грн
      </div>
      {p.promPct ? (
        <div style={{ color: mColor(mp), whiteSpace: "nowrap" }} title={`Через Prom: комісія ${p.promPct}% ≈ ${Math.round(pc)} грн`}>
          Prom {mp}% · {Math.round(p.price - p.cost - pc)} грн
        </div>
      ) : null}
    </>
  );
}

const fmt = (v: number) => v.toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ProductTable({ products, canEdit = true, showCost = true }: { products: Row[]; canEdit?: boolean; showCost?: boolean }) {
  const [selected, setSelected] = useState<Record<number, number>>({});
  const [tpl, setTpl] = useTemplate();
  const count = Object.keys(selected).length;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const remove = () => {
    const ids = Object.keys(selected).map(Number);
    const reason = prompt(`Видалити ${ids.length} товар(и) у SalesDrive і в додатку?\nВкажіть причину (необов'язково) і натисніть OK.`);
    if (reason === null) return;
    start(async () => {
      let r = await deleteProducts(ids, reason);
      if (!r.ok && "needForce" in r && r.needForce && confirm(`${r.error}\n\nВидалити все одно?`)) r = await deleteProducts(ids, reason, true);
      if (!r.ok) return setErr(r.error);
      setSelected({});
      setErr(null);
      router.refresh();
    });
  };

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = { ...s };
      if (n[id]) delete n[id];
      else n[id] = 1;
      return n;
    });

  const toggleAll = () =>
    setSelected((s) => (Object.keys(s).length === products.length ? {} : Object.fromEntries(products.map((p) => [p.id, s[p.id] ?? 1]))));

  const print = () => {
    const items = Object.entries(selected)
      .map(([id, q]) => `${id}:${q}`)
      .join(",");
    printUrl(`/print/labels?items=${items}&tpl=${tpl}`);
  };

  return (
    <>
      <div className="toolbar">
        <TemplateSelect value={tpl} onChange={setTpl} />
        <button className="btn primary" disabled={!count} onClick={print}>
          🖨 Друкувати цінники ({Object.values(selected).reduce((a, b) => a + b, 0)})
        </button>
        <a className="btn" href={`/print/labels?test=1&tpl=${tpl}`} target="_blank" title="Перевірка й калібрування зсуву принтера">
          Тестова наліпка / налаштування
        </a>
        <span className="spacer" />
        {canEdit && (
          <button className="btn danger" disabled={!count || pending} onClick={remove}>
            Видалити вибрані ({count})
          </button>
        )}
      </div>
      {err && <div className="msg err">{err}</div>}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 30 }}>
                <input type="checkbox" checked={count > 0 && count === products.length} onChange={toggleAll} />
              </th>
              <th />
              <th>Назва</th>
              <th>SKU</th>
              <th>Арт. постачальника</th>
              <th>Бренд · країна</th>
              <th>Штрихкод</th>
              <th>Комірки</th>
              <th className="num">Залишок</th>
              {showCost && <th className="num">Собівартість</th>}
              <th className="num">Ціна</th>
              {showCost && (
                <th className="num" title="Маржа = (ціна − собівартість) / ціна. Другий рядок — якщо продати через Prom, з комісією за категорією (Налаштування → Комісії Prom)">
                  Маржа
                </th>
              )}
              <th style={{ width: 90 }}>Цінників</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>
                  <input type="checkbox" checked={!!selected[p.id]} onChange={() => toggle(p.id)} />
                </td>
                <td style={{ width: 52, paddingRight: 0 }}>
                  <Link href={`/products/${p.id}`}>
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image} alt="" loading="lazy" style={{ width: 44, height: 44, objectFit: "contain", background: "#fff", borderRadius: 6, border: "1px solid var(--line)" }} />
                    ) : (
                      <span className="muted small" style={{ display: "inline-block", width: 44, height: 44, lineHeight: "44px", textAlign: "center", border: "1px dashed var(--line)", borderRadius: 6 }}>
                        фото
                      </span>
                    )}
                  </Link>
                </td>
                <td>
                  <Link href={`/products/${p.id}`}>{p.name}</Link>
                  {p.langIssues && p.langIssues.length > 0 && (
                    <span className="badge warn" title={p.langIssues.join("\n")} style={{ marginLeft: 6 }}>
                      ⚠ мова
                    </span>
                  )}
                  {p.syncError && (
                    <span className="badge err" title={p.syncError} style={{ marginLeft: 6 }}>
                      не в CRM
                    </span>
                  )}
                  <div className="muted small">
                    ID {p.sdId ?? "—"} ·{" "}
                    <span title={p.keywords ?? "Немає пошукових запитів у SalesDrive"} style={{ color: p.keywords ? "var(--ok)" : "var(--err)" }}>
                      ключові RU {p.keywords ? "✓" : "✗"}
                    </span>
                    {p.keywordsUa !== undefined && (
                      <span title={p.keywordsUa ?? ""} style={{ color: p.keywordsUa ? "var(--ok)" : "var(--muted)" }}>
                        {" "}
                        · UA {p.keywordsUa ? "✓" : "—"}
                      </span>
                    )}
                  </div>
                  {!!p.kitsCount && <span className="badge" title="Картки-комплекти на сайті">+{p.kitsCount} карток</span>}
                  {p.base && (
                    <span className="badge warn">
                      картка → <Link href={`/products/${p.base.id}`}>{p.base.sku ?? "основний"}</Link>
                    </span>
                  )}
                </td>
                <td>{p.sku}</td>
                <td className="small">{p.supplierArt || <span className="muted">—</span>}</td>
                <td className="small">
                  {p.manufacturer ?? <span className="badge warn">немає бренду</span>}
                  <div className="muted">{p.country ?? "—"}</div>
                </td>
                <td>{p.barcode ?? <span className="badge warn">немає</span>}</td>
                <td>{p.cells || <span className="muted">—</span>}</td>
                <td className="num">{p.stock}</td>
                {showCost && <td className="num">{fmt(p.cost)}</td>}
                <td className="num">
                  <b>{fmt(p.price)}</b>
                </td>
                {showCost && <td className="num small">{marginCell(p)}</td>}
                <td>
                  <input
                    className="short"
                    type="number"
                    min={0}
                    value={selected[p.id] ?? ""}
                    placeholder="0"
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = { ...s };
                        const v = Math.max(0, parseInt(e.target.value) || 0);
                        if (v) n[p.id] = v;
                        else delete n[p.id];
                        return n;
                      })
                    }
                  />
                </td>
              </tr>
            ))}
            {products.length === 0 && (
              <tr>
                <td colSpan={13} className="muted">
                  Нічого не знайдено. Якщо база порожня — зробіть синхронізацію в Налаштуваннях.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
