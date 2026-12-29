// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { fitScale, documentScale, paperCss, paperDimensions } = await import('./paperSize.ts')

const A4 = [210, 297]
const LEGAL = [216, 356]
const A6 = [105, 148]

test('a short document fills the paper width', () => {
  assert.equal(fitScale(200, A4), 1)
  assert.equal(fitScale(200, LEGAL), 216 / 210)
})

test('a tall document shrinks to fit the page height', () => {
  const s = fitScale(400, A4)
  assert.ok(s * 400 <= 297, `scaled height ${s * 400} must fit 297 mm`)
  assert.ok(s > 0.7)
})

test('legal paper fits a taller document than A4 at a larger scale', () => {
  assert.ok(fitScale(400, LEGAL) > fitScale(400, A4))
})

test('small paper shrinks by width and by height', () => {
  const s = fitScale(297, A6)
  assert.ok(s <= 105 / 210)
  assert.ok(s * 297 <= 148)
})

test('an unmeasured document scales by width only', () => {
  assert.equal(fitScale(0, A4), 1)
})

test('long documents flow over pages at the width scale', () => {
  assert.equal(documentScale(2000, A4, false), 1)
  assert.equal(documentScale(2000, A6, false), 0.7)
})

test('print CSS sets the paper and the same scale as the screen', () => {
  const css = paperCss(LEGAL, 0.912345, true)
  assert.match(css, /size: 216mm 356mm; margin: 0;/)
  assert.match(css, /zoom: 0\.9123 !important/)
  assert.match(paperCss(A4, 1, false), /margin: 5% 0;/)
})

test('paper sizes come from the list, A4 when unknown', () => {
  assert.deepEqual(paperDimensions('legal'), [216, 356])
  assert.deepEqual(paperDimensions('nope'), [210, 297])
})
