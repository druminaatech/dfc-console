import { materialSymbols } from '@/lib/fonts'

/**
 * Material Symbols Rounded icon (self-hosted subset in lib/fonts.ts; add new icon names there).
 * Fixed square box + explicit opsz/wght: browsers otherwise pick different optical sizes,
 * so the same icon rendered larger/smaller (and off-centre) depending on the screen and browser.
 */
export function MaterialIcon({ name, fill = false, size = 20, className = '' }: { name: string; fill?: boolean; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`${materialSymbols.className} !inline-flex items-center justify-center shrink-0 select-none overflow-hidden !leading-none
                  whitespace-nowrap normal-case not-italic tracking-normal antialiased [direction:ltr] [font-feature-settings:'liga'] [font-optical-sizing:none] [transition:font-variation-settings_150ms,transform_200ms_ease] motion-reduce:[transition:none] ${className}`}
      style={{
        fontSize: size, width: size, height: size, minWidth: size,
        fontVariationSettings: `'FILL' ${fill ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' ${Math.min(24, Math.max(20, size))}`,
      }}
    >
      {name}
    </span>
  )
}
