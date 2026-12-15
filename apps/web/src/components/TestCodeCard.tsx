import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/i18n';

export function TestCodeCard({ code }: { code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => setCopied(true));
  };
  return (
    <aside className="testcode" aria-labelledby="testcode-title">
      <h2 id="testcode-title" className="testcode__title">
        {t('testcode.title')}
      </h2>
      <p className="testcode__body">{t('testcode.body')}</p>
      <div className="testcode__row">
        <output className="testcode__digits num">{code}</output>
        <button type="button" className="btn btn--sm" onClick={copy}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copied ? t('testcode.copied') : t('testcode.copy')}</span>
        </button>
      </div>
    </aside>
  );
}
