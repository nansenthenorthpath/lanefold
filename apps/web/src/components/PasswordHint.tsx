import { Check, Circle } from 'lucide-react';
import { passwordChecks } from '@lanefold/shared';
import { useI18n } from '../i18n/i18n';
import type { MessageKey } from '../i18n/locales/en';

const RULES: { key: keyof ReturnType<typeof passwordChecks>; label: MessageKey }[] = [
  { key: 'length', label: 'password.hint.length' },
  { key: 'lower', label: 'password.hint.lower' },
  { key: 'upper', label: 'password.hint.upper' },
  { key: 'digit', label: 'password.hint.digit' },
];

export function PasswordHint({ id, password }: { id: string; password: string }) {
  const { t } = useI18n();
  const checks = passwordChecks(password);
  return (
    <div id={id} className="pwhint">
      <span className="pwhint__title">{t('password.hint.title')}</span>
      <ul className="pwhint__list">
        {RULES.map((rule) => {
          const met = checks[rule.key];
          return (
            <li key={rule.key} className={`pwhint__item${met ? ' is-met' : ''}`}>
              {met ? <Check size={13} aria-hidden="true" /> : <Circle size={13} aria-hidden="true" />}
              <span>{t(rule.label)}</span>
              <span className="visually-hidden">{met ? t('password.hint.met') : t('password.hint.open')}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
