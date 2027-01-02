import {
    DOMParser,
    XMLSerializer,
    type Document,
    type Element,
} from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { PeppolToolkit } from '../../src';
import { creditNote, invoice } from './cases/helpers';

const toolkit = new PeppolToolkit();
const profiles = [
    {
        name: 'Peppol',
        endpoint: process.env.KOSIT_ENDPOINT ?? 'http://localhost:8081/',
        buildInvoice: toolkit.invoiceToPeppolUBL.bind(toolkit),
        buildCreditNote: toolkit.creditNoteToPeppolUBL.bind(toolkit),
    },
    {
        name: 'En16931',
        endpoint: process.env.KOSIT_EN16931_ENDPOINT,
        buildInvoice: toolkit.invoiceToEn16931UBL.bind(toolkit),
        buildCreditNote: toolkit.creditNoteToEn16931UBL.bind(toolkit),
    },
] as const;

function generate(
    profile: (typeof profiles)[number],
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
        ? profile.buildInvoice(invoice({ ...fields, dueDate: `${year}-03-31` }))
        : profile.buildCreditNote(
              creditNote({ ...fields, billingReference: undefined })
          );
}

function element(doc: Document, tag: string) {
    const [node] = doc.getElementsByTagName(tag);
    if (!node) throw new Error(`Missing ${tag} in the test document`);
    return node;
}

function removeElement(node: Element) {
    if (!node.parentNode) throw new Error('Expected an attached XML element');
    node.parentNode.removeChild(node);
}

function setText(value: string) {
    return (node: Element) => {
        node.textContent = value;
    };
}

function addEmptyLinePeriod(item: Element) {
    if (!item.ownerDocument || !item.parentNode) {
        throw new Error('Expected an item in the test document');
    }
    const period = item.ownerDocument.createElementNS(
        item.namespaceURI,
        'cac:InvoicePeriod'
    );
    item.parentNode.insertBefore(period, item);
}

// Mutate one field after generation so the validator sees inputs the builder rejects.
const binary = 'cbc:EmbeddedDocumentBinaryObject';
const emptyElementRule = 'PEPPOL-EN16931-R008';
type Mutation = [
    name: string,
    tag: string,
    edit: (node: Element) => void,
    rule: string,
];

function invalidCases(kind: 'invoice' | 'creditNote'): Mutation[] {
    const typeCode =
        kind === 'invoice' ? 'cbc:InvoiceTypeCode' : 'cbc:CreditNoteTypeCode';
    return [
        [
            'impossible issue date',
            'cbc:IssueDate',
            setText('2025-02-29'),
            'cvc-datatype-valid.1.2.1',
        ],
        [
            'year zero',
            'cbc:IssueDate',
            setText('0000-03-15'),
            'cvc-datatype-valid.1.2.1',
        ],
        ['blank document ID', 'cbc:ID', setText(' '), 'BR-02'],
        ['missing type code', typeCode, removeElement, 'BR-04'],
        [
            'missing currency',
            'cbc:DocumentCurrencyCode',
            removeElement,
            'BR-05',
        ],
        ['empty document period', 'cac:InvoicePeriod', setText(''), 'BR-CO-19'],
        ['empty line period', 'cac:Item', addEmptyLinePeriod, 'BR-CO-20'],
        ['empty attachment', 'cac:Attachment', setText(''), emptyElementRule],
        ['blank embedded document', binary, setText(' '), emptyElementRule],
        [
            'missing MIME code',
            binary,
            (node) => node.removeAttribute('mimeCode'),
            'cvc-complex-type.4',
        ],
        [
            'empty MIME code',
            binary,
            (node) => node.setAttribute('mimeCode', ''),
            'BR-CL-24',
        ],
        [
            'unsupported MIME code',
            binary,
            (node) => node.setAttribute('mimeCode', 'text/plain'),
            'BR-CL-24',
        ],
        [
            'missing filename',
            binary,
            (node) => node.removeAttribute('filename'),
            'UBL-DT-07',
        ],
        ['blank URI', 'cbc:URI', setText(' '), emptyElementRule],
    ];
}

for (const profile of profiles) {
    const { name, endpoint } = profile;
    describe.each(['invoice', 'creditNote'] as const)(
        `KoSIT - ${name} %s builder validation`,
        (kind) => {
            const cases = invalidCases(kind).filter(
                ([, , , rule]) =>
                    name === 'Peppol' || !rule.startsWith('PEPPOL-')
            );
            it.skipIf(!endpoint).each(['2024', '0004'])(
                'accepts a leap-day period and both attachment types in %s',
                async (year) => {
                    const xml = generate(profile, kind, year);
                    const doc = new DOMParser().parseFromString(
                        xml,
                        'application/xml'
                    );
                    expect(element(doc, 'cbc:EndDate').textContent).toBe(
                        `${year}-02-29`
                    );
                    expect(element(doc, binary).getAttribute('filename')).toBe(
                        'doc.pdf'
                    );
                    expect(element(doc, 'cbc:URI').textContent).toBe(
                        'https://example.com/doc.pdf'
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
                async (_name, tag, edit, rule) => {
                    const doc = new DOMParser().parseFromString(
                        generate(profile, kind),
                        'application/xml'
                    );
                    const serializer = new XMLSerializer();
                    const original = serializer.serializeToString(doc);
                    edit(element(doc, tag));
                    const invalid = serializer.serializeToString(doc);
                    expect(invalid).not.toBe(original);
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
