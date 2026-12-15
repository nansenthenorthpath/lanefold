import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CustomFieldDto } from '../boards/boards.dto';
import { AppException } from '../common/errors/app-exception';
import { TransactionRunner } from '../prisma/transaction-runner';
import { CreateCustomFieldDto } from './custom-fields.dto';

@Injectable()
export class CustomFieldsService {
  constructor(private readonly transactions: TransactionRunner) {}

  create(boardId: string, dto: CreateCustomFieldDto): Promise<CustomFieldDto> {
    return this.transactions.run(async (tx, events) => {
      const exists = await tx.customField.findUnique({ where: { boardId_key: { boardId, key: dto.key } } });
      if (exists) throw new AppException(409, 'CUSTOM_FIELD_EXISTS', `A field with key "${dto.key}" already exists`);
      const field = await tx.customField.create({
        data: {
          boardId,
          key: dto.key,
          name: dto.name,
          type: dto.type as never,
          options: dto.type === 'SELECT' ? (dto.options as Prisma.InputJsonArray) : undefined,
        },
      });
      const result = {
        id: field.id,
        key: field.key,
        name: field.name,
        type: field.type,
        options: Array.isArray(field.options) ? field.options.map(String) : null,
      };
      events.emit({ type: 'customField.created', boardId, data: { field: result } });
      return result;
    });
  }

  remove(fieldId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const field = await tx.customField.findUnique({ where: { id: fieldId } });
      if (!field) throw new AppException(404, 'NOT_FOUND', 'The field was not found');
      await tx.$executeRaw`UPDATE cards SET custom = custom - ${field.key}::text WHERE board_id = ${field.boardId}::uuid AND custom ? ${field.key}`;
      await tx.customField.delete({ where: { id: fieldId } });
      events.emit({ type: 'customField.deleted', boardId: field.boardId, data: { fieldId, key: field.key } });
    });
  }
}
