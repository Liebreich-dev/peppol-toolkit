import Decimal from 'decimal.js';
import { expect, it } from 'vitest';
import { PeppolToolkit } from '../../src';
import { creditNote, invoice, line } from './cases/helpers';

const endpoint = process.env.KOSIT_ENDPOINT ?? 'http://localhost:8081/';
const toolkit = new PeppolToolkit();

const cases = [
    {
        name: 'a product just below the half-cent boundary',
        items: [
            { price: 1.0050000001005, quantity: 0.9999999999, taxPercent: 21 },
        ],
        lines: [1],
        subTotals: [{ taxableAmount: 1, taxAmount: 0.21 }],
        net: 1,
        tax: 0.21,
        gross: 1.21,
    },
    {
        name: 'negative half-cent ties on both the line and VAT',
        items: [{ price: 250.495, quantity: -1, taxPercent: 21 }],
        lines: [-250.5],
        subTotals: [{ taxableAmount: -250.5, taxAmount: -52.61 }],
        net: -250.5,
        tax: -52.61,
        gross: -303.11,
    },
    {
        name: 'multiple rates and a half-cent tie on grouped VAT',
        items: [
            { price: 12346.425, quantity: 1, taxPercent: 21 },
            { price: 0.01, quantity: 7, taxPercent: 21 },
            { price: 10.05, quantity: 2, taxPercent: 6 },
        ],
        lines: [12346.43, 0.07, 20.1],
        subTotals: [
            { taxableAmount: 12346.5, taxAmount: 2592.77 },
            { taxableAmount: 20.1, taxAmount: 1.21 },
        ],
        net: 12366.6,
        tax: 2593.98,
        gross: 14960.58,
    },
];

function generate(
    kind: 'invoice' | 'creditNote',
    items: (typeof cases)[number]['items']
) {
    const { precision, rounding } = Decimal;
    let totals;
    try {
        Decimal.set({ precision: 5, rounding: Decimal.ROUND_DOWN });
        totals = PeppolToolkit.computeTotals(items);
    } finally {
        Decimal.set({ precision, rounding });
    }

    const lines = totals.itemsWithLineExtensionAmount.map((item, index) =>
        line(
            String(index + 1),
            item.quantity,
            item.price,
            'S',
            item.taxPercent,
            {
                lineExtensionAmount: item.lineExtensionAmount.toNumber(),
            }
        )
    );
    const subTotals = totals.vatBreakdown.map((group) => ({
        taxableAmount: group.taxableAmount.toNumber(),
        taxAmount: group.taxAmount.toNumber(),
        taxCategory: {
            categoryCode: group.categoryCode,
            percent: group.percent,
        },
    }));
    const fields = {
        taxTotal: [
            {
                taxAmount: totals.taxAmount.toNumber(),
                taxAmountCurrency: 'EUR' as const,
                subTotals,
            },
        ],
        legalMonetaryTotal: {
            currency: 'EUR' as const,
            lineExtensionAmount: totals.baseAmount.toNumber(),
            taxExclusiveAmount: totals.baseAmount.toNumber(),
            taxInclusiveAmount: totals.totalAmount.toNumber(),
            payableAmount: totals.totalAmount.toNumber(),
        },
    };
    return kind === 'invoice'
        ? toolkit.invoiceToPeppolUBL(
              invoice({ ...fields, invoiceLines: lines })
          )
        : toolkit.creditNoteToPeppolUBL(
              creditNote({ ...fields, creditNoteLines: lines })
          );
}

for (const kind of ['invoice', 'creditNote'] as const) {
    it.each(cases)(
        `KoSIT - computeTotals for ${kind} with $name`,
        async ({ items, lines, subTotals, net, tax, gross }) => {
            const xml = generate(kind, items);
            // KoSIT allows a small tolerance, so also check the exact amounts in the UBL.
            const parsed =
                kind === 'invoice'
                    ? toolkit.peppolUBLToInvoice(xml)
                    : toolkit.peppolUBLToCreditNote(xml);
            expect(parsed).toMatchObject({
                [`${kind}Lines`]: lines.map((lineExtensionAmount) => ({
                    lineExtensionAmount,
                })),
                taxTotal: [{ taxAmount: tax, subTotals }],
                legalMonetaryTotal: {
                    lineExtensionAmount: net,
                    taxExclusiveAmount: net,
                    taxInclusiveAmount: gross,
                    payableAmount: gross,
                },
            });

            const result = await toolkit.validateWithKosit(xml, { endpoint });
            expect(result.errors).toEqual([]);
            expect(result.valid).toBe(true);
        }
    );
}
