// Pure helpers for Settings > Security: device groups, the activity timeline and the failed-code banner.

export type Session = { id: string; deviceLabel: string; deviceKind: string; city: string | null; ip: string | null; createdAt: string; lastSeenAt: string; isCurrent: boolean; isNewDevice: boolean }
export type SignIn = { id: string; success: boolean; failureReason: string | null; deviceLabel: string; city: string | null; ip: string | null; isNewDevice: boolean; createdAt: string }
export type DeviceGroup = { label: string; sessions: Session[]; lastActive: string }
export type TimelineItem = { key: string; events: SignIn[] }
export type TimelineDay = { key: string; label: string; items: TimelineItem[] }

export const WRONG_CODE = 'Wrong verification code' // the coarse reason /auth/logins/mine sends for BAD_SECOND_FACTOR
export const BANNER_WINDOW_MS = 7 * 86_400_000

const time = (d: string) => new Date(d).getTime()
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** Other sessions grouped by exact device label, so different browsers or systems never share a group. */
export function groupSessions(sessions: Session[]): { current: Session | null; groups: DeviceGroup[] } {
  const groups = new Map<string, Session[]>()
  for (const s of sessions) {
    if (s.isCurrent) continue
    groups.set(s.deviceLabel, [...(groups.get(s.deviceLabel) ?? []), s])
  }
  return {
    current: sessions.find(s => s.isCurrent) ?? null,
    groups: [...groups].map(([label, list]) => {
      const sorted = [...list].sort((a, b) => time(b.lastSeenAt) - time(a.lastSeenAt))
      return { label, sessions: sorted, lastActive: sorted[0].lastSeenAt }
    }).sort((a, b) => time(b.lastActive) - time(a.lastActive)),
  }
}

/** "Today, 30 Dec", "Yesterday, 29 Dec", then "27 Dec 2026". */
export function dayLabel(d: Date, now = new Date()): string {
  const short = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dayKey(d) === dayKey(now)) return `Today, ${short}`
  if (dayKey(d) === dayKey(yesterday)) return `Yesterday, ${short}`
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Newest first, by day; consecutive failures merge only when reason and device both match. */
export function buildTimeline(events: SignIn[], now = new Date()): TimelineDay[] {
  const days: TimelineDay[] = []
  for (const e of [...events].sort((a, b) => time(b.createdAt) - time(a.createdAt))) {
    const d = new Date(e.createdAt)
    let day = days[days.length - 1]
    if (day?.key !== dayKey(d)) days.push(day = { key: dayKey(d), label: dayLabel(d, now), items: [] })
    const last = day.items[day.items.length - 1]?.events[0]
    if (last && !e.success && !last.success && last.failureReason === e.failureReason && last.deviceLabel === e.deviceLabel) {
      day.items[day.items.length - 1].events.push(e)
    } else day.items.push({ key: e.id, events: [e] })
  }
  return days
}

/** Wrong-code failures in the last 7 days that are newer than the acknowledged time. */
export const unacknowledgedFailures = (events: SignIn[], ackedAt: string | null, now = Date.now()) =>
  events.filter(e => !e.success && e.failureReason === WRONG_CODE
    && now - time(e.createdAt) <= BANNER_WINDOW_MS && (!ackedAt || time(e.createdAt) > time(ackedAt)))
