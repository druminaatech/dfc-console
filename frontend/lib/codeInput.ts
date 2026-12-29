/** Digit-box code entry rules, kept apart from the component so they can be tested. */

/** Write the digits in `text` into `value` starting at box `at`; returns the new value (digits only, no gaps, at most `length`). */
export function fillCode(value: string, at: number, text: string, length = 6): string {
  const clean = text.replace(/\D/g, '')
  if (!clean) return value
  const start = Math.min(at, value.length) // a click past the last digit continues from the end, so there are no gaps
  return (value.slice(0, start) + clean).slice(0, length)
}

/** What was typed into a box that already held `current`: the browser may give "old+new" or "new+old". */
export function typedChar(current: string, raw: string): string {
  if (raw.length === 2 && current) return raw[0] === current ? raw.slice(1) : raw[0]
  return raw
}

/** Backspace in box `i`: clears it, or the one before when it is already empty. Returns [new value, box to focus]. */
export function backspace(value: string, i: number): [string, number] {
  const at = value[i] ? i : i - 1
  if (at < 0) return [value, 0]
  return [value.slice(0, at) + value.slice(at + 1), at]
}
