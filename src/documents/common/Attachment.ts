import { z } from 'zod';

// EN 16931 BR-CL-24, also used by Peppol BIS Billing.
const allowedMimeCodes = new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.oasis.opendocument.spreadsheet',
]);

function nonBlankString(field: string) {
    return z
        .string()
        .refine(
            (value) => value.trim().length > 0,
            `${field} must not be blank`
        );
}

/** Shared by the UBL writer and the supporting document schema (BG-24). */
export const attachmentSchema = z
    .object({
        /** Base64 encoded embedded document */
        embeddedDocumentBinaryObject: nonBlankString(
            'embeddedDocumentBinaryObject'
        ).optional(),
        mimeCode: z.string().optional(),
        filename: z.string().optional(),
        /** External document URL */
        externalReference: nonBlankString('externalReference').optional(),
    })
    .superRefine((attachment, ctx) => {
        const {
            embeddedDocumentBinaryObject,
            mimeCode,
            filename,
            externalReference,
        } = attachment;
        if (embeddedDocumentBinaryObject === undefined) {
            if (externalReference === undefined) {
                ctx.addIssue({
                    code: 'custom',
                    message:
                        'An attachment requires an embeddedDocumentBinaryObject or externalReference',
                });
            }
            return;
        }
        if (!mimeCode || !allowedMimeCodes.has(mimeCode)) {
            ctx.addIssue({
                code: 'custom',
                path: ['mimeCode'],
                message: mimeCode?.trim()
                    ? `Unsupported mimeCode "${mimeCode}" for embedded attachment (BR-CL-24)`
                    : 'Missing required mimeCode for embedded attachment (BR-CL-24)',
            });
        }
        if (!filename?.trim()) {
            ctx.addIssue({
                code: 'custom',
                path: ['filename'],
                message: 'Missing required filename for embedded attachment',
            });
        }
    });
