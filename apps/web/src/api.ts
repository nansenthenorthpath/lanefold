import type { paths } from '@lanefold/api-types';
import createClient from 'openapi-fetch';

export const api = createClient<paths>({ baseUrl: '/' });
