import { can, getUser } from "@/lib/auth";
import { modelsLine, partGroups } from "@/lib/fitmentGroups";

export const dynamic = "force-dynamic";

// Деталі за параметрами для закупки ящиками / запиту на завод: CSV для Excel (роздільник «;», BOM для кирилиці)
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return new Response("unauthorized", { status: 401 });
  if (!can(user, "products.edit")) return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const cover = Math.min(Math.max(Number(sp.get("cover")) || 90, 7), 365);
  const { list, days } = await partGroups({
    m: sp.get("m") ?? undefined,
    q: sp.get("q") ?? undefined,
    type: sp.get("type") ?? undefined,
    only: sp.get("only") ?? undefined,
    sort: sp.get("sort") ?? undefined,
    cover,
  });
  const showCost = can(user, "costs");

  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const dec = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");
  const head = [
    "Тип",
    "Параметри",
    "Маркування / OEM",
    "Моделей",
    "Підходить до",
    "Платформи",
    "Наш товар",
    "Артикул",
    `Продано за ${days} дн.`,
    "Залишок",
    `Дозамовити на ${cover} дн., шт`,
    ...(showCost ? ["Собівартість, грн", "Сума, грн"] : []),
    "Фото",
    "Перевірено",
  ];
  const rows = list.map((g) => [
    g.type,
    g.params,
    g.oem.join(", "),
    g.modelCount,
    modelsLine(g.models),
    g.models
      .filter((x) => x.platform)
      .map((x) => `${x.brand} ${x.model}`)
      .join(", "),
    g.products.map((p) => p.label).join(" | "),
    g.products.map((p) => p.sku ?? "").join(" | "),
    g.qty,
    g.products.length ? g.stock : "",
    g.needQty || "",
    ...(showCost ? [g.cost ? dec(g.cost) : "", g.needSum ? dec(g.needSum) : ""] : []),
    g.photos,
    g.verified ? "так" : "",
  ]);
  const csv = "﻿" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="detali-zakupka.csv"` },
  });
}
