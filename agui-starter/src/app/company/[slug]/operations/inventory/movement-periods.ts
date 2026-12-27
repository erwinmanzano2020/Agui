import { addPlanningDays } from "../stock-planning/forecast";

export type MovementWindow = { id: string; label: string; start: string; end: string; caption: string };
type MovementDates = { from?: string; to?: string; compareFrom?: string; compareTo?: string };

const manilaDay = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Manila" });
const dateLabel = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const timeLabel = new Intl.DateTimeFormat("en-PH", { timeStyle: "short", timeZone: "Asia/Manila" });
const midnight = (date: string) => date + "T00:00:00+08:00";
const formatDay = (date: string) => dateLabel.format(new Date(date + "T00:00:00Z"));

function range(id: string, label: string, from: string, to: string, today: string, now: Date): MovementWindow {
  return { id, label, start: midnight(from), end: to === today ? now.toISOString() : midnight(addPlanningDays(to, 1)),
    caption: from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}` };
}

function validDate(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function movementPeriods(now: Date, dates: MovementDates) {
  const today = manilaDay.format(now);
  const yesterday = addPlanningDays(today, -1);
  const sameWeekday = addPlanningDays(today, -7);
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  const monday = addPlanningDays(today, -((weekday + 6) % 7));
  const monthStart = today.slice(0, 7) + "-01";
  const lastMonthEnd = addPlanningDays(monthStart, -1);
  const sameCutoff = new Date(+now - 7 * 86400000);
  const windows: MovementWindow[] = [
    { ...range("today", "Today", today, today, today, now), caption: `${formatDay(today)} · through ${timeLabel.format(now)}` },
    range("yesterday", "Yesterday", yesterday, yesterday, today, now),
    { ...range("weekday", "Same weekday last week", sameWeekday, sameWeekday, today, now),
      end: sameCutoff.toISOString(), caption: `${formatDay(sameWeekday)} · through ${timeLabel.format(sameCutoff)}` },
    range("week", "Last week", addPlanningDays(monday, -7), addPlanningDays(monday, -1), today, now),
    range("month", "Last month", lastMonthEnd.slice(0, 7) + "-01", lastMonthEnd, today, now),
  ];
  const { from, to, compareFrom, compareTo } = dates;
  if (!from && !to && !compareFrom && !compareTo) return { today, windows };
  const valid = (a?: string, b?: string) => validDate(a) && validDate(b) && !!a && !!b
    && a >= "2000-01-01" && a <= b && b <= today && Date.parse(b) - Date.parse(a) < 31 * 86400000;
  if (!valid(from, to) || !valid(compareFrom, compareTo)) {
    return { today, windows, error: "Enter both date ranges. Each range can have up to 31 days and end today or earlier." };
  }
  return { today, windows: [
    ...windows, range("selected", "Selected period", from!, to!, today, now),
    range("comparison", "Compare with", compareFrom!, compareTo!, today, now),
  ] };
}
