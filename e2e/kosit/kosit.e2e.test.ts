import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOMParser } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { KositValidationMessage, PeppolToolkit } from '../../src';
import { zeroTotalCases } from '../../tests/fixtures/zero-totals';
import { creditNote, invoice, KositCase, line } from './cases/helpers';
import { validCases } from './cases/valid';
import { invalidCases } from './cases/invalid';

const endpoint = process.env.KOSIT_ENDPOINT ?? 'http://localhost:8081/';
const outputDir = join(__dirname, '..', 'output');
const toolkit = new PeppolToolkit();

function generate(testCase: KositCase): string {
    const xml =
        testCase.kind === 'invoice'
            ? toolkit.invoiceToPeppolUBL(testCase.document)
            : toolkit.creditNoteToPeppolUBL(testCase.document);
    return testCase.mutateXml ? testCase.mutateXml(xml) : xml;
}

/** `BR-CO-15` matches `BR-CO-15`, `cvc-complex-type` matches `cvc-complex-type.2.4.a` */
function matches(message: KositValidationMessage, expected: string): boolean {
    return message.code === expected || message.code.startsWith(`${expected}.`);
}

function describeMessages(messages: KositValidationMessage[]): string[] {
    return messages.map(
        (m) => `${m.code}: ${m.text.trim().replace(/\s+/g, ' ')}`
    );
}

async function run(testCase: KositCase) {
    const xml = generate(testCase);
    const result = await toolkit.validateWithKosit(xml, { endpoint });

    // Keep the generated document and the report for debugging (uploaded by CI).
    const slug = testCase.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(join(outputDir, `${slug}.xml`), xml);
    writeFileSync(join(outputDir, `${slug}.report.xml`), result.rawXml);

    return { result, xml };
}

describe('KoSIT validation - documents that must be accepted', () => {
    it.each(validCases.map((c) => [c.name, c] as const))(
        '%s',
        async (_name, testCase) => {
            const { result } = await run(testCase);

            expect(describeMessages(result.errors)).toEqual([]);
            expect(result.valid).toBe(true);
        }
    );
});

describe.each(['invoice', 'credit note'])(
    'KoSIT validation - %s monetary totals',
    (kind) => {
        it.each(zeroTotalCases)('$name', async (scenario) => {
            const name = `${kind} - ${scenario.name}`;
            const item = line('1', 1, 100, 'S', 21, scenario.line);
            const { result, xml } = await run(
                kind === 'invoice'
                    ? {
                          name,
                          kind: 'invoice',
                          document: invoice({
                              ...scenario.fields,
                              invoiceLines: [item],
                          }),
                      }
                    : {
                          name,
                          kind: 'creditNote',
                          document: creditNote({
                              ...scenario.fields,
                              creditNoteLines: [item],
                          }),
                      }
            );

            expect(describeMessages(result.errors)).toEqual([]);
            expect(result.valid).toBe(true);
            // KoSIT accepts optional zero amounts whether present or omitted.
            const doc = new DOMParser().parseFromString(xml, 'application/xml');
            const [total] = doc.getElementsByTagName('cac:LegalMonetaryTotal');
            expect(total).toBeDefined();
            const zeros = Array.from(total.children)
                .filter((element) => Number(element.textContent) === 0)
                .map((element) => element.localName);
            expect(zeros).toEqual(scenario.zeroElements);
        });
    }
);

describe('KoSIT validation - documents that must be rejected', () => {
    it.each(invalidCases.map((c) => [c.name, c] as const))(
        '%s',
        async (_name, testCase) => {
            const { result } = await run(testCase);

            expect(result.valid).toBe(false);
            for (const expected of testCase.expectedErrors ?? []) {
                expect(
                    result.errors.some((e) => matches(e, expected)),
                    `expected error ${expected}, got:\n${describeMessages(result.errors).join('\n')}`
                ).toBe(true);
            }
        }
    );

    it('every rejected case declares the rule it targets', () => {
        for (const testCase of invalidCases) {
            expect(
                testCase.expectedErrors?.length,
                testCase.name
            ).toBeGreaterThan(0);
        }
    });
});
