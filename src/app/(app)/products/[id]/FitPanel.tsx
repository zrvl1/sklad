"use client";

import { useMemo, useState } from "react";
import { copyFits, saveFit } from "./fit-actions";
import type { ParamField } from "@/lib/partParams";

type Vehicle = { id: number; label: string; kind: string };
type Fit = { id: number; verified: boolean };
type Suggestion = { vehicleId: number; via: string };

/** Тип, розміри та «Підходить до» запчастини — одна форма в картці товару */
export default function FitPanel(props: {
  productId: number;
  type: string;
  guessed: string;
  types: string[];
  templates: Record<string, ParamField[]>;
  values: Record<string, string>;
  vehicles: Vehicle[];
  fits: Fit[];
  suggestions: Suggestion[];
  kitOf: { id: number; label: string } | null;
}) {
  const [type, setType] = useState(props.type);
  const [vals, setVals] = useState<Record<string, string>>(props.values);
  const [fits, setFits] = useState<Fit[]>(props.fits);
  const [q, setQ] = useState("");
  const byId = useMemo(() => new Map(props.vehicles.map((v) => [v.id, v])), [props.vehicles]);
  const byLabel = useMemo(() => new Map(props.vehicles.map((v) => [v.label.toLowerCase(), v])), [props.vehicles]);
  const fields = props.templates[type] ?? [];
  const have = new Set(fits.map((f) => f.id));
  const sugg = props.suggestions.filter((s) => !have.has(s.vehicleId) && byId.has(s.vehicleId));

  const add = (id: number, verified = true) => {
    if (!have.has(id)) setFits([...fits, { id, verified }]);
  };
  const onQ = (s: string) => {
    const v = byLabel.get(s.trim().toLowerCase());
    if (v) {
      add(v.id);
      setQ("");
    } else setQ(s);
  };
  const sorted = [...fits].sort((a, b) => (byId.get(a.id)?.label ?? "").localeCompare(byId.get(b.id)?.label ?? ""));

  return (
    <div className="panel" id="fit">
      <h2 style={{ marginTop: 0 }}>Параметри й сумісність</h2>
      {props.kitOf && (
        <p className="small muted">
          Це картка-комплект: сумісність і розміри ведуться на основному товарі «{props.kitOf.label}» і діють для всіх його карток.
        </p>
      )}
      <form action={saveFit}>
        <input type="hidden" name="id" value={props.productId} />
        <div className="row" style={{ alignItems: "end", flexWrap: "wrap", gap: 8 }}>
          <label>
            Тип запчастини
            <br />
            <select name="partType" value={type} onChange={(e) => setType(e.target.value)}>
              {[...new Set([props.guessed, ...props.types, type])].map((t) => (
                <option key={t} value={t}>
                  {t}
                  {t === props.guessed ? " (з назви)" : ""}
                </option>
              ))}
            </select>
          </label>
          {fields.map((f, i) => (
            <label key={`${type}-${f.name}`} title={f.name}>
              {f.short}
              <br />
              {f.kind === "select" ? (
                <select name={`pp_${i}`} value={vals[f.name] ?? ""} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}>
                  <option value="">—</option>
                  {[...new Set([...(f.options ?? []), ...(vals[f.name] ? [vals[f.name]] : [])])].map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  name={`pp_${i}`}
                  inputMode="decimal"
                  style={{ width: 90 }}
                  value={vals[f.name] ?? ""}
                  onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}
                />
              )}
            </label>
          ))}
        </div>
        {!fields.length && <p className="small muted">Для цього типу ще немає полів розмірів — можна лише вказати моделі.</p>}

        <h3 style={{ marginBottom: 4 }}>Підходить до</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {sorted.map((f) => {
            const v = byId.get(f.id);
            return (
              <span key={f.id} className="badge" style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "4px 8px" }}>
                <input type="hidden" name="fit" value={`${f.id}|${f.verified ? 1 : 0}`} />
                <button
                  type="button"
                  className="btn sm"
                  title={f.verified ? "Перевірено (виміряли або підтвердили). Натисніть — зробити «імовірно»" : "Імовірно (з назви, копії чи за розмірами). Натисніть — «перевірено»"}
                  onClick={() => setFits(fits.map((x) => (x.id === f.id ? { ...x, verified: !x.verified } : x)))}
                >
                  {f.verified ? "✓" : "≈"}
                </button>
                {v ? v.label : `#${f.id}`}
                <button type="button" className="btn sm" title="Прибрати" onClick={() => setFits(fits.filter((x) => x.id !== f.id))}>
                  ×
                </button>
              </span>
            );
          })}
          {!fits.length && <span className="muted small">Ще не вказано жодної моделі</span>}
        </div>
        <input list={`veh-${props.productId}`} placeholder="Почніть вводити модель: KP2…" value={q} onChange={(e) => onQ(e.target.value)} style={{ minWidth: 280 }} />
        <datalist id={`veh-${props.productId}`}>
          {props.vehicles
            .filter((v) => !have.has(v.id))
            .map((v) => (
              <option key={v.id} value={v.label} />
            ))}
        </datalist>
        <span className="small muted"> Немає моделі? Додайте її в «Моделі й сумісність».</span>

        {sugg.length > 0 && (
          <div className="small" style={{ marginTop: 8 }}>
            <b>Такі ж розміри в інших товарах</b> — імовірно підходить і до:{" "}
            {sugg.slice(0, 30).map((s) => (
              <button key={s.vehicleId} type="button" className="btn sm" style={{ margin: 2 }} title={`як у ${s.via}`} onClick={() => add(s.vehicleId, false)}>
                + {byId.get(s.vehicleId)!.label}
              </button>
            ))}
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          <button className="btn primary">Зберегти параметри й сумісність</button>
          <span className="small muted"> Розміри йдуть у характеристики товару → SalesDrive → Prom і Horoshop.</span>
        </div>
      </form>
      <form action={copyFits} className="row small" style={{ marginTop: 10, gap: 6, alignItems: "center" }}>
        <input type="hidden" name="id" value={props.productId} />
        Скопіювати моделі з товару: <input name="from" placeholder="артикул або ID" style={{ width: 140 }} />
        <button className="btn sm">Скопіювати</button>
        <span className="muted">— для однакової деталі іншого бренду; позначаться «≈».</span>
      </form>
    </div>
  );
}
