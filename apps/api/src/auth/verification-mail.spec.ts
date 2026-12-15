import { accountExistsMail, verificationMail } from './verification-mail';

describe('verification mail', () => {
  const base = { to: 'a@lanefold.test', code: '042517', ttlMinutes: 15 };

  it('carries the code and no link', () => {
    const mail = verificationMail({ ...base, name: 'Nadia', locale: 'en' });
    expect(mail.text).toContain('042517');
    expect(mail.html).toContain('042517');
    expect(mail.text).not.toContain('http');
    expect(mail.subject).toBe('Confirm your e-mail for Lanefold');
  });

  it('is written in the language of the account', () => {
    expect(verificationMail({ ...base, name: 'Надія', locale: 'uk' }).subject).toBe('Підтвердіть e-mail для Lanefold');
  });

  it('escapes the name in the html body', () => {
    const mail = verificationMail({ ...base, name: '<b>x</b>', locale: 'en' });
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('&lt;b&gt;');
  });

  it('points an existing account to sign in and sends no code', () => {
    const mail = accountExistsMail({ to: base.to, name: 'Nadia', locale: 'en', appUrl: 'http://localhost:5173/' });
    expect(mail.text).toContain('http://localhost:5173/login');
    expect(mail.text).not.toMatch(/\d{6}/);
  });
});
