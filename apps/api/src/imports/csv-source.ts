import { createReadStream } from 'node:fs';
import { parse } from 'csv-parse';
import { detectDelimiter } from './row-parser';

export async function readHeaderAndPreview(
  path: string,
  previewRows: number,
): Promise<{ delimiter: string; headers: string[]; preview: string[][] }> {
  const first = await readFirstLine(path);
  const delimiter = detectDelimiter(first);
  const parser = createReadStream(path).pipe(
    parse({
      delimiter,
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      to_line: previewRows + 1,
      relax_quotes: true,
    }),
  );
  const rows: string[][] = [];
  for await (const record of parser) rows.push((record as string[]).map(String));
  const [headers = [], ...preview] = rows;
  return { delimiter, headers: headers.map((header) => header.trim()), preview };
}

async function readFirstLine(path: string): Promise<string> {
  const stream = createReadStream(path, { encoding: 'utf8', highWaterMark: 4096 });
  let buffer = '';
  for await (const chunk of stream) {
    buffer += chunk as string;
    const end = buffer.search(/\r?\n/);
    if (end !== -1) {
      stream.destroy();
      return buffer.slice(0, end).replace(/^\uFEFF/, '');
    }
    if (buffer.length > 65536) break;
  }
  stream.destroy();
  return buffer.replace(/^\uFEFF/, '');
}

export function rowStream(path: string, delimiter: string) {
  return createReadStream(path).pipe(
    parse({ delimiter, bom: true, relax_column_count: true, skip_empty_lines: true, from_line: 2, relax_quotes: true }),
  );
}

export async function countRows(path: string, delimiter: string): Promise<number> {
  let count = 0;
  for await (const row of rowStream(path, delimiter)) {
    void row;
    count += 1;
  }
  return count;
}
