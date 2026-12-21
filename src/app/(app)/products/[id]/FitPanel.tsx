"use client";

import { useMemo, useState } from "react";
import { copyFits, quickVehicle, saveFit } from "./fit-actions";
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
  const [extra, setExtra] = useState<Vehicle[]>([]);
  const [busy, setBusy] = useState("");
  const [newKind, setNewKind] = useState("мотоцикл");
  const vehicles = useMemo(() => [...props.vehicles, ...extra], [props.vehicles, extra]);
  const byId = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const byLabel = useMemo(() => new Map(vehicles.map((v) => [v.label.toLowerCase(), v])), [vehicles]);
  const nq = (s: string) => s.toLowerCase().replace(/[\s\-_.()'"«»]/g, "").replace(/^двигун/, "");
  const similar = q.trim().length >= 2 ? vehicles.filter((v) => nq(v.label).includes(nq(q)) || nq(v.label.replace(/^Двигун /, "")) === nq(q)).slice(0, 8) : [];
  const looksEngine = /^(двигун\s*)?[a-z]{0,3}\d{3}[a-z]{1,4}$/i.test(q.trim().replace(/[\s-]/g, "")) || /^двигун/i.test(q.trim());
  const create = async (engine: boolean) => {
    const t = q.trim().replace(/^двигун\s*/i, "");
    const sp = t.indexOf(" ");
    setBusy("…");
    const r = await quickVehicle(engine ? { kind: "платформа", brand: "Двигун", model: t } : { kind: newKind, brand: sp > 0 ? t.slice(0, sp) : "", model: sp > 0 ? t.slice(sp + 1) : t });
    if ("error" in r) {
      setBusy(r.error);
      return;
    }
    if (!byId.has(r.id)) setExtra([...extra, { id: r.id, label: r.label, kind: r.kind }]);
    if (!fits.some((f) => f.id === r.id)) setFits([...fits, { id: r.id, verified: true }]);
    setBusy(r.existed ? `«${r.label}» уже був у базі — додано його` : `Створено «${r.label}» і додано`);
    setQ("");
  };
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
            <label key={`${type}-${f.name}`} title={f.name} style={{ whiteSpace: "nowrap" }}>
              {f.short}
              {f.name.includes(", мм") && <span className="muted" style={{ whiteSpace: "nowrap" }}> мм</span>}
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
                  inputMode={f.kind === "num" ? "decimal" : undefined}
                  style={{ width: f.kind === "num" ? 90 : 130 }}
                  value={vals[f.name] ?? ""}
                  onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}
                />
              )}
            </label>
          ))}
        </div>
        {!fields.length && <p className="small muted">Для цього типу ще немає полів розмірів — можна лише вказати моделі.</p>}

        <h3 style={{ marginBottom: 4 }}>Підходить до</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          <span style={{ background: "#e3f5e6", border: "1px solid #7cc48a", padding: "0 6px", borderRadius: 4 }}>✓ перевірено</span> — іде на сайт і в опис ·{" "}
          <span style={{ background: "#fff4cc", border: "1px solid #e0b84a", padding: "0 6px", borderRadius: 4 }}>? не перевірено</span> — лише в «Складі». Натисніть на позначку, щоб змінити.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {sorted.map((f) => {
            const v = byId.get(f.id);
            return (
              <span
                key={f.id}
                className="badge"
                style={{
                  display: "inline-flex",
                  gap: 6,
                  alignItems: "center",
                  padding: "4px 8px",
                  background: f.verified ? "#e3f5e6" : "#fff4cc",
                  border: `1px solid ${f.verified ? "#7cc48a" : "#e0b84a"}`,
                  color: "#222",
                }}
              >
                <input type="hidden" name="fit" value={`${f.id}|${f.verified ? 1 : 0}`} />
                <button
                  type="button"
                  className="btn sm"
                  style={{ background: f.verified ? "#2e9e4f" : "#d9a400", color: "#fff", borderColor: "transparent", fontWeight: 600 }}
                  title={f.verified ? "Перевірено: модель іде на сайт (фільтр «Модель», сторінки моделей, опис). Натисніть — зробити «не перевірено»" : "Не перевірено: модель НЕ йде на сайт. Натисніть — позначити «перевірено»"}
                  onClick={() => setFits(fits.map((x) => (x.id === f.id ? { ...x, verified: !x.verified } : x)))}
                >
                  {f.verified ? "✓ перевірено" : "? не перевірено"}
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
          {vehicles
            .filter((v) => !have.has(v.id))
            .map((v) => (
              <option key={v.id} value={v.label} />
            ))}
        </datalist>
        {q.trim().length >= 2 && !byLabel.has(q.trim().toLowerCase()) && (
          <div className="small" style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            {similar.length > 0 && (
              <>
                <span className="muted">Уже є:</span>
                {similar.map((v) => (
                  <button key={v.id} type="button" className="btn sm" disabled={have.has(v.id)} onClick={() => { add(v.id); setQ(""); }}>
                    + {v.label}
                  </button>
                ))}
                <span className="muted">· немає потрібного?</span>
              </>
            )}
            {looksEngine ? (
              <button type="button" className="btn sm" onClick={() => create(true)}>
                ＋ Створити двигун «{q.trim().replace(/^двигун\s*/i, "").toUpperCase()}»
              </button>
            ) : (
              <>
                <select value={newKind} onChange={(e) => setNewKind(e.target.value)}>
                  {["мотоцикл", "квадроцикл", "скутер", "мопед", "пітбайк", "мотоблок", "інше"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <button type="button" className="btn sm" onClick={() => create(false)} title="Перше слово — марка, решта — модель">
                  ＋ Створити модель «{q.trim()}»
                </button>
                <button type="button" className="btn sm" onClick={() => create(true)}>
                  ＋ це двигун
                </button>
              </>
            )}
          </div>
        )}
        {busy && <div className="small muted" style={{ marginTop: 4 }}>{busy}</div>}
        <div className="small muted" style={{ marginTop: 4 }}>
          Двигун — пишіть код: «171FMM». Модель — «Марка Модель»: «Tekken 250».
        </div>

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
        <span className="muted">— для однакової деталі іншого бренду; позначаться «не перевірено».</span>
      </form>
    </div>
  );
}
