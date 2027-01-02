import { z } from 'zod';
import { date } from './Date';

export const invoicePeriodSchema = z
    .object({
        startDate: date.optional(),
        endDate: date.optional(),
        descriptionCode: z.enum(['3', '35', '432']).optional(),
    })
    .refine(
        ({ startDate, endDate, descriptionCode }) =>
            startDate !== undefined ||
            endDate !== undefined ||
            descriptionCode !== undefined,
        'invoicePeriod requires a startDate, endDate or descriptionCode'
    );
