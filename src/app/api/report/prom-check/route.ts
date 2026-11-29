import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const TR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", ґ: "g", д: "d", е: "e", є: "ye", ё: "e", ж: "zh", з: "z", и: "i", і: "i", ї: "yi", й: "j", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};
const slug = (s: string) =>
  s
    .toLowerCase()
    .split("")
    .map((c) => TR[c] ?? c)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * Перевірка сторінок 404 з Search Console для cranemoto.com (лише читання, адмін).
 * POST {items: [[promId, slug], …]} → чи існує товар з таким ID на Prom зараз, і чи є новий товар зі схожою назвою (видалено й створено заново).
 */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user || user.role !== "admin") return new Response("forbidden", { status: 403 });
  const { items } = (await req.json()) as { items: [string, string][] };
  const links: { promId: string; name: string | null; externalId: string | null; presence: string | null }[] = await db.promLink.findMany({
    select: { promId: true, name: true, externalId: true, presence: true },
  });
  const byId = new Map(links.map((l) => [l.promId, l]));
  const slugs = links.map((l) => ({ l, s: slug(l.name ?? "") }));
  let exist = 0;
  let recreated = 0;
  let gone = 0;
  const byPrefix = new Map<string, number>();
  const samplesRe: string[] = [];
  const samplesGone: string[] = [];
  for (const [id, sl] of items) {
    byPrefix.set(id.slice(0, 3), (byPrefix.get(id.slice(0, 3)) ?? 0) + 1);
    if (byId.has(id)) {
      exist++;
      continue;
    }
    const hit = slugs.find((x) => sl.length >= 8 && x.s.startsWith(sl));
    if (hit) {
      recreated++;
      if (samplesRe.length < 12) samplesRe.push(`${id} ${sl} → ${hit.l.promId} ${hit.l.presence ?? ""}`);
    } else {
      gone++;
      if (samplesGone.length < 12) samplesGone.push(`${id} ${sl}`);
    }
  }
  const ids = links.map((l) => Number(l.promId)).sort((a, b) => a - b);
  return Response.json({ total: items.length, exist, recreated, gone, promNow: links.length, promIdMin: ids.at(0), promIdMax: ids.at(-1), samplesRe, samplesGone });
}
