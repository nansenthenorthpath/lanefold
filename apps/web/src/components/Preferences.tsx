import { Languages, Moon, Sun, SunMoon } from 'lucide-react';
import { useI18n, LOCALES } from '../i18n/i18n';
import { useTheme, type ThemeChoice } from '../theme/theme';

const NEXT: Record<ThemeChoice, ThemeChoice> = { light: 'dark', dark: 'system', system: 'light' };
const ICONS = { light: Sun, dark: Moon, system: SunMoon };

export function Preferences() {
  const { locale, setLocale, t } = useI18n();
  const { choice, setChoice } = useTheme();
  const Icon = ICONS[choice];
  return (
    <>
      <label className="visually-hidden" htmlFor="locale-select">
        {t('nav.language')}
      </label>
      <Languages size={18} aria-hidden="true" />
      <select
        id="locale-select"
        className="select"
        value={locale}
        onChange={(event) => setLocale(event.target.value === 'en' ? 'en' : 'uk')}
      >
        {LOCALES.map((code) => (
          <option key={code} value={code}>
            {code === 'uk' ? 'Українська' : 'English'}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn--icon"
        onClick={() => setChoice(NEXT[choice])}
        aria-label={`${t('nav.theme')}: ${t(`theme.${choice}`)}`}
        title={`${t('nav.theme')}: ${t(`theme.${choice}`)}`}
      >
        <Icon size={18} aria-hidden="true" />
      </button>
    </>
  );
}
