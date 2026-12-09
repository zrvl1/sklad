/** База сумісності: моделі техніки та їхні деталі */

export const VEHICLE_KINDS = ["мотоцикл", "мопед", "скутер", "мотоблок", "культиватор", "мінітрактор", "квадроцикл", "пітбайк", "генератор", "інше", "платформа"];

export const PART_TYPES = [
  "Зірка передня",
  "Зірка задня",
  "Ланцюг привідний",
  "Колодки передні",
  "Колодки задні",
  "Диск гальмівний передній",
  "Диск гальмівний задній",
  "Фільтр масляний",
  "Фільтр повітряний",
  "Фільтр паливний",
  "Свічка запалювання",
  "Трос газу",
  "Трос зчеплення",
  "Трос спідометра",
  "Трос гальма",
  "Привід спідометра",
  "Важіль зчеплення",
  "Важіль гальма",
  "Ручка газу",
  "Дзеркала",
  "Лампа фари",
  "Акумулятор",
  "Шина передня",
  "Шина задня",
  "Камера",
  "Слайдер ланцюга",
  "Демпферні гумки",
  "Сальники вилки",
  "Амортизатор задній",
  "Підніжки",
  "Лапка КПП",
  "Карбюратор",
  "Поршнева група",
  "Прокладки двигуна",
  "Ремінь",
  "Фреза",
  "Колесо",
  "Глушник",
  "Інше",
];

/** «428 X 15, шліци 20мм» → «428x15шліци20мм» — щоб однакові параметри, записані по-різному, групувались */
export function paramsKey(p: string | null | undefined): string | null {
  const s = (p ?? "")
    .toLowerCase()
    .replace(/[×хx*]/g, "x")
    .replace(/[,;:]/g, " ")
    .replace(/\s+/g, "")
    .trim();
  return s || null;
}

/** Рядки «Тип: параметри [; маркування]» з блокнота → деталі */
export function parsePartLines(text: string): { type: string; params: string | null; oem: string | null }[] {
  const out: { type: string; params: string | null; oem: string | null }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(.+?)\s*[:—–-]\s+(.+)$/.exec(line) ?? /^(.+?):(.+)$/.exec(line);
    const type = (m ? m[1] : line).trim();
    let rest = m ? m[2].trim() : "";
    let oem: string | null = null;
    const o = /\[(.+?)\]\s*$/.exec(rest);
    if (o) {
      oem = o[1].trim();
      rest = rest.slice(0, o.index).trim();
    }
    // тип з великої літери, як у списку
    const known = PART_TYPES.find((t) => t.toLowerCase() === type.toLowerCase());
    out.push({ type: known ?? type.charAt(0).toUpperCase() + type.slice(1), params: rest || null, oem });
  }
  return out;
}

export const vehicleTitle = (v: { brand: string; model: string; years?: string | null }) => `${v.brand} ${v.model}${v.years ? ` (${v.years})` : ""}`;
