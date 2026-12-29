import { endOfMonth, format, parseISO, startOfMonth, subDays, subMonths } from 'date-fns'

const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
const pretty = (s: string) => format(parseISO(s), 'dd MMM yyyy')

export interface DatePreset { label: string; from: string; to: string }

/** Date shortcuts for report filters. The Indian financial year starts on 1 April. */
export function datePresets(now: Date): DatePreset[] {
  const today = ymd(now)
  const lastMonth = subMonths(startOfMonth(now), 1)
  const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
  return [
    { label: 'Today', from: today, to: today },
    { label: 'This month', from: ymd(startOfMonth(now)), to: today },
    { label: 'Last month', from: ymd(lastMonth), to: ymd(endOfMonth(lastMonth)) },
    { label: 'This financial year', from: `${fyYear}-04-01`, to: today },
  ]
}

/** The 1st of the month `days` ago, so a month-by-month report does not open with a part month. */
export const firstOfMonthBefore = (now: Date, days: number) => ymd(startOfMonth(subDays(now, days)))

/** Spreadsheets run text starting with these as a formula, so a typed name must not start one. */
export const csvSafe = (value: any) =>
  typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value

/** The heading on a printed report: without its period and branch, paper can be read as the wrong day. */
export function reportHeading(
  title: string,
  { from, to, date, branch, showsDates, filters = [] }: { from?: string; to?: string; date?: string; branch?: string; showsDates?: boolean; filters?: string[] },
) {
  const period = date ? pretty(date)
    : from && to ? `${pretty(from)} to ${pretty(to)}`
    : from ? `From ${pretty(from)}`
    : to ? `Up to ${pretty(to)}`
    : showsDates ? 'All dates' : ''
  return [title, period, branch, ...filters].filter(Boolean).join(' | ')
}
