// 서버 시각("YYYY-MM-DD HH:MM")은 모두 한국 시간이라 시간대 표기 없이 읽기 쉬운 말로 바꾼다.

function hourLabel(hour: number): string {
  if (hour === 0) return "밤 12시";
  if (hour < 6) return `새벽 ${hour}시`;
  if (hour < 12) return `오전 ${hour}시`;
  if (hour === 12) return "낮 12시";
  return `오후 ${hour - 12}시`;
}

// "2026-11-03" → "11월 3일"
export function formatDay(time: string, showYear = false): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(time);
  return match
    ? `${showYear ? `${match[1]}년 ` : ""}${Number(match[2])}월 ${Number(match[3])}일`
    : time;
}

// "2026-11-03 09:00" → "11월 3일 오전 9시"
export function formatHour(time: string, showYear = false): string {
  const match = /^\d{4}-\d{2}-\d{2} (\d{2})/.exec(time);
  return match
    ? `${formatDay(time, showYear)} ${hourLabel(Number(match[1]))}`
    : time;
}

// 연도가 바뀌는 기간만 연도를 붙인다. "9월 13일~11월 3일"
export function formatPeriod(since: string, until: string): string {
  const showYear = since.slice(0, 4) !== until.slice(0, 4);
  return `${formatDay(since, showYear)}~${formatDay(until, showYear)}`;
}

// since부터 until까지 양 끝을 포함한 시간 수. 둘 다 한국 시간이라 UTC로 읽어도 차이는 같다.
export function hoursBetween(since: string, until: string): number {
  const toMs = (time: string) => Date.parse(`${time.replace(" ", "T")}:00Z`);
  return Math.round((toMs(until) - toMs(since)) / (60 * 60 * 1000)) + 1;
}

// since부터 until까지 양 끝 날짜를 포함한 일수.
export function daysBetween(since: string, until: string): number {
  const toDayMs = (time: string) =>
    Date.parse(`${time.slice(0, 10)}T00:00:00Z`);
  return (
    Math.round((toDayMs(until) - toDayMs(since)) / (24 * 60 * 60 * 1000)) + 1
  );
}

// 2~5일은 고유어(이틀·사흘·나흘·닷새)로, 그 외에는 "N일"로 돌려준다.
export function koreanDays(days: number): string {
  if (days === 2) return "이틀";
  if (days === 3) return "사흘";
  if (days === 4) return "나흘";
  if (days === 5) return "닷새";
  return `${days}일`;
}

// "2026-12-05 ...", "2026-12-07 ..." → "2026. 12. 05 – 12. 07"
export function formatDotDateRange(since: string, until: string): string {
  const s = /^(\d{4})-(\d{2})-(\d{2})/.exec(since);
  const u = /^(\d{4})-(\d{2})-(\d{2})/.exec(until);
  if (!s || !u) return "";
  const start = `${s[1]}. ${s[2]}. ${s[3]}`;
  if (s[1] === u[1] && s[2] === u[2] && s[3] === u[3]) return start;
  const end = s[1] === u[1] ? `${u[2]}. ${u[3]}` : `${u[1]}. ${u[2]}. ${u[3]}`;
  return `${start} – ${end}`;
}
