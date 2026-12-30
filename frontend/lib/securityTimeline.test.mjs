// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { groupSessions, buildTimeline, unacknowledgedFailures, dayLabel, WRONG_CODE } = await import('./securityTimeline.ts')

const at = (day, h, m = 0, s = 0) => new Date(2026, 11, day, h, m, s).toISOString()
const sess = (id, deviceLabel, lastSeenAt, isCurrent = false) => ({ id, deviceLabel, deviceKind: 'desktop', city: null, ip: null, createdAt: lastSeenAt, lastSeenAt, isCurrent, isNewDevice: false })
const ev = (id, createdAt, success, deviceLabel = 'Chrome on Windows', failureReason = success ? null : WRONG_CODE) => ({ id, success, failureReason, deviceLabel, city: null, ip: null, isNewDevice: false, createdAt })

test('sessions group by exact device label and keep their own ids', () => {
  const { current, groups } = groupSessions([
    sess('cur', 'Chrome on Windows', at(30, 10), true),
    sess('a', 'Chrome on Windows', at(29, 9)),
    sess('b', 'Chrome on macOS', at(30, 8)),
    sess('c', 'Chrome on Windows', at(30, 9)),
    sess('d', 'Firefox on Windows', at(28, 9)),
  ])
  assert.equal(current.id, 'cur')
  assert.deepEqual(groups.map(g => [g.label, g.sessions.map(s => s.id)]), [
    ['Chrome on Windows', ['c', 'a']],
    ['Chrome on macOS', ['b']],
    ['Firefox on Windows', ['d']],
  ])
  assert.equal(groups[0].lastActive, at(30, 9))
})

test('no other sessions gives no groups', () => {
  assert.deepEqual(groupSessions([sess('cur', 'Edge on Windows', at(30, 1), true)]).groups, [])
})

test('timeline merges consecutive failures only when reason and device match', () => {
  const now = new Date(2026, 11, 30, 12)
  const days = buildTimeline([
    ev('1', at(30, 11, 0, 5), false),
    ev('2', at(30, 11, 0, 40), false),
    ev('3', at(30, 10, 59, 0), false, 'Chrome on Windows', 'Wrong password or locked'),
    ev('4', at(30, 10, 58), false, 'Firefox on Windows'),
    ev('5', at(30, 10, 57), true),
    ev('6', at(30, 10, 56), false),
    ev('7', at(29, 9), false),
    ev('8', at(27, 9), true),
  ], now)
  assert.deepEqual(days.map(d => d.label), [dayLabel(new Date(2026, 11, 30), now), dayLabel(new Date(2026, 11, 29), now), dayLabel(new Date(2026, 11, 27), now)])
  assert.match(days[0].label, /^Today, /)
  assert.match(days[1].label, /^Yesterday, /)
  assert.deepEqual(days[0].items.map(i => i.events.map(e => e.id)), [['2', '1'], ['3'], ['4'], ['5'], ['6']])
  assert.deepEqual(days[1].items.map(i => i.events.map(e => e.id)), [['7']])
})

test('banner counts only unacknowledged wrong codes in the last 7 days', () => {
  const now = new Date(2026, 11, 30, 12).getTime()
  const events = [
    ev('1', at(30, 11), false),
    ev('2', at(30, 10), false),
    ev('3', at(30, 9), false, 'Chrome on Windows', 'Wrong password or locked'),
    ev('4', at(30, 8), true),
    ev('5', at(20, 8), false),
  ]
  assert.deepEqual(unacknowledgedFailures(events, null, now).map(e => e.id), ['1', '2'])
  assert.deepEqual(unacknowledgedFailures(events, at(30, 10), now).map(e => e.id), ['1'])
  assert.deepEqual(unacknowledgedFailures(events, at(30, 11), now), [])
})
