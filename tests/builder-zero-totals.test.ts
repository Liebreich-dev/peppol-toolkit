import { describe, expect, it } from 'vitest';
import { exampleCreditNote, exampleInvoice, PeppolToolkit } from '../src';
import { zeroTotalCases } from './fixtures/zero-totals';

const toolkit = new PeppolToolkit();
const amountFields = {
    LineExtensionAmount: 'lineExtensionAmount',
    TaxExclusiveAmount: 'taxExclusiveAmount',
    TaxInclusiveAmount: 'taxInclusiveAmount',
    AllowanceTotalAmount: 'allowanceTotalAmount',
    ChargeTotalAmount: 'chargeTotalAmount',
    PrepaidAmount: 'prepaidAmount',
    PayableRoundingAmount: 'payableRoundingAmount',
    PayableAmount: 'payableAmount',
} as const;

describe.each(['invoice', 'credit note'])('%s monetary totals', (kind) => {
    it.each(zeroTotalCases)('$name', ({ fields, line, zeroElements }) => {
        const xml =
            kind === 'invoice'
                ? toolkit.invoiceToPeppolUBL({
                      ...exampleInvoice,
                      ...fields,
                      invoiceLines: [
                          { ...exampleInvoice.invoiceLines[0], ...line },
                      ],
                  })
                : toolkit.creditNoteToPeppolUBL({
                      ...exampleCreditNote,
                      ...fields,
                      creditNoteLines: [
                          { ...exampleCreditNote.creditNoteLines[0], ...line },
                      ],
                  });

        // LineExtensionAmount also appears on each line. Check the document total itself.
        const block = xml.match(
            /<cac:LegalMonetaryTotal>[\s\S]*?<\/cac:LegalMonetaryTotal>/
        )?.[0];
        expect(block).toBeDefined();
        const parsed =
            kind === 'invoice'
                ? toolkit.peppolUBLToInvoice(xml)
                : toolkit.peppolUBLToCreditNote(xml);

        if (fields.allowanceCharge) {
            expect(parsed.allowanceCharge).toMatchObject(
                fields.allowanceCharge
            );
        }
        if (line?.allowanceCharge) {
            const lines =
                'invoiceLines' in parsed
                    ? parsed.invoiceLines
                    : parsed.creditNoteLines;
            expect(lines[0].allowanceCharge).toMatchObject(
                line.allowanceCharge
            );
        }

        for (const [element, field] of Object.entries(amountFields)) {
            const value = fields.legalMonetaryTotal[field];
            if (value === 0 && !zeroElements.includes(element)) {
                expect(block).not.toContain(`<cbc:${element}`);
                expect(parsed.legalMonetaryTotal[field]).toBeUndefined();
            } else {
                expect(block).toContain(
                    `<cbc:${element} currencyID="EUR">${value.toFixed(2)}</cbc:${element}>`
                );
                expect(parsed.legalMonetaryTotal[field]).toBe(value);
            }
        }
    });
});
