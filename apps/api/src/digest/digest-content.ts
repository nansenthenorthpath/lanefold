export type Locale = 'uk' | 'en';

export interface DigestCard {
  id: string;
  boardId: string;
  boardName: string;
  title: string;
  deadline: Date;
}

export interface DigestMention {
  cardId: string;
  boardId: string;
  boardName: string;
  cardTitle: string;
  author: string;
  excerpt: string;
}

export interface DigestData {
  name: string;
  dueToday: DigestCard[];
  overdue: DigestCard[];
  mentions: DigestMention[];
}

const LIMIT = 15;

const words = {
  uk: {
    subject: 'Ваш день',
    greeting: (name: string) => `${name}, ось що чекає на вас.`,
    dueToday: 'Дедлайн сьогодні',
    overdue: 'Прострочено',
    mentions: 'Згадки за добу',
    more: (count: number) => `…і ще ${count}`,
    mentionLine: (author: string, card: string) => `${author} згадує вас у «${card}»`,
    footer: 'Вимкнути дайджест або змінити часовий пояс можна в профілі.',
    counts: (due: number, late: number, mentions: number) => {
      const parts: string[] = [];
      if (due) parts.push(`${due} на сьогодні`);
      if (late) parts.push(`${late} прострочено`);
      if (mentions) parts.push(`${mentions} ${plural('uk', mentions, ['згадка', 'згадки', 'згадок'])}`);
      return parts.join(', ');
    },
  },
  en: {
    subject: 'Your day',
    greeting: (name: string) => `${name}, here is what is waiting for you.`,
    dueToday: 'Due today',
    overdue: 'Overdue',
    mentions: 'Mentions in the last day',
    more: (count: number) => `…and ${count} more`,
    mentionLine: (author: string, card: string) => `${author} mentioned you in "${card}"`,
    footer: 'You can turn the digest off or change the time zone in your profile.',
    counts: (due: number, late: number, mentions: number) => {
      const parts: string[] = [];
      if (due) parts.push(`${due} due today`);
      if (late) parts.push(`${late} overdue`);
      if (mentions) parts.push(`${mentions} ${mentions === 1 ? 'mention' : 'mentions'}`);
      return parts.join(', ');
    },
  },
} as const;

function plural(locale: Locale, count: number, forms: [string, string, string]): string {
  const category = new Intl.PluralRules(locale).select(count);
  if (category === 'one') return forms[0];
  if (category === 'few') return forms[1];
  return forms[2];
}

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function isEmpty(data: DigestData): boolean {
  return data.dueToday.length + data.overdue.length + data.mentions.length === 0;
}

export function renderDigest(
  data: DigestData,
  locale: Locale,
  zone: string,
  appUrl: string,
): { subject: string; text: string; html: string } {
  const t = words[locale];
  const link = (boardId: string, cardId: string) => `${appUrl}/boards/${boardId}?card=${cardId}`;
  const date = (value: Date) =>
    new Intl.DateTimeFormat(locale === 'uk' ? 'uk-UA' : 'en-GB', {
      timeZone: zone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(value);
  const subject = `${t.subject}: ${t.counts(data.dueToday.length, data.overdue.length, data.mentions.length)}`;

  const textLines: string[] = [t.greeting(data.name), ''];
  const htmlParts: string[] = [`<p>${escape(t.greeting(data.name))}</p>`];

  const cardSection = (title: string, cards: DigestCard[]) => {
    if (cards.length === 0) return;
    textLines.push(`${title} (${cards.length})`);
    htmlParts.push(`<h3>${escape(title)} (${cards.length})</h3><ul>`);
    for (const card of cards.slice(0, LIMIT)) {
      textLines.push(
        `- ${card.title} · ${card.boardName} · ${date(card.deadline)}`,
        `  ${link(card.boardId, card.id)}`,
      );
      htmlParts.push(
        `<li><a href="${escape(link(card.boardId, card.id))}">${escape(card.title)}</a> · ${escape(card.boardName)} · ${escape(date(card.deadline))}</li>`,
      );
    }
    if (cards.length > LIMIT) {
      textLines.push(t.more(cards.length - LIMIT));
      htmlParts.push(`<li>${escape(t.more(cards.length - LIMIT))}</li>`);
    }
    htmlParts.push('</ul>');
    textLines.push('');
  };

  cardSection(t.overdue, data.overdue);
  cardSection(t.dueToday, data.dueToday);
  if (data.mentions.length > 0) {
    textLines.push(`${t.mentions} (${data.mentions.length})`);
    htmlParts.push(`<h3>${escape(t.mentions)} (${data.mentions.length})</h3><ul>`);
    for (const mention of data.mentions.slice(0, LIMIT)) {
      const line = t.mentionLine(mention.author, mention.cardTitle);
      textLines.push(`- ${line}: ${mention.excerpt}`, `  ${link(mention.boardId, mention.cardId)}`);
      htmlParts.push(
        `<li><a href="${escape(link(mention.boardId, mention.cardId))}">${escape(line)}</a><br>${escape(mention.excerpt)}</li>`,
      );
    }
    if (data.mentions.length > LIMIT) {
      textLines.push(t.more(data.mentions.length - LIMIT));
      htmlParts.push(`<li>${escape(t.more(data.mentions.length - LIMIT))}</li>`);
    }
    htmlParts.push('</ul>');
    textLines.push('');
  }
  textLines.push(t.footer);
  htmlParts.push(`<p style="color:#64748b">${escape(t.footer)}</p>`);
  return { subject, text: textLines.join('\n'), html: htmlParts.join('') };
}
