import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import deli from "@/data/pricelist-deli.json";

export const dynamic = "force-dynamic";

/**
 * Тимчасовий аналіз прайсу іншого оптовика (DELI MOTO): для кожної позиції шукає схожий товар
 * у фіді SKS і серед власних товарів за збігом ключових слів (розміри, бренди, тип деталі).
 * Лише читання, адмін. Відповідь — TSV-текст: ?what=sks|own, ?min=0.5, ?offset, ?limit.
 */
type Row = [string, string, number, string, string];

const W_NUM = 3;
const W_LAT = 2;
const W_CYR = 1;

function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[ʼ'`"«»“”]/g, "")
    .replace(/(\d)\s*[x×х*]\s*(\d)/g, "$1 $2")
    .replace(/(\d),(\d)/g, "$1.$2");
}

const STOP = new Set(["для", "на", "до", "та", "і", "и", "з", "с", "в", "у", "шт", "мм", "mm", "без", "під", "под", "або", "или", "пара", "комплект", "компл", "new"]);

function tokens(s: string): Map<string, number> {
  const out = new Map<string, number>();
  const t = norm(s);
  for (const m of t.matchAll(/\d+(?:\.\d+)?[a-zа-яієї]{0,2}/g)) {
    const v = m[0].replace(/[хx]$/, "");
    if (v.length) out.set(v, W_NUM);
  }
  for (const m of t.matchAll(/[a-z][a-z0-9\-]{1,}/g)) {
    const v = m[0].replace(/-/g, "");
    if (v.length >= 2 && !STOP.has(v)) out.set(v, Math.max(out.get(v) ?? 0, W_LAT));
  }
  for (const m of t.matchAll(/[а-яієїґ]{3,}/g)) {
    const v = m[0].slice(0, 5);
    if (!STOP.has(m[0]) && !out.has(v)) out.set(v, W_CYR);
  }
  return out;
}

function firstCyr(s: string) {
  const m = norm(s).match(/[а-яієїґ]{3,}/);
  return m ? m[0].slice(0, 4) : "";
}

const SYN: Record<string, string> = { звез: "зірк", цепь: "ланц", цеп: "ланц", коло: "коло", камер: "каме", шина: "шина" };

export async function GET(req: Request) {
  const user = await getUser();
  if (!user || user.role !== "admin") return new Response("forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const what = sp.get("what") === "own" ? "own" : "sks";
  const min = Number(sp.get("min") ?? 0.55) || 0.55;
  const offset = Number(sp.get("offset") ?? 0) || 0;
  const limit = Math.min(Number(sp.get("limit") ?? 400) || 400, 3000);

  const targets: { id: string; name: string; price: number; cur: string; extra: string }[] =
    what === "sks"
      ? (
          await db.supplierItem.findMany({
            where: { supplier: { name: { contains: "SKS", mode: "insensitive" } } },
            select: { code: true, name: true, price: true, currency: true, brand: true, qty: true },
          })
        ).map((i) => ({ id: i.code, name: i.name, price: i.price, cur: i.currency, extra: `${i.brand ?? ""}|${i.qty ?? ""}` }))
      : (
          await db.product.findMany({
            where: { deletedAt: null, baseProductId: null },
            select: { sku: true, id: true, name: true, nameTranslate: true, cost: true, price: true },
          })
        ).map((p) => ({ id: p.sku ?? String(p.id), name: `${p.nameTranslate ?? ""} ${p.name}`, price: p.cost, cur: "UAH", extra: String(p.price) }));

  const tTok = targets.map((t) => tokens(t.name));
  const tType = targets.map((t) => firstCyr(t.name));
  const df = new Map<string, number>();
  const index = new Map<string, number[]>();
  tTok.forEach((tk, i) => {
    for (const k of tk.keys()) {
      df.set(k, (df.get(k) ?? 0) + 1);
      const a = index.get(k);
      if (a) a.push(i);
      else index.set(k, [i]);
    }
  });

  const lines: string[] = [];
  let matched = 0;
  const rows = deli as unknown as Row[];
  for (const [code, name, usd, src] of rows) {
    const tk = tokens(name);
    const type0 = firstCyr(name);
    const type = SYN[type0] ?? type0;
    const cand = new Map<number, number>();
    for (const [k, w] of tk) {
      if (w === W_CYR) continue;
      const list = index.get(k);
      if (!list || list.length > 1500) continue;
      for (const i of list) cand.set(i, (cand.get(i) ?? 0) + 1);
    }
    let best = -1;
    let bestScore = 0;
    const sa = [...tk.values()].reduce((a, b) => a + b, 0);
    for (const i of cand.keys()) {
      const tb = tTok[i];
      let common = 0;
      for (const [k, w] of tk) if (tb.has(k)) common += Math.min(w, tb.get(k)!) * (df.get(k)! > 400 ? 0.5 : 1);
      const sb = [...tb.values()].reduce((a, b) => a + b, 0);
      let sc = (2 * common) / (sa + sb);
      const tt = SYN[tType[i]] ?? tType[i];
      if (type && tt && type !== tt) sc *= 0.6;
      if (sc > bestScore) {
        bestScore = sc;
        best = i;
      }
    }
    if (best >= 0 && bestScore >= min) {
      matched++;
      const t = targets[best];
      lines.push([code, src, usd, bestScore.toFixed(2), t.id, t.price, t.cur, t.extra, name.slice(0, 70), t.name.slice(0, 70)].join("\t"));
    }
  }
  const head = `total=${rows.length} matched=${matched} min=${min} what=${what} offset=${offset}`;
  return new Response([head, ...lines.slice(offset, offset + limit)].join("\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
