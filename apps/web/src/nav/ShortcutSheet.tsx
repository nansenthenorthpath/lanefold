import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n/i18n';

const ROWS = [
  ['⌘K / Ctrl K', 'shortcuts.palette'],
  ['[', 'shortcuts.sidebar'],
  ['⌘1 / Ctrl 1', 'shortcuts.goBoards'],
  ['⌘2 / Ctrl 2', 'shortcuts.goMyWork'],
  ['⌘3 / Ctrl 3', 'shortcuts.goInbox'],
  ['⌘, / Ctrl ,', 'shortcuts.goSettings'],
  ['?', 'shortcuts.help'],
  ['Space ↑ ↓ ← →', 'shortcuts.dragCard'],
  ['Esc', 'shortcuts.cancel'],
] as const;

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog open={open} title={t('shortcuts.title')} onClose={onClose}>
      <dl className="shortcut-list">
        {ROWS.map(([keys, label]) => (
          <div key={label} className="shortcut-list__row">
            <dt>{t(label)}</dt>
            <dd>
              {keys.split(' ').map((key, index) => (
                <kbd key={`${key}-${index}`} className="kbd">
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  );
}
