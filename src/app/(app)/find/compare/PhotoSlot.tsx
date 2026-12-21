"use client";

import { useState } from "react";

/** Своє фото деталі (з камери чи галереї) поруч із товарами. Нікуди не завантажується — лише на цьому екрані */
export function PhotoSlot() {
  const [url, setUrl] = useState<string | null>(null);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch" }}>
      <div style={{ height: 180, background: "#fff", border: "1px dashed var(--line)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {url ? <img src={url} alt="" style={{ maxWidth: "100%", maxHeight: 180, objectFit: "contain" }} /> : <span className="small muted">твоє фото</span>}
      </div>
      <label className="btn sm" style={{ textAlign: "center", cursor: "pointer" }}>
        📷 {url ? "Інше фото" : "Сфотографувати / вибрати"}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (url) URL.revokeObjectURL(url);
            setUrl(URL.createObjectURL(f));
          }}
        />
      </label>
      <span className="small muted">Фото поклади поруч із лінійкою — так легше звірити розміри.</span>
    </div>
  );
}
