import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { stringify } from 'csv-stringify/sync';
import type { Response } from 'express';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { ExportService } from './export.service';
import { CancelImportDto, ImportDto, ImportErrorPageDto, StartImportDto } from './imports.dto';
import { ImportsService } from './imports.service';
import { neutralise } from './row-parser';

@ApiTags('import-export')
@Controller()
export class ImportsController {
  constructor(
    private readonly imports: ImportsService,
    private readonly exporter: ExportService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('boards/:boardId/imports')
  @BoardAccess('import.manage')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiCreatedResponse({ type: ImportDto })
  upload(
    @Access() access: AccessContext,
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<ImportDto> {
    if (!file) throw new AppException(400, 'VALIDATION_FAILED', 'Attach a CSV file in the "file" field');
    return this.imports.register(access.boardId, user.id, file);
  }

  @Get('imports/:id')
  @BoardAccess('import.manage', 'import')
  @ApiOkResponse({ type: ImportDto })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ImportDto> {
    return this.imports.get(id);
  }

  @Post('imports/:id/start')
  @HttpCode(200)
  @BoardAccess('import.manage', 'import')
  @ApiOkResponse({ type: ImportDto })
  start(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StartImportDto): Promise<ImportDto> {
    return this.imports.start(id, dto);
  }

  @Post('imports/:id/cancel')
  @HttpCode(200)
  @BoardAccess('import.manage', 'import')
  @ApiOkResponse({ type: ImportDto })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelImportDto): Promise<ImportDto> {
    return this.imports.cancel(id, dto.mode === 'rollback' ? 'rollback' : 'keep');
  }

  @Get('imports/:id/errors')
  @BoardAccess('import.manage', 'import')
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ type: ImportErrorPageDto })
  errors(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ): Promise<ImportErrorPageDto> {
    return this.imports.errors(id, Math.min(Math.max(Number(limit) || 50, 1), 200), cursor);
  }

  @Get('imports/:id/errors.csv')
  @BoardAccess('import.manage', 'import')
  async errorsCsv(@Param('id', ParseUUIDPipe) id: string, @Res() response: Response): Promise<void> {
    const row = await this.prisma.import.findUniqueOrThrow({ where: { id } });
    const headers = row.headers as string[];
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="import-errors.csv"');
    response.write('\uFEFF' + stringify([['row', 'field', 'reason', ...headers]]));
    let after = BigInt(0);
    for (;;) {
      const batch = await this.prisma.importError.findMany({
        where: { importId: id, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: 1000,
      });
      if (batch.length === 0) break;
      response.write(
        stringify(
          batch.map((item) => [
            item.rowNumber,
            item.field,
            item.reason,
            ...(item.raw as string[]).map((cell) => neutralise(String(cell))),
          ]),
        ),
      );
      after = batch[batch.length - 1]?.id ?? after;
    }
    response.end();
  }

  @Get('boards/:boardId/export.csv')
  @BoardAccess('board.read')
  @ApiQuery({ name: 'q', required: false, description: 'Any of the card search parameters limit what is exported' })
  async export(
    @Access() access: AccessContext,
    @Query() query: Record<string, unknown>,
    @Res() response: Response,
  ): Promise<void> {
    await this.exporter.stream(access.boardId, query, response);
  }
}
