import { useI18n } from '../i18n/i18n';
import type { NotificationItem } from './use-notifications';

export function useDescribe() {
  const { t } = useI18n();
  return (item: NotificationItem): string => {
    if (item.kind === 'SYSTEM') {
      const summary = item.summary as {
        kind?: string;
        changed?: number;
        skipped?: number;
        ruleName?: string;
        error?: string;
        created?: number;
        failed?: number;
        status?: string;
      };
      if (summary.kind === 'import')
        return t('notifications.import', { created: summary.created ?? 0, failed: summary.failed ?? 0 });
      if (summary.kind === 'automation_failed')
        return t('notifications.automationFailed', { rule: summary.ruleName ?? '', error: summary.error ?? '' });
      return t('notifications.bulk', { changed: summary.changed ?? 0, skipped: summary.skipped ?? 0 });
    }
    const who = item.actorName ?? t('history.someone');
    const card = item.cardTitle ?? '';
    if (item.kind === 'MENTION') return t('notifications.mention', { who, card });
    if (item.kind === 'ASSIGNED') return t('notifications.assigned', { who, card });
    return item.eventCount > 1
      ? t('notifications.changedMany', { who, card, count: item.eventCount })
      : t('notifications.changed', { who, card });
  };
}
