import Link from "next/link";
import { db } from "@/lib/db";
import { can, requirePerm } from "@/lib/auth";
import { SYSTEMS, loadSystemMap, systemOf } from "@/lib/fitSystems";
import { sameSize } from "@/lib/partParams";
import { compact, matchVehicles, nearSize, numMatch, textMatch, tokenize, type VehLite } from "@/lib/findSearch";
import { Card, findCss, type CardData } from "./Card";
import { cellsOf, loadFindProducts, loadFindVehicles, toCard, vehLabel, type FP } from "./data";

export const dynamic = "force-dynamic";

type SP = Promise<{ q?: string; m?: string; like?: string; stock?: string; cmp?: string }>;

const EXAMPLES = ["region 200", "172FMM", "зірка 428 15", "колодки kovi 300", "датчик M10", "трос газу tekken"];

/** Підбір: один рядок пошуку — модель, двигун, розміри або артикул. Для менеджера й механіка, зручно з телефона */
export default async function FindPage({ searchParams }: { searchParams: SP }) {
  const user = await requirePerm("fitment.view");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 120);
  const mId = Number(sp.m) || 0;
  const likeId = Number(sp.like) || 0;
  const onlyStock = sp.stock === "1";
  const cmp = (sp.cmp ?? "")
    .split(",")
    .map(Number)
    .filter((n) => n > 0)
    .slice(-4);

  const href = (o: Record<string, string | number | undefined | null>) => {
    const base: Record<string, string | number | undefined | null> = { q: q || undefined, m: mId || undefined, like: likeId || undefined, stock: onlyStock ? 1 : undefined, cmp: cmp.join(",") || undefined, ...o };
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(base)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
    const qs = s.toString();
    return `/find${qs ? `?${qs}` : ""}`;
  };
  const cmpHref = (id: number) => href({ cmp: [...cmp.filter((x) => x !== id), id].slice(-4).join(",") });

  const searched = Boolean(q || mId || likeId);
  const [vehicles, products, sysMap]: [VehLite[], FP[], Record<string, string>] = searched
    ? await Promise.all([loadFindVehicles(), loadFindProducts(), loadSystemMap()])
    : [[], [], {}];
  const vById = new Map(vehicles.map((v) => [v.id, v]));
  const keepStock = (p: FP) => !onlyStock || p.qty > 0;
  const byStock = (a: FP, b: FP) => Number(b.qty > 0) - Number(a.qty > 0) || a.type.localeCompare(b.type) || a.label.localeCompare(b.label);

  // ---- результат ----
  let selVeh: VehLite[] = [];
  let chips: VehLite[] = [];
  let groups: { title: string; items: FP[] }[] = [];
  let exact: FP[] = [];
  let near: FP[] = [];
  let fallback = false;
  let likeTarget: FP | null = null;
  let scope: Set<number> | undefined;

  if (likeId) {
    likeTarget = products.find((p) => p.id === likeId) ?? null;
    if (likeTarget) {
      const t = likeTarget;
      const sameType = products.filter((p) => p.id !== t.id && p.type === t.type && keepStock(p));
      exact = sameType.filter((p) => sameSize(t.type, t.params, p.params)).sort(byStock);
      near = sameType.filter((p) => !exact.includes(p) && nearSize(t.type, t.params, p.params)).sort(byStock);
      // без розмірів у шаблоні — та ж деталь на тих самих моделях
      if (!exact.length && !near.length) {
        const vs = new Set(t.fits.map((f) => f.vehicleId));
        near = sameType.filter((p) => p.fits.some((f) => vs.has(f.vehicleId))).sort(byStock);
      }
    }
  } else if (searched) {
    const toks = tokenize(q);
    let used = new Set<number>();
    if (mId && vById.get(mId)) {
      selVeh = [vById.get(mId)!];
      used = matchVehicles(toks, selVeh).used;
      chips = matchVehicles(toks, vehicles).vehicles;
    } else {
      const r = matchVehicles(toks, vehicles);
      used = r.used;
      if (r.vehicles.length === 1) selVeh = r.vehicles;
      else if (r.vehicles.length > 1) {
        chips = r.vehicles;
        selVeh = r.exact && mId !== -1 ? [r.exact] : r.vehicles;
      }
    }
    const rest = toks.filter((_, i) => !used.has(i));
    const words = rest.filter((t) => t.kind !== "num");
    const nums = rest.filter((t) => t.kind === "num").map((t) => t.num!);

    if (selVeh.length) {
      scope = new Set<number>();
      for (const v of selVeh) {
        scope.add(v.id);
        if (v.platformId) scope.add(v.platformId);
      }
    }
    const inScope = (p: FP) => !scope || p.fits.some((f) => scope!.has(f.vehicleId));

    if (selVeh.length && !rest.length) {
      // лише модель — усі її деталі по вузлах
      const items = products.filter((p) => inScope(p) && keepStock(p));
      const bySys = new Map<string, FP[]>();
      for (const p of items) {
        const s = systemOf(p, sysMap);
        bySys.set(s, [...(bySys.get(s) ?? []), p]);
      }
      groups = [...bySys.entries()]
        .sort((a, b) => SYSTEMS.indexOf(a[0] as (typeof SYSTEMS)[number]) - SYSTEMS.indexOf(b[0] as (typeof SYSTEMS)[number]))
        .map(([title, list]) => ({ title, items: list.sort(byStock) }));
    } else {
      const run = (withScope: boolean) => {
        const ex: FP[] = [];
        const ne: FP[] = [];
        for (const p of products) {
          if ((withScope && !inScope(p)) || !keepStock(p) || !textMatch(words, p)) continue;
          const r = numMatch(nums, p);
          if (r === "exact") ex.push(p);
          else if (r === "near") ne.push(p);
        }
        return { ex: ex.sort(byStock), ne: ne.sort(byStock) };
      };
      let r = run(true);
      if (scope && !r.ex.length && !r.ne.length && rest.length) {
        r = run(false);
        fallback = true;
        scope = undefined;
      }
      exact = r.ex;
      near = r.ne;
      // точний артикул чи штрихкод — нагору
      const cq = compact(q);
      const hit = products.find((p) => [p.sku, p.barcode, ...p.codes].some((c) => c && compact(c) === cq));
      if (hit) exact = [hit, ...exact.filter((p) => p.id !== hit.id)];
    }
  }

  const exactShown = exact.slice(0, 80);
  const nearShown = near.slice(0, 40);
  const showCells = can(user, "picking");
  const shownIds = [...exactShown, ...nearShown, ...groups.flatMap((g) => g.items)].map((p) => p.id);
  const cells = showCells ? await cellsOf(shownIds) : undefined;
  const card = (p: FP, isNear = false): CardData => toCard(p, { scope, cells, near: isNear });

  const one = selVeh.length === 1 ? selVeh[0] : null;
  const sameEngine = one?.engine
    ? vehicles.filter((v) => v.id !== one.id && v.kind !== "платформа" && compact(v.engine ?? "") === compact(one.engine!)).slice(0, 30)
    : [];
  const platform = one?.platformId ? vById.get(one.platformId) : null;
  const vPhoto = one ? await db.fitmentPhoto.findFirst({ where: { vehicleId: one.id, partId: null }, select: { id: true } }) : null;

  return (
    <>
      <style>{findCss}</style>
      <h1 style={{ margin: "0 0 8px" }}>Підбір запчастини</h1>
      <form className="fq" action="/find">
        <input type="search" name="q" defaultValue={q} placeholder="Модель, двигун, розміри або артикул" autoFocus={!searched} enterKeyHint="search" />
        {onlyStock && <input type="hidden" name="stock" value="1" />}
        {cmp.length > 0 && <input type="hidden" name="cmp" value={cmp.join(",")} />}
        <button className="btn primary">Знайти</button>
      </form>
      <div className="small" style={{ margin: "6px 0", display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href={href({ stock: onlyStock ? undefined : 1 })}>{onlyStock ? "☑" : "☐"} тільки в наявності</Link>
        <span className="muted">Модель (region 200, CityR 150), двигун (172FMM), розміри (зірка 428 15), артикул чи штрихкод</span>
      </div>

      {cmp.length > 0 && (
        <div className="fcmp">
          <b>Порівняння: {cmp.length}</b>
          <Link className="btn sm primary" href={`/find/compare?ids=${cmp.join(",")}&back=${encodeURIComponent(href({}))}`}>
            Відкрити
          </Link>
          <Link className="small" href={href({ cmp: undefined })}>
            очистити
          </Link>
        </div>
      )}

      {!searched && (
        <div className="panel">
          <div className="small muted" style={{ marginBottom: 6 }}>
            Приклади:
          </div>
          <div className="fchips">
            {EXAMPLES.map((e) => (
              <Link key={e} href={`/find?q=${encodeURIComponent(e)}`}>
                {e}
              </Link>
            ))}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Не знаєш, що за деталь? Введи лише модель — покажу всі її деталі по вузлах (двигун, гальма, привід…) з фото. Знайшов схожу — «Схожі» покаже деталі з
            такими ж або близькими розмірами, «+ Порівняти» — поруч із фото й розмірами, а там можна додати своє фото з телефона.
          </p>
        </div>
      )}

      {chips.length > 1 && (
        <div className="fchips">
          {chips.slice(0, 40).map((v) => (
            <Link key={v.id} href={href({ m: v.id })} className={(mId ? mId === v.id : selVeh.length === 1 && selVeh[0].id === v.id) ? "on" : ""}>
              {vehLabel(v)}
              {v.engine ? ` · ${v.engine}` : ""}
            </Link>
          ))}
          {selVeh.length === 1 && (
            <Link href={href({ m: -1 })}>усі {chips.length}</Link>
          )}
        </div>
      )}

      {one && (
        <div className="panel" style={{ display: "flex", gap: 12, alignItems: "center", padding: 10 }}>
          {vPhoto && <img src={`/fitment-photo/${vPhoto.id}`} alt="" style={{ width: 90, height: 70, objectFit: "cover", borderRadius: 6 }} />}
          <div>
            <b style={{ fontSize: 16 }}>{vehLabel(one)}</b>
            <div className="small">
              {one.engine && (
                <>
                  двигун <Link href={`/find?q=${encodeURIComponent(one.engine)}`}>{one.engine}</Link>
                </>
              )}
              {one.aliases && <span className="muted"> · також: {one.aliases}</span>}
              {platform && <span className="muted"> · платформа {platform.model}</span>}
            </div>
            {sameEngine.length > 0 && (
              <div className="small muted">
                той самий двигун:{" "}
                {sameEngine.map((v, i) => (
                  <span key={v.id}>
                    {i > 0 && ", "}
                    <Link href={`/find?q=${encodeURIComponent(`${v.brand} ${v.model}`)}&m=${v.id}`}>{vehLabel(v)}</Link>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {likeId > 0 && !likeTarget && <p className="muted">Товар не знайдено.</p>}
      {likeTarget && (
        <>
          <h2 className="fsys">Схожі на «{likeTarget.label}»</h2>
          <div className="small muted">
            {likeTarget.type}
            {likeTarget.size ? ` · ${likeTarget.size}` : " · розміри не заповнені — порівнюю за моделями"}
          </div>
          <div className="fgrid">
            <Card c={toCard(likeTarget, { cells })} cmpHref={cmpHref(likeTarget.id)} inCmp={cmp.includes(likeTarget.id)} />
          </div>
        </>
      )}

      {groups.length > 0 && (
        <>
          <div className="small muted">
            Деталей для цієї {selVeh.length > 1 ? `групи (${selVeh.length} моделей)` : "моделі"}: {groups.reduce((s, g) => s + g.items.length, 0)}. ✓ — перевірено, ? — ще ні.
          </div>
          {groups.map((g) => (
            <div key={g.title}>
              <h2 className="fsys">
                {g.title} <span className="small muted">({g.items.length})</span>
              </h2>
              <div className="fgrid">
                {g.items.map((p) => (
                  <Card key={p.id} c={card(p)} cmpHref={cmpHref(p.id)} inCmp={cmp.includes(p.id)} />
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {searched && !groups.length && (
        <>
          {fallback && <div className="panel small">Серед деталей цієї моделі такого немає. Нижче — те, що підходить за назвою й розмірами без прив’язки до моделі: звір фото й розміри.</div>}
          {exactShown.length > 0 && (
            <>
              <h2 className="fsys">
                {likeTarget ? "Такі ж розміри" : "Знайдено"} <span className="small muted">({exact.length})</span>
              </h2>
              <div className="fgrid">
                {exactShown.map((p) => (
                  <Card key={p.id} c={card(p)} cmpHref={cmpHref(p.id)} inCmp={cmp.includes(p.id)} />
                ))}
              </div>
            </>
          )}
          {nearShown.length > 0 && (
            <>
              <h2 className="fsys">
                {likeTarget && !likeTarget.size ? "Та ж деталь на тих самих моделях" : "Близькі розміри — звір перед продажем"}{" "}
                <span className="small muted">({near.length})</span>
              </h2>
              <div className="fgrid">
                {nearShown.map((p) => (
                  <Card key={p.id} c={card(p, !likeTarget || Boolean(likeTarget.size))} cmpHref={cmpHref(p.id)} inCmp={cmp.includes(p.id)} />
                ))}
              </div>
            </>
          )}
          {!exact.length && !near.length && (likeTarget || q) && (
            <p className="muted">Нічого не знайдено. Спробуй коротше: лише модель, або тип деталі й один розмір.</p>
          )}
        </>
      )}
    </>
  );
}
