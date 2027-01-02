import { describe, expect, it } from 'vitest';
import { PeppolToolkit } from '../../src';
import { creditNote, invoice } from './cases/helpers';

const toolkit = new PeppolToolkit();
const endpoints = {
    Peppol: process.env.KOSIT_ENDPOINT ?? 'http://localhost:8081/',
    En16931: process.env.KOSIT_EN16931_ENDPOINT,
};

function generate(
    profile: keyof typeof endpoints,
    kind: 'invoice' | 'creditNote',
    year = '2024'
) {
    const fields = {
        ID: 'DOC-46',
        issueDate: `${year}-03-15`,
        invoicePeriod: {
            startDate: `${year}-02-01`,
            endDate: `${year}-02-29`,
        },
        additionalDocumentReference: [
            {
                id: 'embedded',
                attachment: {
                    embeddedDocumentBinaryObject: 'aGVsbG8=',
                    mimeCode: 'application/pdf',
                    filename: 'doc.pdf',
                },
            },
            {
                id: 'external',
                attachment: {
                    externalReference: 'https://example.com/doc.pdf',
                },
            },
        ],
    };
    return kind === 'invoice'
        ? toolkit[`invoiceTo${profile}UBL`](
              invoice({ ...fields, dueDate: `${year}-03-31` })
          )
        : toolkit[`creditNoteTo${profile}UBL`](
              creditNote({ ...fields, billingReference: undefined })
          );
}

// Mutate one field at a time after generation to exercise the validator independently of the builder.
const mutations = [
    [
        'impossible issue date',
        '2024-03-15',
        '2025-02-29',
        'cvc-datatype-valid.1.2.1',
    ],
    ['year zero', '2024-03-15', '0000-03-15', 'cvc-datatype-valid.1.2.1'],
    ['blank document ID', 'DOC-46', ' ', 'BR-02'],
    [
        'missing type code',
        /<cbc:(Invoice|CreditNote)TypeCode>\d+<\/cbc:\1TypeCode>/,
        '',
        'BR-04',
    ],
    [
        'missing currency',
        '<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>',
        '',
        'BR-05',
    ],
    [
        'empty document period',
        /<cac:InvoicePeriod>[\s\S]*?<\/cac:InvoicePeriod>/,
        '<cac:InvoicePeriod/>',
        'BR-CO-19',
    ],
    [
        'empty line period',
        '<cac:Item>',
        '<cac:InvoicePeriod/><cac:Item>',
        'BR-CO-20',
    ],
    [
        'empty attachment',
        /<cac:Attachment>[\s\S]*?<\/cac:Attachment>/,
        '<cac:Attachment/>',
        'PEPPOL-EN16931-R008',
    ],
    ['blank embedded document', 'aGVsbG8=', ' ', 'PEPPOL-EN16931-R008'],
    [
        'missing MIME code',
        ' mimeCode="application/pdf"',
        '',
        'cvc-complex-type.4',
    ],
    ['empty MIME code', 'application/pdf', '', 'BR-CL-24'],
    ['unsupported MIME code', 'application/pdf', 'text/plain', 'BR-CL-24'],
    ['missing filename', ' filename="doc.pdf"', '', 'UBL-DT-07'],
    ['blank URI', 'https://example.com/doc.pdf', ' ', 'PEPPOL-EN16931-R008'],
] as const;

for (const profile of ['Peppol', 'En16931'] as const) {
    const endpoint = endpoints[profile];
    const cases = mutations.filter(
        ([, , , rule]) => profile === 'Peppol' || !rule.startsWith('PEPPOL-')
    );
    describe.each(['invoice', 'creditNote'] as const)(
        `KoSIT - ${profile} %s builder validation`,
        (kind) => {
            it.skipIf(!endpoint).each(['2024', '0004'])(
                'accepts a leap-day period and both attachment types in %s',
                async (year) => {
                    const xml = generate(profile, kind, year);
                    expect(xml).toContain(
                        `<cbc:EndDate>${year}-02-29</cbc:EndDate>`
                    );
                    expect(xml).toContain('filename="doc.pdf"');
                    expect(xml).toContain(
                        '<cbc:URI>https://example.com/doc.pdf</cbc:URI>'
                    );
                    const result = await toolkit.validateWithKosit(xml, {
                        endpoint,
                    });
                    expect(result.errors).toEqual([]);
                    expect(result.valid).toBe(true);
                }
            );

            it.skipIf(!endpoint).each(cases)(
                'rejects %s',
                async (_name, from, to, rule) => {
                    const xml = generate(profile, kind);
                    const invalid = xml.replace(from, to);
                    expect(invalid).not.toBe(xml);
                    const result = await toolkit.validateWithKosit(invalid, {
                        endpoint,
                    });
                    expect(result.valid).toBe(false);
                    expect(result.errors.map((error) => error.code)).toContain(
                        rule
                    );
                }
            );
        }
    );
}
