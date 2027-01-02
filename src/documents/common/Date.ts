import { z } from 'zod';
import {
    isValidIsoDateString,
    isValidUblYear,
} from '../../helpers/getDateString';

export const date = z.union([
    z.string().refine(isValidIsoDateString, {
        message: 'Invalid date string: expected a valid YYYY-MM-DD date',
    }),
    z.date().refine((value) => isValidUblYear(value.getFullYear()), {
        message: 'Invalid Date object: expected a year between 0001 and 9999',
    }),
]);
