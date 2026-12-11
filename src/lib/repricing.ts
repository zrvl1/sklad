/** Пропозиції підвищення цін (спільні для сторінки «Переоцінка» і звіту) */
const roundUp = (v: number) => (v >= 100 ? Math.ceil(v / 10) * 10 : Math.ceil(v));

/**
 * Кандидати на підвищення ціни (лише пропозиція — ціну міняє власник):
 *  • ходовий: продано ≥ 5 шт за 90 роб. днів → +10%;
 *  • дешевий: ціна до 200 грн і є продажі → +10%, але не менше +10 грн;
 *  • низька маржа: < 25% (з комісією Prom) і є продажі → до 30%.
 * Береться найбільша з пропозицій, не більше +25% до поточної ціни. Без продажів за 90 днів — не підвищуємо.
 */
export function raiseSuggestion(r: { price: number; cost: number; promPct: number | null; worst: number | null; sold: number }) {
  if (!(r.price > 0) || r.sold <= 0) return null;
  const why: string[] = [];
  let best = r.price;
  if (r.sold >= 5) {
    best = Math.max(best, r.price * 1.1);
    why.push(`ходовий (${r.sold} шт за 90 дн)`);
  }
  if (r.price < 200) {
    best = Math.max(best, r.price * 1.1, r.price + 10);
    why.push("дешевий, до 200 грн");
  }
  if (r.worst !== null && r.worst < 25 && r.cost > 0) {
    const k = 1 - 0.3 - (r.promPct ?? 0) / 100;
    if (k > 0) best = Math.max(best, r.cost / k);
    why.push(`маржа ${Math.round(r.worst)}%`);
  }
  if (!why.length) return null;
  const price = roundUp(Math.min(best, r.price * 1.25));
  return price > r.price ? { price, reason: why.join(" · ") } : null;
}

