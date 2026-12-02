"use client";

import { useState, useTransition } from "react";
import { setPhotos, uploadPhotos } from "../photo-actions";
import { shrink, squareProduct } from "@/lib/shrink";
import DimensionEditor from "./DimensionEditor";

export default function ProductPhotos({ productId, images, canEdit }: { productId: number; images: string[]; canEdit: boolean }) {
  const [list, setList] = useState(images);
  const [big, setBig] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // квадрат 1200×1200 на білому фоні (для сайтів і Google Покупок); вимкнути — для фото з розміткою чи схем
  const [square, setSquare] = useState(true);
  const [whiten, setWhiten] = useState(true);
  const [marking, setMarking] = useState<string | null>(null);

  // розмічене фото — додаємо другим (після головного)
  const saveMarked = (f: File) =>
    start(async () => {
      setMarking(null);
      setMsg("Зберігаю розмічене фото…");
      const fd = new FormData();
      fd.append("files", f);
      const r = await uploadPhotos(productId, fd, 1);
      if ("error" in r) return setMsg(r.error!);
      location.reload();
    });

  const save = (next: string[]) =>
    start(async () => {
      setList(next);
      setBig(0);
      const r = await setPhotos(productId, next);
      setMsg(r.warn ?? "Збережено й відправлено в SalesDrive");
    });

  const upload = (files: FileList | null) => {
    if (!files?.length) return;
    start(async () => {
      setMsg("Стискаю й завантажую…");
      const fd = new FormData();
      for (const f of [...files].slice(0, 10)) fd.append("files", square ? await squareProduct(f, { whiten }) : await shrink(f));
      const r = await uploadPhotos(productId, fd);
      setMsg("error" in r ? r.error! : (r.warn ?? "Фото додано й відправлено в SalesDrive"));
      // з попередженням SalesDrive не перезавантажуємо — інакше повідомлення зникне
      if (!("error" in r) && !r.warn) location.reload();
    });
  };

  return (
    <div className="panel">
      <div className="toolbar" style={{ marginBottom: 8 }}>
        <b>Фото ({list.length})</b>
        <span className="spacer" />
        {canEdit && list.length > 0 && (
          <button type="button" className="btn sm" disabled={pending} onClick={() => save(list)} title="Ще раз відправити всі фото в SalesDrive">
            ⟳ Відправити в SalesDrive
          </button>
        )}
        {canEdit && (
          <label className="small" title="Фото стане квадратом 1200×1200 на білому фоні, товар — по центру. Вимкніть для фото з розміткою, схем, скрінів.">
            <input type="checkbox" checked={square} onChange={(e) => setSquare(e.target.checked)} /> квадрат 1200
          </label>
        )}
        {canEdit && square && (
          <label className="small" title="Сіруватий фон із фотобокса стане білим, світлі плями зникнуть">
            <input type="checkbox" checked={whiten} onChange={(e) => setWhiten(e.target.checked)} /> освітлити фон
          </label>
        )}
        {canEdit && (
          <label className="btn sm" style={{ cursor: "pointer" }}>
            ＋ Додати фото
            <input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} disabled={pending} />
          </label>
        )}
      </div>
      {list.length === 0 ? (
        <p className="muted small">Фото немає. {canEdit ? "Додайте — можна одразу кілька, з телефона теж." : ""}</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 320px) 1fr", gap: 12, alignItems: "start" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={list[big]} alt="" style={{ width: "100%", maxHeight: 320, objectFit: "contain", background: "#fff", border: "1px solid var(--line)", borderRadius: 8 }} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {list.map((u, i) => (
              <div key={u} style={{ width: 92 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={u}
                  alt=""
                  onClick={() => setBig(i)}
                  style={{ width: 92, height: 92, objectFit: "contain", background: "#fff", cursor: "pointer", borderRadius: 6, border: i === big ? "2px solid var(--accent, #2563eb)" : "1px solid var(--line)" }}
                />
                {canEdit && (
                  <div className="row" style={{ gap: 2, justifyContent: "center" }}>
                    <button type="button" className="btn sm" title="Нанести розміри (створить нове фото)" disabled={pending} onClick={() => setMarking(u)}>
                      📏
                    </button>
                    {i > 0 && (
                      <button type="button" className="btn sm" title="Зробити головним" disabled={pending} onClick={() => save([u, ...list.filter((x) => x !== u)])}>
                        ★
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn sm"
                      title="Видалити фото"
                      disabled={pending}
                      onClick={() => confirm("Видалити це фото з товару?") && save(list.filter((x) => x !== u))}
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {msg && <p className="small muted" style={{ marginBottom: 0 }}>{msg}</p>}
      {marking && <DimensionEditor src={marking} onSave={saveMarked} onClose={() => setMarking(null)} />}
    </div>
  );
}
