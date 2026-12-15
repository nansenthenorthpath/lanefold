const base = process.env.BASE_URL ?? 'http://127.0.0.1:3100';
const email = process.env.BENCH_EMAIL ?? 'olena.shevchenko@lanefold.test';
const password = process.env.BENCH_PASSWORD ?? 'Password123!';
const requests = Number(process.env.BENCH_REQUESTS ?? 200);
const warmup = 20;

interface Scenario {
  name: string;
  query: (context: Context) => Record<string, string>;
  pages?: number;
}

interface Context {
  assignee: string;
  label: string;
  labels: string[];
}

const scenarios: Scenario[] = [
  { name: 'no query, no filters', query: () => ({}) },
  { name: 'plain term (UA)', query: () => ({ q: 'платіжка' }) },
  { name: 'plain term (EN)', query: () => ({ q: 'payment' }) },
  { name: 'typo term', query: () => ({ q: 'авторизцая' }) },
  { name: 'two words', query: () => ({ q: 'payment checkout' }) },
  {
    name: 'filters: priority + assignee + label',
    query: (c) => ({ priority: 'HIGH,URGENT', assignee: c.assignee, label: c.label }),
  },
  { name: 'query + filters', query: (c) => ({ q: 'авторизація', priority: 'HIGH,URGENT', label: c.label }) },
  { name: 'custom field filter', query: () => ({ 'cf.team': 'Platform,Growth', 'cf.story_points.min': '3' }) },
  { name: 'deadline range', query: () => ({ deadlineFrom: '2026-12-01', deadlineTo: '2027-01-31' }) },
  { name: 'deep pages (page 20, one request)', query: () => ({ q: 'payment' }), pages: 20 },
];

async function json(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${base}${path}`, init);
  if (!response.ok) throw new Error(`${path} -> ${response.status} ${await response.text()}`);
  return response.json();
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

async function main(): Promise<void> {
  const login = (await json('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })) as { accessToken: string; user: { id: string } };
  const headers = { Authorization: `Bearer ${login.accessToken}` };
  const boards = (await json('/api/boards', { headers })) as { id: string; name: string }[];
  const big = process.env.BENCH_BOARD ?? boards.find((board) => board.name === 'Product roadmap')?.id;
  if (!big) throw new Error('No board to measure');
  const detail = (await json(`/api/boards/${big}`, { headers })) as { labels: { id: string }[] };
  const context: Context = {
    assignee: login.user.id,
    label: detail.labels[0]?.id ?? '',
    labels: detail.labels.map((label) => label.id),
  };

  const total = ((await json(`/api/boards/${big}/cards/search?limit=1`, { headers })) as { total: number }).total;
  process.stdout.write(`board ${big}: ${total} cards, ${requests} requests per scenario\n\n`);
  process.stdout.write(
    'scenario'.padEnd(42) + 'p50 ms'.padStart(9) + 'p95 ms'.padStart(9) + 'max ms'.padStart(9) + '\n',
  );

  let worst = 0;
  for (const scenario of scenarios) {
    const times: number[] = [];
    let cursor: string | undefined;
    for (let page = 1; page < (scenario.pages ?? 1); page += 1) {
      const params = new URLSearchParams({ ...scenario.query(context), limit: '50', ...(cursor ? { cursor } : {}) });
      const body = (await json(`/api/boards/${big}/cards/search?${params}`, { headers })) as {
        nextCursor: string | null;
      };
      cursor = body.nextCursor ?? undefined;
    }
    for (let index = 0; index < requests + warmup; index += 1) {
      const started = performance.now();
      const params = new URLSearchParams({ ...scenario.query(context), limit: '50', ...(cursor ? { cursor } : {}) });
      await json(`/api/boards/${big}/cards/search?${params}`, { headers });
      if (index >= warmup) times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const p95 = percentile(times, 95);
    worst = Math.max(worst, p95);
    process.stdout.write(
      scenario.name.padEnd(42) +
        percentile(times, 50).toFixed(1).padStart(9) +
        p95.toFixed(1).padStart(9) +
        (times.at(-1) ?? 0).toFixed(1).padStart(9) +
        '\n',
    );
  }

  const columns = (await json(`/api/boards/${big}`, { headers })) as { columns: { id: string }[] };
  const firstColumn = columns.columns[0]?.id ?? '';
  const page = (await json(`/api/columns/${firstColumn}/cards?limit=2`, { headers })) as { items: { id: string }[] };
  const [first, second] = page.items;
  let toggle = false;
  const others: { name: string; run: () => Promise<unknown> }[] = [
    { name: 'board load (columns, labels, members)', run: () => json(`/api/boards/${big}`, { headers }) },
    { name: 'column page (50 cards)', run: () => json(`/api/columns/${firstColumn}/cards?limit=50`, { headers }) },
  ];
  if (first && second) {
    others.push({
      name: 'move a card inside its column',
      run: () => {
        toggle = !toggle;
        return json(`/api/cards/${first.id}/move`, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ columnId: firstColumn, afterId: toggle ? second.id : null }),
        });
      },
    });
  }
  for (const other of others) {
    const times: number[] = [];
    for (let index = 0; index < requests + warmup; index += 1) {
      const started = performance.now();
      await other.run();
      if (index >= warmup) times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const p95 = percentile(times, 95);
    worst = Math.max(worst, p95);
    process.stdout.write(
      other.name.padEnd(42) +
        percentile(times, 50).toFixed(1).padStart(9) +
        p95.toFixed(1).padStart(9) +
        (times.at(-1) ?? 0).toFixed(1).padStart(9) +
        '\n',
    );
  }
  process.stdout.write(`\nworst p95: ${worst.toFixed(1)} ms (budget 150 ms)\n`);
  process.exitCode = worst <= 150 ? 0 : 1;
}

void main();
