import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CustomFieldDto } from '../boards/boards.dto';
import { AppException } from '../common/errors/app-exception';
import { TransactionRunner } from '../prisma/transaction-runner';
import { CreateCustomFieldDto, UpdateCustomFieldDto } from './custom-fields.dto';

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

  update(fieldId: string, dto: UpdateCustomFieldDto): Promise<CustomFieldDto> {
    if (dto.name === undefined && dto.options === undefined) {
      throw new AppException(400, 'VALIDATION_FAILED', 'Provide a name or options to change');
    }
    return this.transactions.run(async (tx, events) => {
      await tx.$queryRaw`SELECT id FROM custom_fields WHERE id = ${fieldId}::uuid FOR UPDATE`;
      const field = await tx.customField.findUnique({ where: { id: fieldId } });
      if (!field) throw new AppException(404, 'NOT_FOUND', 'The field was not found');
      if (dto.options !== undefined) {
        if (field.type !== 'SELECT') {
          throw new AppException(422, 'VALIDATION_FAILED', 'Only select fields have options');
        }
        const kept = new Set(dto.options);
        const used = await tx.$queryRaw<{ value: string }[]>`
          SELECT DISTINCT custom ->> ${field.key}::text AS value FROM cards
          WHERE board_id = ${field.boardId}::uuid AND custom ? ${field.key}::text`;
        const dropped = used.map((row) => row.value).filter((value) => !kept.has(value));
        if (dropped.length > 0) {
          throw new AppException(409, 'OPTION_IN_USE', 'Cards still use options you are removing', {
            options: dropped.sort(),
          });
        }
      }
      const updated = await tx.customField.update({
        where: { id: fieldId },
        data: {
          name: dto.name,
          options: dto.options === undefined ? undefined : (dto.options as Prisma.InputJsonArray),
        },
      });
      const result = {
        id: updated.id,
        key: updated.key,
        name: updated.name,
        type: updated.type,
        options: Array.isArray(updated.options) ? updated.options.map(String) : null,
      };
      events.emit({ type: 'customField.updated', boardId: field.boardId, data: { field: result } });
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
