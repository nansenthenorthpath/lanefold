import type { Mail } from '../mail/mail.service';

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const COPY = {
  en: {
    verifySubject: 'Confirm your e-mail for Lanefold',
    verifyIntro: (name: string) =>
      `Hi ${name}, enter this code in Lanefold to confirm your address and finish creating your account.`,
    verifyAction: 'Your code',
    verifyExpiry: (minutes: number) => `The code works once and expires in ${minutes} minutes.`,
    verifyIgnore: 'If you did not sign up, you can ignore this message.',
    existsSubject: 'Someone tried to sign up with your Lanefold e-mail',
    existsIntro: (name: string) =>
      `Hi ${name}, this address already has a Lanefold account, so no new account was created.`,
    existsAction: 'Go to sign in',
    existsIgnore: 'If it was not you, you can ignore this message. Your account and password are unchanged.',
  },
  uk: {
    verifySubject: 'Підтвердіть e-mail для Lanefold',
    verifyIntro: (name: string) =>
      `${name}, підтвердьте цю адресу, щоб завершити створення облікового запису Lanefold.`,
    verifyAction: 'Ваш код',
    verifyExpiry: (minutes: number) => `Код працює один раз і діє ${minutes} хв.`,
    verifyIgnore: 'Якщо ви не реєструвалися, просто проігноруйте цей лист.',
    existsSubject: 'Хтось спробував зареєструватися з вашим e-mail у Lanefold',
    existsIntro: (name: string) => `${name}, для цієї адреси вже є обліковий запис Lanefold, тому новий не створено.`,
    existsAction: 'Перейти до входу',
    existsIgnore: 'Якщо це були не ви, проігноруйте лист. Обліковий запис і пароль не змінено.',
  },
} as const;

function compose(to: string, subject: string, intro: string, action: string, url: string, notes: string[]): Mail {
  const text = [intro, '', `${action}: ${url}`, '', ...notes].join('\n');
  const html = [
    `<p>${escape(intro)}</p>`,
    `<p><a href="${escape(url)}">${escape(action)}</a></p>`,
    ...notes.map((note) => `<p>${escape(note)}</p>`),
  ].join('');
  return { to, subject, text, html };
}

export function verificationMail(input: {
  to: string;
  name: string;
  locale: string;
  code: string;
  ttlMinutes: number;
}): Mail {
  const copy = COPY[input.locale === 'en' ? 'en' : 'uk'];
  const text = [
    copy.verifyIntro(input.name),
    '',
    `${copy.verifyAction}: ${input.code}`,
    '',
    copy.verifyExpiry(input.ttlMinutes),
    copy.verifyIgnore,
  ].join('\n');
  const html = [
    `<p>${escape(copy.verifyIntro(input.name))}</p>`,
    `<p>${escape(copy.verifyAction)}: <strong style="font-size:24px;letter-spacing:4px">${escape(input.code)}</strong></p>`,
    `<p>${escape(copy.verifyExpiry(input.ttlMinutes))}</p>`,
    `<p>${escape(copy.verifyIgnore)}</p>`,
  ].join('');
  return { to: input.to, subject: copy.verifySubject, text, html };
}

export function accountExistsMail(input: { to: string; name: string; locale: string; appUrl: string }): Mail {
  const copy = COPY[input.locale === 'en' ? 'en' : 'uk'];
  const url = `${input.appUrl.replace(/\/$/, '')}/login`;
  return compose(input.to, copy.existsSubject, copy.existsIntro(input.name), copy.existsAction, url, [
    copy.existsIgnore,
  ]);
}
