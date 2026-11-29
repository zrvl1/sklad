import Link from "next/link";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { ua } from "@/lib/names";
import { PART_TYPES } from "@/lib/fitment";
import { copyPartToVehicle } from "../actions";

// Деталі за параметрами: одна і та сама деталь у різних моделях → готові назви карток для опту й роздробу
export default async function PartsByParamsPage({ searchParams }: { searchParams: Promise<{ type?: string; q?: string; only?: string }> }) {
  await requirePerm("products.edit");
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const parts = await db.vehiclePart.findMany({
    where: {
      ...(sp.type ? { type: sp.type } : {}),
      ...(q ? { OR: [{ params: { contains: q, mode: "insensitive" as const } }, { oem: { contains: q, mode: "insensitive" as const } }] } : {}),
    },
    include: {
      vehicle: { select: { id: true, brand: true, model: true } },
      product: { select: { id: true, name: true, nameTranslate: true, sku: true } },
    },
    orderBy: [{ type: "asc" }, { paramsKey: "asc" }],
  });

  const allVehicles = await db.vehicleModel.findMany({ select: { id: true, brand: true, model: true }, orderBy: [{ brand: "asc" }, { model: "asc" }] });
  type G = { firstId: number; type: string; params: string; models: { id: number; brand: string; model: string }[]; products: Map<number, string>; oem: Set<string>; verified: number };
  const groups = new Map<string, G>();
  for (const p of parts) {
    const k = `${p.type}|${p.paramsKey ?? `#${p.id}`}`;
    const g: G = groups.get(k) ?? { firstId: p.id, type: p.type, params: p.params ?? "", models: [], products: new Map<number, string>(), oem: new Set<string>(), verified: 0 };
    if (!g.models.some((m) => m.id === p.vehicle.id)) g.models.push(p.vehicle);
    if (p.product) g.products.set(p.product.id, `${ua(p.product)}${p.product.sku ? ` (${p.product.sku})` : ""}`);
    if (p.oem) g.oem.add(p.oem);
    if (p.verified) g.verified++;
    groups.set(k, g);
  }
  let list = [...groups.values()].sort((a, b) => b.models.length - a.models.length || a.type.localeCompare(b.type));
  if (sp.only === "shared") list = list.filter((g) => g.models.length > 1);
  if (sp.only === "nostock") list = list.filter((g) => !g.products.size);

  // «Lifan KP150, KP200; Kovi Advance 250»
  const modelsLine = (ms: G["models"]) => {
    const byBrand = new Map<string, string[]>();
    for (const m of ms) byBrand.set(m.brand, [...(byBrand.get(m.brand) ?? []), m.model]);
    return [...byBrand.entries()].map(([b, arr]) => `${b} ${arr.join(", ")}`).join("; ");
  };

  return (
    <>
      <div className="toolbar">
        <Link href="/fitment">← Моделі</Link>
        <h1 style={{ margin: 0 }}>Деталі за параметрами</h1>
      </div>
      <p className="small muted">
        Однакові деталі (тип + параметри) з усіх моделей зведені в один рядок. Звідси — назва картки «під модель» для роздробу й SEO та «за параметрами» для
        майстрів і опту. Одна деталь на складі = один товар; картки під різні групи моделей робіть через «Комплекти (картки)».
      </p>
      <form className="row" style={{ marginBottom: 12 }}>
        <select name="type" defaultValue={sp.type ?? ""}>
          <option value="">усі типи</option>
          {PART_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <input name="q" defaultValue={q} placeholder="параметри або маркування" />
        <select name="only" defaultValue={sp.only ?? ""}>
          <option value="">усі</option>
          <option value="shared">лише спільні для кількох моделей</option>
          <option value="nostock">ще немає нашого товару</option>
        </select>
        <button className="btn">Показати</button>
        <span className="small muted">Груп: {list.length}</span>
      </form>
      <table>
        <thead>
          <tr>
            <th>Деталь</th>
            <th>Моделі</th>
            <th>Назви карток</th>
            <th>Наш товар</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((g, i) => {
            const byModel = `${g.type} ${g.params} ${modelsLine(g.models)}`.trim();
            const byParams = `${g.type} ${g.params}`.trim();
            return (
              <tr key={i}>
                <td>
                  <b>{g.type}</b>
                  <div className="small">{g.params || <span className="muted">параметри не вказано</span>}</div>
                  {g.oem.size > 0 && <div className="small muted">{[...g.oem].join(", ")}</div>}
                  {g.verified > 0 && <span className="badge ok">перевірено {g.verified}</span>}
                </td>
                <td className="small">
                  {g.models.map((m, j) => (
                    <span key={m.id}>
                      {j > 0 && ", "}
                      <Link href={`/fitment/${m.id}`}>
                        {m.brand} {m.model}
                      </Link>
                    </span>
                  ))}
                </td>
                <td className="small">
                  <div>
                    <span className="muted">під модель:</span> {byModel}
                  </div>
                  <div>
                    <span className="muted">за параметрами:</span> {byParams}
                  </div>
                </td>
                <td className="small">{g.products.size ? [...g.products.values()].join("; ") : <span className="muted">немає</span>}</td>
                <td>
                  <Link className="btn sm" href={`/fitment/search?q=${encodeURIComponent([g.type.split(" ")[0], g.params].filter(Boolean).join(" "))}`}>
                    Де дешевше
                  </Link>
                  <form action={copyPartToVehicle} style={{ marginTop: 6 }}>
                    <input type="hidden" name="id" value={g.firstId} />
                    <input type="hidden" name="back" value="/fitment/parts" />
                    <select name="vehicleId" defaultValue="" style={{ maxWidth: 160 }}>
                      <option value="" disabled>
                        + ще модель…
                      </option>
                      {allVehicles
                        .filter((o) => !g.models.some((m) => m.id === o.id))
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.brand} {o.model}
                          </option>
                        ))}
                    </select>
                    <button className="btn sm">OK</button>
                  </form>
                </td>
              </tr>
            );
          })}
          {!list.length && (
            <tr>
              <td colSpan={5} className="muted">
                Нічого немає.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
