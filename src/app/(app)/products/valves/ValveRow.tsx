"use client";

import { useState } from "react";
import { buildValve, type ValveSizes } from "@/lib/valves";

type K = Exclude<keyof ValveSizes, "plus" | "brand">;
const F: { k: K; label: string; w: number; hint?: string }[] = [
  { k: "engine", label: "Двигун", w: 110, hint: "157FMI, 165FMJ/172FMM" },
  { k: "models", label: "Моделі", w: 130, hint: "CB-125, Дельта/Альфа" },
  { k: "inD", label: "Ø тар. впуск", w: 58 },
  { k: "inS", label: "Ø стр. впуск", w: 58 },
  { k: "inL", label: "L впуск", w: 58 },
  { k: "exD", label: "Ø тар. випуск", w: 58 },
  { k: "exS", label: "Ø стр. випуск", w: 58 },
  { k: "exL", label: "L випуск", w: 58 },
  { k: "qty", label: "шт", w: 36 },
];

/** Рядок товару з фіду: поля розмірів і живий перегляд назви */
export function ValveRow(props: { id: number; ckey: string; supplierName: string; article: string; price: string; available: boolean; init: ValveSizes }) {
  const [z, setZ] = useState<ValveSizes>({ ...props.init, qty: props.init.qty || "2" });
  const b = buildValve({ ...z, inD: z.inD.replace(",", "."), exD: z.exD.replace(",", "."), inS: z.inS.replace(",", "."), exS: z.exS.replace(",", "."), inL: z.inL.replace(",", "."), exL: z.exL.replace(",", ".") });
  const len = Math.max(b.nameUa.length, b.nameRu.length);
  return (
    <tr>
      <td>
        <input type="checkbox" name="c" value={props.ckey} disabled={!b.ok} defaultChecked={false} />
      </td>
      <td className="small" style={{ maxWidth: 260 }}>
        <b>{props.article}</b> {props.available ? "" : <span style={{ color: "#c00" }}>нема</span>}
        <div className="muted">{props.supplierName}</div>
        <div className="muted">{props.price}</div>
      </td>
      {F.map((f) => (
        <td key={f.k}>
          <input
            name={`r${props.id}_${f.k}`}
            value={z[f.k]}
            placeholder={f.hint ?? ""}
            inputMode={f.k === "engine" || f.k === "models" ? undefined : "decimal"}
            style={{ width: f.w }}
            onChange={(e) => setZ({ ...z, [f.k]: e.target.value } as ValveSizes)}
          />
        </td>
      ))}
      <td className="small" style={{ minWidth: 280 }}>
        {b.ok ? (
          <>
            <b>{b.nameUa}</b>
            <div className="muted">{b.nameRu}</div>
            <span style={{ color: len > 110 ? "#c00" : "#888" }}>{len} знаків</span>
          </>
        ) : (
          <span className="muted">{b.why}</span>
        )}
      </td>
    </tr>
  );
}
