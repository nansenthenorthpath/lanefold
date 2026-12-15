import { ApiProperty } from '@nestjs/swagger';
import { CardDto } from './cards.dto';

export class ColumnCardsDto {
  @ApiProperty({ type: [CardDto] }) items!: CardDto[];
  @ApiProperty({ nullable: true, type: String, description: 'Pass as `cursor` to read the next page' }) nextCursor!:
    string | null;
}
