import type { DateFormat } from "@/domain/mapping";

type Parts = { year: string; month: string; day: string };

const PATTERNS: Record<DateFormat, { regex: RegExp; pick: (m: string[]) => Parts }> = {
  "YYYY-MM-DD": { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, pick: ymd },
  "YYYY/MM/DD": { regex: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, pick: ymd },
  "YYYY.MM.DD": { regex: /^(\d{4})\.(\d{1,2})\.(\d{1,2})$/, pick: ymd },
  YYYYMMDD: { regex: /^(\d{4})(\d{2})(\d{2})$/, pick: ymd },
  "YYYY年M月D日": { regex: /^(\d{4})年(\d{1,2})月(\d{1,2})日$/, pick: ymd },
  "MM/DD/YYYY": {
    regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    pick: (m) => ({ month: m[1] ?? "", day: m[2] ?? "", year: m[3] ?? "" }),
  },
};

function ymd(m: string[]): Parts {
  return { year: m[1] ?? "", month: m[2] ?? "", day: m[3] ?? "" };
}

// Date を使うと実行環境のタイムゾーンで日付がずれうる。数値だけで検査して決定論を保つ。
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isRealDate(year: number, month: number, day: number): boolean {
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

/** 書式に合い実在する日付なら YYYY-MM-DD を返す。それ以外は null。 */
export function parseDate(value: string, format: DateFormat): string | null {
  const { regex, pick } = PATTERNS[format];
  const match = regex.exec(value);
  if (match === null) return null;
  const { year, month, day } = pick(match);
  if (!isRealDate(Number(year), Number(month), Number(day))) return null;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && parseDate(value, "YYYY-MM-DD") !== null;
}
