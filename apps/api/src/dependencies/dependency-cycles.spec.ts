import { AppException } from '../common/errors/app-exception';
import { DependenciesService } from './dependencies.service';

const BOARD = 'board-1';

function build(cards: string[]) {
  const edges: [string, string][] = [];
  const tx = {
    card: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.filter((id) => cards.includes(id)).map((id) => ({ id, boardId: BOARD, title: id.toUpperCase() })),
    },
    $executeRaw: async () => 0,
    cardDependency: {
      findUnique: async ({ where }: { where: { blockerId_blockedId: { blockerId: string; blockedId: string } } }) =>
        edges.find(
          ([from, to]) => from === where.blockerId_blockedId.blockerId && to === where.blockerId_blockedId.blockedId,
        ) ?? null,
      create: async ({ data }: { data: { blockerId: string; blockedId: string } }) => {
        edges.push([data.blockerId, data.blockedId]);
      },
    },
    cardActivity: { createMany: async () => undefined },
    $queryRaw: async (_strings: TemplateStringsArray, fromId: string, toId: string) => {
      const queue: string[][] = [[fromId]];
      const seen = new Set([fromId]);
      while (queue.length > 0) {
        const path = queue.shift() as string[];
        for (const [from, to] of edges) {
          if (from !== path[path.length - 1]) continue;
          if (to === toId) return [{ path: [...path, to] }];
          if (!seen.has(to)) {
            seen.add(to);
            queue.push([...path, to]);
          }
        }
      }
      return [];
    },
  };
  const transactions = {
    run: <T>(work: (tx: unknown, events: { emit: () => void }) => Promise<T>) => work(tx, { emit: () => undefined }),
  };
  const prisma = { $queryRaw: async () => [] };
  const service = new DependenciesService(prisma as never, transactions as never);
  return { service, edges };
}

const ids = (count: number) => Array.from({ length: count }, (_, index) => `c${index + 1}`);

async function rejection(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (error) {
    return error as AppException;
  }
  throw new Error('Expected the call to be rejected');
}

describe('dependency cycles', () => {
  it('rejects a card that blocks itself', () => {
    const { service } = build(ids(1));
    expect(() => service.add('c1', 'c1', 'user')).toThrow(expect.objectContaining({ code: 'DEPENDENCY_SELF' }));
  });

  it('rejects a direct cycle between two cards', async () => {
    const { service, edges } = build(ids(2));
    await service.add('c1', 'c2', 'user');
    const error = await rejection(service.add('c2', 'c1', 'user'));
    expect(error.code).toBe('DEPENDENCY_CYCLE');
    expect(edges).toEqual([['c1', 'c2']]);
  });

  it('rejects the closing link of a chain of seven cards and names every card on the path', async () => {
    const chain = ids(7);
    const { service, edges } = build(chain);
    for (let index = 0; index < chain.length - 1; index += 1)
      await service.add(chain[index]!, chain[index + 1]!, 'user');
    const error = await rejection(service.add('c7', 'c1', 'user'));
    expect(error.code).toBe('DEPENDENCY_CYCLE');
    expect((error.details as { path: { id: string }[] }).path.map((card) => card.id)).toEqual([
      'c7',
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
      'c6',
      'c7',
    ]);
    expect(edges).toHaveLength(6);
  });

  it('accepts a diamond because it has no cycle', async () => {
    const { service, edges } = build(ids(4));
    for (const [from, to] of [
      ['c1', 'c2'],
      ['c1', 'c3'],
      ['c2', 'c4'],
      ['c3', 'c4'],
    ] as const)
      await service.add(from, to, 'user');
    expect(edges).toHaveLength(4);
  });

  it('treats a repeated link as already done', async () => {
    const { service, edges } = build(ids(2));
    await service.add('c1', 'c2', 'user');
    await service.add('c1', 'c2', 'user');
    expect(edges).toHaveLength(1);
  });
});
