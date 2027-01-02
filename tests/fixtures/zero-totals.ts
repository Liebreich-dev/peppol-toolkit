import type { Invoice } from '../../src';

const taxCategory = { categoryCode: 'S', percent: 21 } as const;
const allowance = { chargeIndicator: false, reason: 'Discount', amount: 0 };
const charge = { chargeIndicator: true, reason: 'Freight', amount: 0 };
const documentAllowance = { ...allowance, taxCategory };
const documentCharge = { ...charge, taxCategory };

// Supply every optional zero explicitly so that omission is observable.
const totals = {
    currency: 'EUR',
    lineExtensionAmount: 100,
    taxExclusiveAmount: 100,
    taxInclusiveAmount: 121,
    payableAmount: 121,
    allowanceTotalAmount: 0,
    chargeTotalAmount: 0,
    prepaidAmount: 0,
    payableRoundingAmount: 0,
} satisfies Invoice['legalMonetaryTotal'];

export const zeroDocumentAdjustments = {
    allowanceCharge: [documentAllowance, documentCharge],
    legalMonetaryTotal: totals,
};

type ZeroTotalCase = {
    name: string;
    fields: {
        legalMonetaryTotal: typeof totals;
        allowanceCharge?: Invoice['allowanceCharge'];
        taxTotal?: Invoice['taxTotal'];
    };
    line?: Partial<Invoice['invoiceLines'][number]>;
    /** Zero-valued elements expected inside cac:LegalMonetaryTotal. */
    zeroElements: string[];
};

// The invoice and credit note fixtures both start with one EUR 100 line at 21% VAT.
export const zeroTotalCases: ZeroTotalCase[] = [
    {
        name: 'all monetary totals zero',
        fields: {
            legalMonetaryTotal: {
                ...totals,
                lineExtensionAmount: 0,
                taxExclusiveAmount: 0,
                taxInclusiveAmount: 0,
                payableAmount: 0,
            },
            taxTotal: [
                {
                    taxAmount: 0,
                    taxAmountCurrency: 'EUR',
                    subTotals: [
                        { taxableAmount: 0, taxAmount: 0, taxCategory },
                    ],
                },
            ],
        },
        line: { price: 0, lineExtensionAmount: 0 },
        zeroElements: [
            'LineExtensionAmount',
            'TaxExclusiveAmount',
            'TaxInclusiveAmount',
            'PayableAmount',
        ],
    },
    {
        name: 'fully prepaid with zero payable amount',
        fields: {
            legalMonetaryTotal: {
                ...totals,
                prepaidAmount: 121,
                payableAmount: 0,
            },
        },
        zeroElements: ['PayableAmount'],
    },
    {
        name: 'optional zero amounts without allowances or charges',
        fields: { legalMonetaryTotal: totals },
        zeroElements: [],
    },
    {
        name: 'zero allowance and charge on the line only',
        fields: { legalMonetaryTotal: totals },
        line: { allowanceCharge: [allowance, charge] },
        zeroElements: [],
    },
    {
        name: 'zero document allowance only (BR-CO-11)',
        fields: {
            allowanceCharge: [documentAllowance],
            legalMonetaryTotal: totals,
        },
        zeroElements: ['AllowanceTotalAmount'],
    },
    {
        name: 'zero document charge only (BR-CO-12)',
        fields: {
            allowanceCharge: [documentCharge],
            legalMonetaryTotal: totals,
        },
        zeroElements: ['ChargeTotalAmount'],
    },
    {
        name: 'zero document allowance and charge totals (BR-CO-11 and BR-CO-12)',
        fields: zeroDocumentAdjustments,
        zeroElements: ['AllowanceTotalAmount', 'ChargeTotalAmount'],
    },
    {
        name: 'zero document allowance with a line charge',
        fields: {
            allowanceCharge: [documentAllowance],
            legalMonetaryTotal: totals,
        },
        line: { allowanceCharge: [charge] },
        zeroElements: ['AllowanceTotalAmount'],
    },
    {
        name: 'zero document charge with a line allowance',
        fields: {
            allowanceCharge: [documentCharge],
            legalMonetaryTotal: totals,
        },
        line: { allowanceCharge: [allowance] },
        zeroElements: ['ChargeTotalAmount'],
    },
    {
        name: 'document allowances cancel out',
        fields: {
            allowanceCharge: [5, -5].map((amount) => ({
                ...documentAllowance,
                amount,
            })),
            legalMonetaryTotal: totals,
        },
        zeroElements: ['AllowanceTotalAmount'],
    },
    {
        name: 'document charges cancel out',
        fields: {
            allowanceCharge: [5, -5].map((amount) => ({
                ...documentCharge,
                amount,
            })),
            legalMonetaryTotal: totals,
        },
        zeroElements: ['ChargeTotalAmount'],
    },
];
