"use client";

import { useEffect, useRef, useState } from "react";

type Mark = { x1: number; y1: number; x2: number; y2: number; text: string; tx?: number; ty?: number };
type Box = { x: number; y: number; w: number; h: number };
const S = 1200;

/** Розмітка розмірів на фото: клік-клік — лінія зі стрілками, підпис — розмір. Результат — нове фото 1200×1200. */
export default function DimensionEditor({ src, onSave, onClose }: { src: string; onSave: (f: File) => void; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState("#1d4ed8");
  const [font, setFont] = useState(34);
  const boxes = useRef<Box[]>([]);
  const drag = useRef<{ idx: number | null; down: { x: number; y: number } | null; dx: number; dy: number; moved: boolean }>({ idx: null, down: null, dx: 0, dy: 0, moved: false });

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
    boxes.current = marks.map((m) => drawMark(ctx, m, color, font));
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
  const down = (e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement; pointerId: number }) => {
    const p = pos(e);
    const idx = boxes.current.findIndex((b) => p.x >= b.x - 8 && p.x <= b.x + b.w + 8 && p.y >= b.y - 8 && p.y <= b.y + b.h + 8);
    drag.current = { idx: idx >= 0 ? idx : null, down: p, dx: 0, dy: 0, moved: false };
    if (idx >= 0) {
      const b = boxes.current[idx];
      drag.current.dx = p.x - (b.x + b.w / 2);
      drag.current.dy = p.y - (b.y + b.h / 2);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const move = (e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    const d = drag.current;
    if (d.idx === null || !d.down) return;
    const p = pos(e);
    if (Math.hypot(p.x - d.down.x, p.y - d.down.y) > 4) d.moved = true;
    const i = d.idx;
    setMarks((ms) => ms.map((m, k) => (k === i ? { ...m, tx: p.x - d.dx, ty: p.y - d.dy } : m)));
  };
  const up = (e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    const d = drag.current;
    drag.current = { idx: null, down: null, dx: 0, dy: 0, moved: false };
    if (d.idx !== null) {
      // клік по підпису без руху — змінити текст
      if (!d.moved) {
        const i = d.idx;
        const text = prompt("Змінити підпис (порожньо — видалити лінію):", marks[i].text);
        if (text === null) return;
        setMarks(text.trim() ? marks.map((m, k) => (k === i ? { ...m, text: text.trim() } : m)) : marks.filter((_, k) => k !== i));
      }
      return;
    }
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
          <span className="small muted">Клік — початок, клік — кінець лінії, далі підпис. Підпис можна перетягнути; клік по підпису — змінити або видалити.</span>
          <span className="spacer" />
          <select value={color} onChange={(e) => setColor(e.target.value)} className="small">
            <option value="#1d4ed8">синій</option>
            <option value="#dc2626">червоний</option>
            <option value="#111827">чорний</option>
            <option value="#ea580c">помаранчевий</option>
          </select>
          <select value={font} onChange={(e) => setFont(Number(e.target.value))} className="small">
            <option value={26}>шрифт дрібний</option>
            <option value={34}>шрифт малий</option>
            <option value={44}>шрифт середній</option>
            <option value={56}>шрифт великий</option>
          </select>
          <button type="button" className="btn sm" disabled={!marks.length && !start} onClick={() => (start ? setStart(null) : setMarks(marks.slice(0, -1)))}>
            ↶ Скасувати
          </button>
        </div>
        {err ? (
          <p className="msg err">{err}</p>
        ) : (
          <canvas
            ref={ref}
            width={S}
            height={S}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            style={{ width: "100%", aspectRatio: "1", cursor: "crosshair", border: "1px solid var(--line)", touchAction: "none" }}
          />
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

function drawMark(ctx: CanvasRenderingContext2D, m: Mark, color: string, font: number): Box {
  const ang = Math.atan2(m.y2 - m.y1, m.x2 - m.x1);
  const tick = 16; // поперечні рисочки на кінцях замість стрілок
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(m.x1, m.y1);
  ctx.lineTo(m.x2, m.y2);
  const px = -Math.sin(ang) * tick,
    py = Math.cos(ang) * tick;
  for (const [x, y] of [
    [m.x1, m.y1],
    [m.x2, m.y2],
  ] as const) {
    ctx.moveTo(x - px, y - py);
    ctx.lineTo(x + px, y + py);
  }
  ctx.stroke();
  // підпис: за замовчуванням над лінією; можна перетягнути (tx, ty — центр підпису)
  ctx.font = `bold ${font}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
  const tw = ctx.measureText(m.text).width;
  let cx = m.tx,
    cy = m.ty;
  if (cx === undefined || cy === undefined) {
    let nx = -Math.sin(ang),
      ny = Math.cos(ang);
    if (ny > 0 || (Math.abs(ny) < 0.2 && nx > 0)) {
      nx = -nx;
      ny = -ny;
    }
    const off = font * 0.75 + 6;
    cx = (m.x1 + m.x2) / 2 + nx * off;
    cy = (m.y1 + m.y2) / 2 + ny * off;
  }
  const x = Math.min(Math.max(cx - tw / 2, 6), S - tw - 6);
  const y = Math.min(Math.max(cy, font / 2 + 6), S - font / 2 - 6);
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(5, font / 6);
  ctx.strokeStyle = "rgba(255,255,255,.95)";
  ctx.strokeText(m.text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(m.text, x, y);
  return { x, y: y - font / 2, w: tw, h: font };
}
