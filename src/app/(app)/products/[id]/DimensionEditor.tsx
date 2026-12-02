"use client";

import { useEffect, useRef, useState } from "react";

type Mark = { x1: number; y1: number; x2: number; y2: number; text: string };
const S = 1200;

/** Розмітка розмірів на фото: клік-клік — лінія зі стрілками, підпис — розмір. Результат — нове фото 1200×1200. */
export default function DimensionEditor({ src, onSave, onClose }: { src: string; onSave: (f: File) => void; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState("#1d4ed8");
  const [font, setFont] = useState(46);

  useEffect(() => {
    const i = new Image();
    const same = src.startsWith("/") || src.startsWith(location.origin);
    i.crossOrigin = "anonymous";
    i.onload = () => setImg(i);
    i.onerror = () => setErr("Не вдалося відкрити фото");
    i.src = same ? src : `/api/img-proxy?u=${encodeURIComponent(src)}`;
  }, [src]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !img) return;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, S, S);
    const k = Math.min(S / img.width, S / img.height);
    const w = img.width * k,
      h = img.height * k;
    ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
    for (const m of marks) drawMark(ctx, m, color, font);
    if (start) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(start.x, start.y, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [img, marks, start, color, font]);

  const pos = (e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * S, y: ((e.clientY - r.top) / r.height) * S };
  };
  const click = (e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    const p = pos(e);
    if (!start) return setStart(p);
    const text = prompt("Підпис (напр. 520 · 14T, Ø 20 мм, 1120 мм):")?.trim();
    if (text) setMarks([...marks, { x1: start.x, y1: start.y, x2: p.x, y2: p.y, text }]);
    setStart(null);
  };
  const save = () => {
    ref.current!.toBlob((b) => b && onSave(new File([b], "rozmiry.jpg", { type: "image/jpeg" })), "image/jpeg", 0.9);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div className="panel" style={{ maxWidth: 760, width: "100%", maxHeight: "100%", overflow: "auto", margin: 0 }}>
        <div className="toolbar" style={{ flexWrap: "wrap", marginBottom: 8 }}>
          <b>Розмітка розмірів</b>
          <span className="small muted">Клік — початок, клік — кінець лінії, далі підпис.</span>
          <span className="spacer" />
          <select value={color} onChange={(e) => setColor(e.target.value)} className="small">
            <option value="#1d4ed8">синій</option>
            <option value="#dc2626">червоний</option>
            <option value="#111827">чорний</option>
            <option value="#ea580c">помаранчевий</option>
          </select>
          <select value={font} onChange={(e) => setFont(Number(e.target.value))} className="small">
            <option value={36}>шрифт малий</option>
            <option value={46}>шрифт середній</option>
            <option value={60}>шрифт великий</option>
          </select>
          <button type="button" className="btn sm" disabled={!marks.length && !start} onClick={() => (start ? setStart(null) : setMarks(marks.slice(0, -1)))}>
            ↶ Скасувати
          </button>
        </div>
        {err ? (
          <p className="msg err">{err}</p>
        ) : (
          <canvas ref={ref} width={S} height={S} onClick={click} style={{ width: "100%", aspectRatio: "1", cursor: "crosshair", border: "1px solid var(--line)", touchAction: "manipulation" }} />
        )}
        <div className="toolbar" style={{ marginTop: 8 }}>
          <button type="button" className="btn primary" disabled={!img || !marks.length} onClick={save}>
            Зберегти як нове фото
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Закрити
          </button>
          <span className="small muted">Оригінал не змінюється — розмічене фото додається другим, після головного.</span>
        </div>
      </div>
    </div>
  );
}

function drawMark(ctx: CanvasRenderingContext2D, m: Mark, color: string, font: number) {
  const ang = Math.atan2(m.y2 - m.y1, m.x2 - m.x1);
  const head = 22;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(m.x1, m.y1);
  ctx.lineTo(m.x2, m.y2);
  ctx.stroke();
  for (const [x, y, a] of [
    [m.x1, m.y1, ang + Math.PI],
    [m.x2, m.y2, ang],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - head * Math.cos(a - 0.45), y - head * Math.sin(a - 0.45));
    ctx.lineTo(x - head * Math.cos(a + 0.45), y - head * Math.sin(a + 0.45));
    ctx.closePath();
    ctx.fill();
  }
  // підпис посередині лінії, на білій плашці
  ctx.font = `bold ${font}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
  const tw = ctx.measureText(m.text).width;
  const cx = (m.x1 + m.x2) / 2,
    cy = (m.y1 + m.y2) / 2;
  const pad = font * 0.25;
  const bx = Math.min(Math.max(cx - tw / 2 - pad, 4), S - tw - pad * 2 - 4);
  const by = Math.min(Math.max(cy - font / 2 - pad, 4), S - font - pad * 2 - 4);
  ctx.fillStyle = "rgba(255,255,255,.92)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(bx, by, tw + pad * 2, font + pad * 2, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(m.text, bx + pad, by + pad + font / 2 + 2);
}
