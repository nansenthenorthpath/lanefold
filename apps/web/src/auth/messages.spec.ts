import { registerSchema } from '@lanefold/shared';
import { resolve } from '../i18n/translate';
import { authMessageKey, fieldIssues } from './messages';

const errorsOf = (input: Record<string, string>) => {
  const result = registerSchema.safeParse(input);
  return result.success
    ? {}
    : Object.fromEntries([...result.error.issues].reverse().map((issue) => [issue.path.join('.'), issue.message]));
};

describe('registration form schema', () => {
  const valid = { name: 'Nadia', email: 'nadia@example.com', password: 'Correct-Horse-7' };

  it('accepts a complete form', () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });

  it('reports each empty field with a code that has a message in both languages', () => {
    const errors = errorsOf({ name: '', email: '', password: '' });
    expect(errors).toEqual({ name: 'nameRequired', email: 'emailRequired', password: 'passwordRequired' });
    for (const code of Object.values(errors)) {
      const key = authMessageKey(code);
      expect(key, code).toBeDefined();
      if (key) {
        expect(resolve('en', key)).not.toBe('');
        expect(resolve('uk', key)).not.toBe('');
      }
    }
  });

  it('names the first unmet password rule', () => {
    expect(errorsOf({ ...valid, password: 'short' }).password).toBe('passwordTooShort');
    expect(errorsOf({ ...valid, password: 'alllowercase1' }).password).toBe('passwordNeedsUpper');
  });

  it('rejects an e-mail without a domain', () => {
    expect(errorsOf({ ...valid, email: 'nadia@' }).email).toBe('emailInvalid');
  });
});

describe('server field errors', () => {
  it('keeps the first code of each field', () => {
    expect(fieldIssues([{ field: 'password', messages: ['passwordTooShort', 'passwordNeedsDigit'] }])).toEqual([
      { field: 'password', code: 'passwordTooShort' },
    ]);
  });

  it('ignores anything that is not a field list', () => {
    expect(fieldIssues(undefined)).toEqual([]);
    expect(fieldIssues([null, { field: 1 }, { field: 'x', messages: [] }])).toEqual([]);
  });

  it('maps only known codes', () => {
    expect(authMessageKey('nope')).toBeUndefined();
    expect(authMessageKey('constructor')).toBeUndefined();
  });
});
