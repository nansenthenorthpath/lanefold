import { AppException } from '../common/errors/app-exception';
import { Tx } from '../prisma/transaction-runner';

const invalid = (what: string) => new AppException(422, 'REFERENCE_INVALID', `${what} does not belong to this board`);

export async function assertAssignee(tx: Tx, boardId: string, assigneeId: string): Promise<void> {
  const member = await tx.boardMember.findUnique({ where: { boardId_userId: { boardId, userId: assigneeId } } });
  if (!member) throw invalid('The assignee');
}

export async function assertLabels(tx: Tx, boardId: string, labelIds: string[]): Promise<string[]> {
  const unique = [...new Set(labelIds)];
  const found = await tx.label.count({ where: { boardId, id: { in: unique } } });
  if (found !== unique.length) throw invalid('A label');
  return unique;
}

export async function assertColumn(tx: Tx, boardId: string, columnId: string): Promise<void> {
  const column = await tx.column.findFirst({ where: { id: columnId, boardId }, select: { id: true } });
  if (!column) throw invalid('The column');
}
