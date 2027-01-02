import { inspect } from 'node:util';
import { ZodError } from 'zod';
import { describe, expect, it } from 'vitest';
import {
    additionalDocumentReferenceSchema,
    creditNoteSchema,
    en16931CreditNoteSchema,
    en16931InvoiceSchema,
    exampleCreditNote,
    exampleInvoice,
    invoiceSchema,
    PeppolToolkit,
} from '../src';

const toolkit = new PeppolToolkit();
const embedded = {
    embeddedDocumentBinaryObject: 'aGVsbG8=',
    mimeCode: 'application/pdf',
    filename: 'support.pdf',
};
const external = { externalReference: 'https://example.com/doc.pdf' };

function withAttachment(attachment: object) {
    return { additionalDocumentReference: [{ id: 'DOC1', attachment }] };
}

it('reports each missing attachment attribute at its own schema path', () => {
    const result = additionalDocumentReferenceSchema.safeParse({
        id: 'DOC1',
        attachment: { embeddedDocumentBinaryObject: 'aGVsbG8=' },
    });
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
        ['attachment', 'mimeCode'],
        ['attachment', 'filename'],
    ]);
});

for (const profile of ['Peppol', 'En16931'] as const) {
    describe.each([
        {
            kind: 'invoice',
            example: exampleInvoice,
            line: exampleInvoice.invoiceLines[0],
            schema: profile === 'Peppol' ? invoiceSchema : en16931InvoiceSchema,
            build: (fields: object) => {
                const document = { ...exampleInvoice, ...fields };
                return profile === 'Peppol'
                    ? toolkit.invoiceToPeppolUBL(document)
                    : toolkit.invoiceToEn16931UBL(document);
            },
            parse: (xml: string) =>
                profile === 'Peppol'
                    ? toolkit.peppolUBLToInvoice(xml)
                    : toolkit.en16931UBLToInvoice(xml),
        },
        {
            kind: 'creditNote',
            example: exampleCreditNote,
            line: exampleCreditNote.creditNoteLines[0],
            schema:
                profile === 'Peppol'
                    ? creditNoteSchema
                    : en16931CreditNoteSchema,
            build: (fields: object) => {
                const document = { ...exampleCreditNote, ...fields };
                return profile === 'Peppol'
                    ? toolkit.creditNoteToPeppolUBL(document)
                    : toolkit.creditNoteToEn16931UBL(document);
            },
            parse: (xml: string) =>
                profile === 'Peppol'
                    ? toolkit.peppolUBLToCreditNote(xml)
                    : toolkit.en16931UBLToCreditNote(xml),
        },
    ])(`${profile} $kind`, ({ kind, example, line, schema, build, parse }) => {
        function reject(fields: object, reason: string | RegExp) {
            const label = inspect(fields, { depth: null });
            expect(
                schema.safeParse({ ...example, ...fields }).success,
                label
            ).toBe(false);
            expect(() => build(fields), label).toThrow(reason);
        }

        it('rejects missing or blank header fields without substituting defaults', () => {
            for (const value of [undefined, null, '', '  ']) {
                reject({ ID: value }, `${kind}.ID`);
                reject(
                    { documentCurrencyCode: value },
                    `${kind}.documentCurrencyCode`
                );
            }
            const field = `${kind}TypeCode`;
            for (const value of [undefined, null, '', NaN, Infinity, 380.5]) {
                reject({ [field]: value }, `${kind}.${field}`);
            }
        });

        it('rejects empty optional dates instead of silently omitting them', () => {
            if (kind === 'invoice') reject({ dueDate: '' }, /date/i);
            reject({ taxPointDate: '' }, /date/i);
            reject({ delivery: { actualDeliveryDate: '' } }, /date/i);
            reject(
                { paymentMeans: [{ code: '30', paymentDueDate: '' }] },
                /date/i
            );
            reject(
                {
                    billingReference: [
                        { invoiceDocReference: { id: 'INV-1', issueDate: '' } },
                    ],
                },
                /date/i
            );
        });

        it('rejects empty periods and blank dates in document and line periods', () => {
            for (const invoicePeriod of [
                {},
                { startDate: '' },
                { startDate: '', endDate: '2024-01-31' },
                { startDate: '2024-01-01', endDate: '' },
            ]) {
                reject({ invoicePeriod }, /period|date/i);
                reject(
                    { [`${kind}Lines`]: [{ ...line, invoicePeriod }] },
                    /period|date/i
                );
            }
        });

        it('round-trips early calendar years and a description-only document period', () => {
            const day = '0004-02-29';
            const invoicePeriod = { descriptionCode: '3' };
            for (const issueDate of [day, new Date(`${day}T12:00:00`)]) {
                const xml = build({ issueDate, invoicePeriod });
                expect(parse(xml)).toMatchObject({
                    issueDate: day,
                    invoicePeriod,
                });
            }
        });

        it('rejects invalid Date instances and malformed issue dates', () => {
            reject({ issueDate: undefined }, /Expected a Date/);
            reject({ issueDate: new Date('invalid') }, /Invalid Date/);
            reject({ issueDate: '2025-02-29' }, /Invalid date string/);
        });

        it('rejects incomplete attachments and identifies the document reference', () => {
            reject(withAttachment({}), /attachment.*DOC1/i);
            reject(
                withAttachment({ externalReference: '  ' }),
                /externalReference.*DOC1/
            );
            for (const value of ['', '   ']) {
                reject(
                    withAttachment({
                        ...embedded,
                        embeddedDocumentBinaryObject: value,
                    }),
                    /embeddedDocumentBinaryObject.*DOC1/
                );
            }
            for (const value of [undefined, '', '   ']) {
                reject(
                    withAttachment({ ...embedded, mimeCode: value }),
                    /Missing required mimeCode.*DOC1/
                );
                reject(
                    withAttachment({ ...embedded, filename: value }),
                    /Missing required filename.*DOC1/
                );
            }
            for (const mimeCode of ['text/plain', ' application/pdf ']) {
                reject(
                    withAttachment({ ...embedded, mimeCode }),
                    /Unsupported mimeCode.*BR-CL-24.*DOC1/
                );
            }
        });

        it('round-trips an external reference and all six supported MIME codes', () => {
            const additionalDocumentReference = [
                { id: 'external', attachment: external },
                ...[
                    'application/pdf',
                    'image/png',
                    'image/jpeg',
                    'text/csv',
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'application/vnd.oasis.opendocument.spreadsheet',
                ].map((mimeCode, i) => ({
                    id: String(i),
                    attachment: { ...embedded, mimeCode },
                })),
            ];
            const xml = build({ additionalDocumentReference });
            expect(parse(xml)).toMatchObject({ additionalDocumentReference });
        });

        it('rejects empty dates, periods and invalid attachments when reading UBL', () => {
            const xml = build({
                issueDate: '2024-02-29',
                taxPointDate: '2024-02-28',
                invoicePeriod: { startDate: '2024-02-01' },
                [`${kind}Lines`]: [
                    { ...line, invoicePeriod: { endDate: '2024-02-25' } },
                ],
                additionalDocumentReference: [
                    { id: 'DOC1', attachment: embedded },
                    { id: 'DOC2', attachment: external },
                ],
            });
            for (const invalid of [
                xml.replace('2024-02-29', '2025-02-29'),
                xml.replace('2024-02-28', ''),
                xml.replace('2024-02-01', ''),
                xml.replace('2024-02-25', ''),
                xml.replace(external.externalReference, ''),
                xml.replace(
                    /<cac:InvoicePeriod>[\s\S]*?<\/cac:InvoicePeriod>/,
                    '<cac:InvoicePeriod/>'
                ),
                xml.replace(
                    /<cac:Attachment>[\s\S]*?<\/cac:Attachment>/,
                    '<cac:Attachment/>'
                ),
                xml.replace('aGVsbG8=', ''),
                xml.replace('application/pdf', 'text/plain'),
                xml.replace(' filename="support.pdf"', ''),
            ]) {
                expect(invalid).not.toBe(xml);
                expect(() => parse(invalid)).toThrow(ZodError);
            }
        });
    });
}
