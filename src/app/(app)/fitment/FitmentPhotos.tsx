"use client";

import { useState, useTransition } from "react";
import { shrink } from "@/lib/shrink";
import { deleteFitmentPhoto, uploadFitmentPhotos } from "./actions";

/** Фото моделі або деталі: додати з камери телефона, переглянути, видалити */
export default function FitmentPhotos({ ids, vehicleId, partId, size = 84, readOnly = false }: { ids: string[]; vehicleId?: number; partId?: number; size?: number; readOnly?: boolean }) {
  const [list, setList] = useState(ids);
  const [big, setBig] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const upload = (files: FileList | null) => {
    if (!files?.length) return;
    start(async () => {
      setMsg("Стискаю й завантажую…");
      const fd = new FormData();
      for (const f of [...files].slice(0, 10)) fd.append("files", await shrink(f));
      const r = await uploadFitmentPhotos({ vehicleId, partId }, fd);
      if ("error" in r) setMsg(r.error!);
      else location.reload();
    });
  };
  const remove = (id: string) =>
    start(async () => {
      if (!confirm("Видалити фото?")) return;
      await deleteFitmentPhoto(id);
      setList((l) => l.filter((x) => x !== id));
      setBig(null);
    });

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        {list.map((id) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={id}
            src={`/fitment-photo/${id}`}
            alt=""
            onClick={() => setBig(big === id ? null : id)}
            style={{ width: size, height: size, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)", cursor: "pointer" }}
          />
        ))}
        {!readOnly && (
          <label className="btn sm" style={{ cursor: "pointer" }}>
            📷 Фото
            <input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} disabled={pending} />
          </label>
        )}
        {msg && <span className="small muted">{msg}</span>}
      </div>
      {big && (
        <div style={{ marginTop: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/fitment-photo/${big}`} alt="" style={{ maxWidth: "100%", maxHeight: 480, borderRadius: 8, border: "1px solid var(--line)", background: "#fff" }} />
          {!readOnly && (
            <div>
              <button type="button" className="btn sm danger" onClick={() => remove(big)} disabled={pending}>
                Видалити це фото
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
