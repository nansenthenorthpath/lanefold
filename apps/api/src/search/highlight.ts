export type Range = [start: number, end: number];

export interface Highlight {
  title: Range[];
  snippet: string;
  snippetRanges: Range[];
}

const WORD = /[\p{L}\p{N}]+/gu;
const SNIPPET_LENGTH = 160;

function trigrams(word: string): Set<string> {
  const padded = `  ${word} `;
  const result = new Set<string>();
  for (let index = 0; index + 3 <= padded.length; index += 1) result.add(padded.slice(index, index + 3));
  return result;
}

export function similarity(a: string, b: string): number {
  const left = trigrams(a);
  const right = trigrams(b);
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function matches(word: string, token: string): boolean {
  if (word === token) return true;
  if (token.length >= 3 && word.startsWith(token)) return true;
  if (word.length >= 4 && token.startsWith(word)) return true;
  return Math.min(word.length, token.length) >= 4 && similarity(word, token) >= 0.4;
}

export function rangesFor(text: string, tokens: string[]): Range[] {
  const ranges: Range[] = [];
  for (const match of text.matchAll(WORD)) {
    const word = match[0].toLowerCase();
    if (tokens.some((token) => matches(word, token))) ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

export function buildHighlight(title: string, description: string, tokens: string[]): Highlight {
  if (tokens.length === 0) return { title: [], snippet: '', snippetRanges: [] };
  const all = rangesFor(description, tokens);
  const first = all[0]?.[0] ?? 0;
  const start = Math.max(0, first - 40);
  const snippet = description.slice(start, start + SNIPPET_LENGTH);
  const snippetRanges = all
    .filter(([from, to]) => from >= start && to <= start + snippet.length)
    .map(([from, to]): Range => [from - start, to - start]);
  return { title: rangesFor(title, tokens), snippet, snippetRanges };
}
