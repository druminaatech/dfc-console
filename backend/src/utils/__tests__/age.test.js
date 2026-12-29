import { describe, it, expect } from '@jest/globals';
import { isAdult, assertAdult } from '../age.js';

const day = (s) => new Date(`${s}T12:00:00`);

describe('isAdult', () => {
  const now = day('2026-11-04');
  it.each([
    ['2008-11-04', true],  // turns 18 today
    ['2008-11-05', false], // turns 18 tomorrow
    ['1960-01-01', true],
    ['2030-01-01', false], // future date
  ])('born %s -> %s', (dob, expected) => expect(isAdult(dob, now)).toBe(expected));

  it.each([null, undefined, '', 'not-a-date'])('%p is not adult', (dob) => expect(isAdult(dob, now)).toBe(false));

  it('accepts a date stored in the database', () => expect(isAdult(new Date('2008-11-04'), now)).toBe(true));

  it('someone born on 29 Feb turns 18 on 1 Mar in a non-leap year', () => {
    expect(isAdult('2008-02-29', day('2026-02-28'))).toBe(false);
    expect(isAdult('2008-02-29', day('2026-03-01'))).toBe(true);
  });
});

describe('assertAdult', () => {
  it('passes an adult', () => expect(() => assertAdult('1990-01-01', 'Customer')).not.toThrow());
  it('names who is under age', () => {
    const nextYear = `${new Date().getFullYear() - 10}-01-01`;
    expect(() => assertAdult(nextYear, 'Guarantor 2')).toThrow('Guarantor 2 must be at least 18 years old');
  });
  it.each([null, '', 'not-a-date'])('asks for the date when given %p', (dob) => {
    expect(() => assertAdult(dob, 'Nominee 1')).toThrow('Nominee 1 date of birth is required');
  });
  it('is a 400, not a server error', () => {
    try { assertAdult(null, 'Customer'); } catch (e) { expect(e.statusCode).toBe(400); }
    expect.assertions(1);
  });
});
