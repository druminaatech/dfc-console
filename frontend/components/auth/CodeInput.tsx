'use client'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { fillCode, typedChar, backspace } from '@/lib/codeInput'

export type CodeInputHandle = { focus: () => void; shake: () => void }

type Props = {
  value: string
  onChange: (v: string) => void
  /** Called once all digits are filled, by typing or pasting */
  onComplete?: (v: string) => void
  length?: number
  invalid?: boolean
  disabled?: boolean
  autoFocus?: boolean
  /** id of the visible label / hint, read out for the whole group */
  labelledBy?: string
  describedBy?: string
}

/** One box per digit: typing moves on, Backspace moves back, arrows move, and a pasted or autofilled code fills every box. */
export const CodeInput = forwardRef<CodeInputHandle, Props>(function CodeInput(
  { value, onChange, onComplete, length = 6, invalid, disabled, autoFocus, labelledBy, describedBy }, ref,
) {
  const boxes = useRef<(HTMLInputElement | null)[]>([])
  const group = useRef<HTMLDivElement>(null)
  const digits = Array.from({ length }, (_, i) => value[i] ?? '')
  const focusAt = (i: number) => boxes.current[Math.max(0, Math.min(length - 1, i))]?.focus()

  useImperativeHandle(ref, () => ({
    focus: () => focusAt(Math.min(value.length, length - 1)),
    shake: () => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      group.current?.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }],
        { duration: 320, easing: 'ease-out' },
      )
    },
  }))

  // Write `text` starting at box `at`, then move focus and report completion
  const put = (at: number, text: string) => {
    const next = fillCode(value, at, text, length)
    if (next === value) return
    onChange(next)
    focusAt(next.length)
    if (next.length === length) onComplete?.(next)
  }

  const onKeyDown = (i: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault()
      const [next, at] = backspace(value, i)
      if (next !== value) onChange(next)
      focusAt(at)
    } else if (e.key === 'ArrowLeft') { e.preventDefault(); focusAt(i - 1) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); focusAt(i + 1) }
  }

  return (
    <div ref={group} role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} className="flex items-center justify-center gap-2 sm:gap-2.5">
      {digits.map((d, i) => (
        <span key={i} className="contents">
          {i === length / 2 && <span aria-hidden className="w-2 sm:w-3 h-0.5 rounded bg-[#d6d5e0] dark:bg-[#3a3948]" />}
          <input
            ref={el => { boxes.current[i] = el }}
            value={d}
            disabled={disabled}
            autoFocus={autoFocus && i === 0}
            inputMode="numeric"
            pattern="\d*"
            // Lets phones and password managers offer the code; the full value lands in the first box and is spread out
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            maxLength={i === 0 ? length : 1}
            aria-label={`Digit ${i + 1} of ${length}`}
            aria-invalid={invalid || undefined}
            onFocus={e => e.target.select()}
            onKeyDown={onKeyDown(i)}
            onPaste={e => { e.preventDefault(); put(i, e.clipboardData.getData('text')) }}
            onChange={e => put(i, typedChar(d, e.target.value))}
            className={`h-14 w-11 sm:h-16 sm:w-[52px] rounded-xl border-2 bg-white text-center text-2xl font-bold tabular-nums text-[#16151f] caret-[#4f46e5]
              outline-none transition-[border-color,box-shadow,background-color] disabled:opacity-60
              focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15
              dark:bg-[#17161f] dark:text-[#ecebf3]
              ${invalid ? 'border-[#dc2626] bg-red-50/60 dark:bg-red-950/30' : d ? 'border-[#a5a1f0] dark:border-[#4b4794]' : 'border-[#e3e2ea] dark:border-[#2c2b38]'}`}
          />
        </span>
      ))}
    </div>
  )
})
