import { passwordChecks, passwordScore, registerSchema } from '@lanefold/shared';

const valid = { email: 'Nadia.K@Example.com ', name: ' Nadia ', password: 'Password123!' };

const issues = (input: unknown) => {
  const result = registerSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}:${issue.message}`);
};

describe('registration schema', () => {
  it('normalises e-mail and name and accepts the seed password', () => {
    const parsed = registerSchema.parse(valid);
    expect(parsed).toMatchObject({ email: 'nadia.k@example.com', name: 'Nadia' });
  });

  it.each([
    ['short', 'Ab1', 'passwordTooShort'],
    ['no lower case', 'PASSWORD12345', 'passwordNeedsLower'],
    ['no upper case', 'password12345', 'passwordNeedsUpper'],
    ['no digit', 'PasswordPassword', 'passwordNeedsDigit'],
    ['too long', `Aa1${'x'.repeat(200)}`, 'passwordTooLong'],
  ])('rejects a password that is %s', (_label, password, code) => {
    expect(issues({ ...valid, password })).toContain(`password:${code}`);
  });

  it('rejects a password built from the e-mail name', () => {
    expect(issues({ ...valid, email: 'nadiakov@example.com', password: 'Nadiakov2026' })).toContain(
      'password:passwordContainsEmail',
    );
  });

  it('asks for every required field', () => {
    expect(issues({})).toEqual(expect.arrayContaining(['email:Invalid input: expected string, received undefined']));
    expect(issues({ email: '', name: '', password: '' })).toEqual(
      expect.arrayContaining(['email:emailRequired', 'name:nameRequired', 'password:passwordRequired']),
    );
  });

  it('scores a password by the rules it meets', () => {
    expect(passwordScore('')).toBe(0);
    expect(passwordScore('abc')).toBe(1);
    expect(passwordScore('Password123!')).toBe(4);
    expect(passwordChecks('Password123!')).toEqual({ length: true, lower: true, upper: true, digit: true });
  });
});
