import { describe, expect, it } from 'vitest';
import { date } from '../src';
import getDateString from '../src/helpers/getDateString';

describe('UBL calendar dates', () => {
    it.each([
        '0001-01-01',
        '0004-02-29',
        '0099-12-31',
        '2000-02-29',
        '9999-12-31',
    ])('accepts %s as a calendar string and a local Date', (value) => {
        const local = new Date(`${value}T12:00:00`);
        for (const input of [value, local]) {
            expect(date.safeParse(input).success).toBe(true);
            expect(getDateString(input)).toBe(value);
        }
    });

    it.each([
        '',
        'not-a-date',
        '2026-02-30',
        '2025-02-29',
        '2026-13-01',
        '2026-5-1',
        '2026-05-15T00:00:00Z',
        '0000-01-01',
        '0100-02-29',
        '1900-02-29',
        '10000-01-01',
    ])('rejects %s in the schema and formatter', (value) => {
        expect(date.safeParse(value).success).toBe(false);
        expect(() => getDateString(value)).toThrow(RangeError);
    });

    it('rejects an invalid Date before formatting', () => {
        const invalid = new Date('invalid');
        expect(date.safeParse(invalid).success).toBe(false);
        expect(() => getDateString(invalid)).toThrow(RangeError);
    });

    it.each([-1, 0, 10000])('rejects a Date in year %i', (year) => {
        const local = new Date(2026, 0, 1, 12);
        local.setFullYear(year);
        expect(date.safeParse(local).success).toBe(false);
        expect(() => getDateString(local)).toThrow(RangeError);
    });

    it('keeps the local calendar date near midnight', () => {
        expect(getDateString(new Date(2026, 0, 1, 0, 1))).toBe('2026-01-01');
        expect(getDateString(new Date(2026, 0, 1, 23, 59))).toBe('2026-01-01');
    });
});
