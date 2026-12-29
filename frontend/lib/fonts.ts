import { Manrope, JetBrains_Mono, Noto_Sans_Gujarati } from 'next/font/google'
import localFont from 'next/font/local'

// Material Symbols Rounded, self-hosted and cut down to the icons we use (21 KB instead of 3 MB from Google at runtime,
// which showed icon names as text on slow or blocked connections).
// shortcut: a new icon name shows as text until it is added here. Regenerate: fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..24,400,0..1,0&icon_names=<sorted,comma,list>
// Icons: account_balance account_balance_wallet arrow_back badge bar_chart calculate calendar_month category check check_circle
// chevron_right close contacts content_copy credit_card currency_rupee database event expand_more fingerprint flag group help
// history left_panel_close link_off list_alt location_city login logout map note_add payments pending_actions person_add pin_drop
// point_of_sale receipt_long report search settings space_dashboard speed store task_alt verified_user warning
export const materialSymbols = localFont({
  src: '../app/fonts/MaterialSymbolsRounded-subset.woff2',
  weight: '400',
  display: 'block',
  adjustFontFallback: false,
})

// Shared by the login page, sidebar and 404 page so each font is only bundled once
export const manrope = Manrope({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], display: 'swap' })
// Gujarati loan documents. Bundled with the app at build time: the old runtime @import from Google could fail
// on a slow or blocked connection and print Gujarati papers in the wrong font or as boxes.
export const notoGujarati = Noto_Sans_Gujarati({ subsets: ['gujarati'], weight: ['400', '600', '700'], display: 'block' })
/** Font stack for Gujarati text on the documents */
export const GU_FONT = `${notoGujarati.style.fontFamily}, Arial, sans-serif`
export const jetbrainsMono =JetBrains_Mono({ subsets: ['latin'], weight: ['500'], display: 'swap' })
