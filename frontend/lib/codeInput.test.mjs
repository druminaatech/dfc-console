// Run: npm test (from frontend/).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { fillCode, typedChar, backspace } = await import('./codeInput.ts')

test('typing fills one box at a time', () => {
  assert.equal(fillCode('', 0, '4'), '4')
  assert.equal(fillCode('48', 2, '1'), '481')
})

test('a pasted or autofilled code fills every box, ignoring spaces and dashes', () => {
  assert.equal(fillCode('', 0, '481 926'), '481926')
  assert.equal(fillCode('', 0, '481-926'), '481926')
  assert.equal(fillCode('', 0, '4819267777'), '481926')
})

test('pasting into a middle box keeps the digits before it', () => {
  assert.equal(fillCode('48', 2, '1926'), '481926')
})

test('a click past the last digit continues from the end, leaving no gaps', () => {
  assert.equal(fillCode('48', 4, '1'), '481')
})

test('letters are ignored', () => {
  assert.equal(fillCode('48', 2, 'ab'), '48')
})

test('typing over a filled box keeps the new digit, wherever the caret was', () => {
  assert.equal(typedChar('3', '37'), '7')
  assert.equal(typedChar('3', '73'), '7')
  assert.equal(typedChar('', '7'), '7')
})

test('backspace clears the box, or the one before when it is empty', () => {
  assert.deepEqual(backspace('481', 2), ['48', 2])
  assert.deepEqual(backspace('48', 2), ['4', 1])
  assert.deepEqual(backspace('', 0), ['', 0])
})
