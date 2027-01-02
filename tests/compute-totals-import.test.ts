import Decimal from 'decimal.js';
import { expect, it } from 'vitest';

it('isolates lines, VAT groups and rate keys from Decimal settings applied before import', async () => {
    const { precision, rounding, toExpPos } = Decimal;
    try {
        // A host can even make the default string representation of 21 be "2.1e+1".
        Decimal.set({
            precision: 5,
            rounding: Decimal.ROUND_DOWN,
            toExpPos: 1,
        });
        const { PeppolToolkit } = await import('../src');
        const totals = PeppolToolkit.computeTotals([
            { price: new Decimal('12345.67'), quantity: 1, taxPercent: 21 },
            { price: '250.50', quantity: 1, taxPercent: '21.0' },
            { price: '50.25', quantity: 2, taxPercent: 6 },
        ]);

        expect(
            totals.itemsWithLineExtensionAmount.map((item) =>
                item.lineExtensionAmount.toFixed(2)
            )
        ).toEqual(['12345.67', '250.50', '100.50']);
        expect(
            totals.vatBreakdown.map(
                ({ categoryCode, percent, taxableAmount, taxAmount }) => [
                    categoryCode,
                    percent,
                    taxableAmount.toFixed(2),
                    taxAmount.toFixed(2),
                ]
            )
        ).toEqual([
            ['S', 21, '12596.17', '2645.20'],
            ['S', 6, '100.50', '6.03'],
        ]);
        expect([...totals.taxableAmountPerRate.keys()]).toEqual(['21', '6']);
        expect(totals.taxableAmountPerRate.get('21')?.toFixed(2)).toBe(
            '12596.17'
        );
        expect(totals.taxableAmountPerRate.get('6')?.toFixed(2)).toBe('100.50');
        expect(totals.taxAmountPerRate.get('21')?.toFixed(2)).toBe('2645.20');
        expect(totals.taxAmountPerRate.get('6')?.toFixed(2)).toBe('6.03');
        expect(totals.baseAmount.toFixed(2)).toBe('12696.67');
        expect(totals.taxAmount.toFixed(2)).toBe('2651.23');
        expect(totals.totalAmount.toFixed(2)).toBe('15347.90');
        expect(Decimal.precision).toBe(5);
        expect(Decimal.rounding).toBe(Decimal.ROUND_DOWN);
        expect(Decimal.toExpPos).toBe(1);
    } finally {
        Decimal.set({ precision, rounding, toExpPos });
    }
});
