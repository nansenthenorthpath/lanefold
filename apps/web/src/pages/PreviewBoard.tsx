import { useI18n } from '../i18n/i18n';
import type { MessageKey } from '../i18n/locales/en';
import { Avatar } from '../ui/Avatar';

interface PreviewCard {
  key: MessageKey;
  who: string;
  tag?: MessageKey;
  late?: boolean;
  done?: [number, number];
}

const COLUMNS: { name: MessageKey; limit?: number; cards: PreviewCard[] }[] = [
  { name: 'preview.col.todo', cards: [{ key: 'preview.card.1', who: 'Софія Мороз', tag: 'preview.tag.design' }, { key: 'preview.card.2', who: 'Daniel Carter' }] },
  {
    name: 'preview.col.doing',
    limit: 4,
    cards: [
      { key: 'preview.card.3', who: 'Олена Шевченко', tag: 'preview.tag.bug', done: [2, 4] },
      { key: 'preview.card.4', who: 'Тарас Мельник', late: true },
      { key: 'preview.card.5', who: 'Emma Walker', tag: 'preview.tag.perf' },
    ],
  },
  { name: 'preview.col.review', limit: 3, cards: [{ key: 'preview.card.6', who: 'Андрій Коваленко', tag: 'preview.tag.feature' }] },
];

export function PreviewBoard() {
  const { t } = useI18n();
  return (
    <div className="preview">
      <div className="preview__bar">{t('preview.board')}</div>
      <div className="preview__cols">
        {COLUMNS.map((column) => (
          <div key={column.name} className="preview__col">
            <div className="preview__head">
              <span>{t(column.name)}</span>
              <span className="num">{column.limit ? `${column.cards.length}/${column.limit}` : column.cards.length}</span>
            </div>
            {column.cards.map((card) => (
              <div key={card.key} className="preview__card">
                <span className="preview__title">{t(card.key)}</span>
                <span className="preview__foot">
                  {card.tag && <span className="preview__tag">{t(card.tag)}</span>}
                  {card.done && <span className="num preview__meta">{card.done[0]}/{card.done[1]}</span>}
                  {card.late && <span className="preview__late">{t('preview.late')}</span>}
                  <Avatar name={card.who} size={20} />
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
