import Link from "next/link";
import { money } from "@/lib/util";

export type CardData = {
  id: number;
  label: string;
  sku: string | null;
  type: string;
  size: string;
  img: string | null;
  qty: number;
  price: number;
  cells?: string[];
  fit?: "v" | "q" | null;
  near?: boolean;
};

/** Картка товару в підборі: велике фото, розміри, наявність, ✓/? для вибраної моделі */
export function Card({ c, cmpHref, inCmp }: { c: CardData; cmpHref: string; inCmp: boolean }) {
  return (
    <div className="fcard">
      <Link href={`/find/p/${c.id}`} className="fimg">
        {c.img ? <img src={c.img} alt="" loading="lazy" /> : <span className="muted small">без фото</span>}
      </Link>
      <div className="fbody">
        <Link href={`/find/p/${c.id}`} className="fname">
          {c.label}
        </Link>
        {c.size && <div className="small fsize">{c.size}</div>}
        <div className="small muted">
          {c.type}
          {c.sku ? ` · ${c.sku}` : ""}
        </div>
        <div className="frow">
          {c.qty > 0 ? <span className="badge ok">є {c.qty} шт</span> : <span className="badge">немає</span>}
          <b>{money(c.price)}</b>
        </div>
        {c.cells && c.cells.length > 0 && <div className="small">комірка {c.cells.join(", ")}</div>}
        {c.fit === "v" && <div className="ffit v">✓ перевірено на цю модель</div>}
        {c.fit === "q" && <div className="ffit q">? не перевірено</div>}
        {c.near && <div className="ffit q">≈ розміри трохи інші</div>}
        <div className="frow">
          <Link className="btn sm" href={`/find?like=${c.id}`}>
            Схожі
          </Link>
          {inCmp ? (
            <span className="small muted">у порівнянні</span>
          ) : (
            <Link className="btn sm" href={cmpHref} scroll={false}>
              + Порівняти
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export const findCss = `
.fgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:8px 0 18px}
.fcard{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;display:flex;flex-direction:column}
.fimg{display:flex;align-items:center;justify-content:center;height:150px;background:#fff;border-bottom:1px solid var(--line)}
.fimg img{max-width:100%;max-height:150px;object-fit:contain}
.fbody{padding:8px;display:flex;flex-direction:column;gap:4px;flex:1}
.fname{font-weight:600;font-size:13px;line-height:1.25;color:var(--ink)}
.fsize{background:#eef3ff;border-radius:4px;padding:2px 5px}
.frow{display:flex;gap:6px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:auto}
.ffit{font-size:12px;border-radius:4px;padding:2px 5px}
.ffit.v{background:#e3f5e6;color:#1f7a3a}
.ffit.q{background:#fff4cc;color:#8a6500}
.fq{display:flex;gap:6px}
.fq input[type=search]{flex:1;font-size:17px;padding:10px 12px}
.fchips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.fchips a{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:4px 10px;font-size:13px}
.fchips a.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.fsys{margin:14px 0 4px;font-size:15px}
.fcmp{position:sticky;top:0;z-index:5;background:#fffbe6;border:1px solid #f0d77a;border-radius:var(--radius);padding:6px 10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}
@media (max-width:600px){.fgrid{grid-template-columns:repeat(2,1fr)}.fimg{height:120px}.fimg img{max-height:120px}}
`;
