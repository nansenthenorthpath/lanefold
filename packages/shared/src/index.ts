export const BOARD_ROLES = ['OWNER', 'EDITOR', 'VIEWER'] as const;
export type BoardRole = (typeof BOARD_ROLES)[number];

export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CUSTOM_FIELD_TYPES = ['TEXT', 'NUMBER', 'SELECT', 'DATE'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const COMMENT_EDIT_WINDOW_MINUTES = 15;
export const AUTOMATION_MAX_DEPTH = 5;
export const BULK_BACKGROUND_THRESHOLD = 500;

export * from './auth';
