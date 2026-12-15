import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n/i18n';
import type { BoardDetail, Card } from '../board/board-cache';
import { conflictingFields, type CardPatch } from './card-form';
import { useFormat } from './format';

interface Props {
  board: BoardDetail;
  open: boolean;
  base: Card;
  theirs: Card;
  mine: CardPatch;
  busy: boolean;
  onTakeTheirs: () => void;
  onOverwrite: () => void;
  onClose: () => void;
}

function value(card: Card | CardPatch, field: string): unknown {
  if (field.startsWith('custom.')) return (card.custom as Record<string, unknown> | undefined)?.[field.slice(7)];
  return (card as Record<string, unknown>)[field];
}

export function ConflictDialog({ board, open, base, theirs, mine, busy, onTakeTheirs, onOverwrite, onClose }: Props) {
  const { t } = useI18n();
  const { show, fieldName } = useFormat(board);
  const fields = conflictingFields(mine, base, theirs);

  return (
    <Dialog open={open} title={t('conflict.title')} onClose={onClose}>
      <p>{t('conflict.body')}</p>
      <table className="conflict">
        <thead>
          <tr>
            <th scope="col" />
            <th scope="col">{t('conflict.their')}</th>
            <th scope="col">{t('conflict.yours')}</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field}>
              <th scope="row">{fieldName(field)}</th>
              <td>{show(field, value(theirs, field))}</td>
              <td>{show(field, value(mine, field))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">{t('conflict.other')}</p>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn" onClick={onTakeTheirs} disabled={busy}>
          {t('conflict.theirs')}
        </button>
        <button type="button" className="btn btn--primary" onClick={onOverwrite} disabled={busy}>
          {t('conflict.overwrite')}
        </button>
      </div>
    </Dialog>
  );
}
