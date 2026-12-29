// Sizes the loan documents to the paper picked on the documents page, on screen and in print.

export type PaperId = 'a4' | 'a3' | 'a5' | 'a6' | 'letter' | 'legal'

export const PAPER_OPTIONS: { value: PaperId; label: string; size: [number, number] }[] = [
  { value: 'a4', label: 'A4', size: [210, 297] },
  { value: 'a3', label: 'A3', size: [297, 420] },
  { value: 'a5', label: 'A5', size: [148, 210] },
  { value: 'a6', label: 'A6', size: [105, 148] },
  { value: 'letter', label: 'Letter', size: [216, 279] },
  { value: 'legal', label: 'Legal', size: [216, 356] },
]

/** Documents are laid out 210 mm wide (A4) and then scaled to the paper. */
export const DESIGN_WIDTH_MM = 210
/** Below this the body text is under about 6pt: still printed, but staff are warned. */
export const MIN_READABLE_SCALE = 0.6
// A hair under the page height, so rounding in the print engine never pushes a line onto a blank second page
const FIT_SAFETY = 0.98

// Long documents that flow over pages: [paper width up to (mm), scale]; never below 0.7 so text stays readable.
const SCALE_STEPS: [number, number][] = [[125, 0.7], [160, 0.85], [235, 1], [310, 1.3], [430, 1.7]]
const LARGEST_SCALE = 2.2

export const scaleForWidth = (widthMm: number) => SCALE_STEPS.find(([upTo]) => widthMm <= upTo)?.[1] ?? LARGEST_SCALE

/** Width and height in mm; A4 for an unknown id. */
export const paperDimensions = (id: PaperId): [number, number] =>
  PAPER_OPTIONS.find(o => o.value === id)?.size ?? [210, 297]

/**
 * The scale that puts a whole document on one sheet: as wide as the paper allows, and smaller when it is too tall.
 * `contentMm` is the document's height when laid out at DESIGN_WIDTH_MM; unknown (0) means width alone decides.
 */
export function fitScale(contentMm: number, [widthMm, heightMm]: [number, number]): number {
  const byWidth = widthMm / DESIGN_WIDTH_MM
  if (!(contentMm > 0)) return byWidth
  return Math.min(byWidth, (heightMm / contentMm) * FIT_SAFETY)
}

/** The scale used on screen and in print: one sheet when `fit`, otherwise flowing over pages. */
export const documentScale = (contentMm: number, size: [number, number], fit: boolean) =>
  (fit ? fitScale(contentMm, size) : scaleForWidth(size[0]))

/** Print CSS for the paper. `fit`: one sheet, no page margins (the document has its own). Otherwise pages flow. */
export function paperCss([widthMm, heightMm]: [number, number], scale: number, fit: boolean): string {
  const s = Number(scale.toFixed(4))
  return fit
    ? `@media print {
      @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
      #loan-doc-print-wrapper { width: ${widthMm}mm; height: ${heightMm}mm; overflow: hidden; }
      #doc-print-area { zoom: ${s} !important; width: ${DESIGN_WIDTH_MM}mm !important; margin: 0 auto !important; }
    }`
    : `@media print {
      @page { size: ${widthMm}mm ${heightMm}mm; margin: 5% 0; }
      #doc-print-area { zoom: ${s} !important; width: auto !important; padding: 0 8.5% !important; margin: 0 !important; }
    }`
}
