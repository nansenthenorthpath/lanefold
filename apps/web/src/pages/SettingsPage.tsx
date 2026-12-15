import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api, unwrap } from '../api/client';
import { LOCALES, useI18n } from '../i18n/i18n';
import { useTheme, type ThemeChoice } from '../theme/theme';
import { usePageTitle } from '../ui/hooks';
import { useSurface, type SurfaceStyle } from '../ui/surface-style';

type Profile = { timeZone?: string; locale?: 'uk' | 'en'; digestEnabled?: boolean };

export function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  usePageTitle(t('nav.settings'));
  const { choice, setChoice } = useTheme();
  const { style, setStyle } = useSurface();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => unwrap(api.GET('/api/auth/me')) });
  const save = useMutation({
    mutationFn: (body: Profile) => unwrap(api.PATCH('/api/auth/me', { body })),
    onSuccess: (data) => queryClient.setQueryData(['me'], data),
  });
  const zones = useMemo(() => {
    const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return me.data && !list.includes(me.data.timeZone) ? [me.data.timeZone, ...list] : list;
  }, [me.data]);

  const themes: ThemeChoice[] = ['light', 'dark', 'system'];
  const surfaces: SurfaceStyle[] = ['glass', 'frosted', 'solid'];

  return (
    <div className="screen">
      <h1 className="visually-hidden">{t('nav.settings')}</h1>
      <div className="screen__body settings">
        <section className="settings__group" aria-labelledby="set-profile">
          <h2 id="set-profile" className="group-label">
            {t('settings.profile')}
          </h2>
          <dl className="facts">
            <div>
              <dt>{t('settings.name')}</dt>
              <dd>{me.data?.name ?? '…'}</dd>
            </div>
            <div>
              <dt>{t('login.email')}</dt>
              <dd>{me.data?.email ?? '…'}</dd>
            </div>
          </dl>
        </section>

        <section className="settings__group" aria-labelledby="set-look">
          <h2 id="set-look" className="group-label">
            {t('settings.appearance')}
          </h2>
          <div className="setting">
            <label htmlFor="set-language">{t('nav.language')}</label>
            <select
              id="set-language"
              className="select"
              value={locale}
              onChange={(event) => {
                const next = event.target.value === 'en' ? 'en' : 'uk';
                setLocale(next);
                save.mutate({ locale: next });
              }}
            >
              {LOCALES.map((code) => (
                <option key={code} value={code}>
                  {code === 'uk' ? 'Українська' : 'English'}
                </option>
              ))}
            </select>
          </div>
          <div className="setting">
            <span id="set-theme">{t('nav.theme')}</span>
            <div className="segmented" role="radiogroup" aria-labelledby="set-theme">
              {themes.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={choice === id}
                  className={`segmented__item${choice === id ? ' is-on' : ''}`}
                  onClick={() => setChoice(id)}
                >
                  {t(`theme.${id}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="setting">
            <span id="set-surface">{t('settings.surface')}</span>
            <div className="segmented" role="radiogroup" aria-labelledby="set-surface">
              {surfaces.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={style === id}
                  className={`segmented__item${style === id ? ' is-on' : ''}`}
                  onClick={() => setStyle(id)}
                >
                  {t(`surface.${id}`)}
                </button>
              ))}
            </div>
            <p className="setting__hint">{t('settings.surfaceHint')}</p>
          </div>
        </section>

        <section className="settings__group" aria-labelledby="set-digest">
          <h2 id="set-digest" className="group-label">
            {t('settings.digest')}
          </h2>
          <div className="setting setting--row">
            <label htmlFor="set-digest-on">{t('settings.digestOn')}</label>
            <input
              id="set-digest-on"
              type="checkbox"
              role="switch"
              className="switch"
              checked={me.data?.digestEnabled ?? true}
              disabled={!me.data || save.isPending}
              onChange={(event) => save.mutate({ digestEnabled: event.target.checked })}
            />
          </div>
          <div className="setting">
            <label htmlFor="set-zone">{t('settings.timeZone')}</label>
            <select
              id="set-zone"
              className="select"
              value={me.data?.timeZone ?? ''}
              disabled={!me.data || save.isPending}
              onChange={(event) => save.mutate({ timeZone: event.target.value })}
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
            <p className="setting__hint">{t('settings.timeZoneHint')}</p>
          </div>
          {save.isError && (
            <div className="form-alert" role="alert">
              {t('error.generic')}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
