import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class AddDependencyDto {
  @ApiProperty({ format: 'uuid', description: 'The card that will be blocked by this card' })
  @IsUUID()
  blockedId!: string;
}

export class RelatedCardDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) columnId!: string | null;
  @ApiProperty({ nullable: true, type: String }) columnName!: string | null;
  @ApiProperty() done!: boolean;
  @ApiProperty() archived!: boolean;
}

export class DependenciesDto {
  @ApiProperty({ type: [RelatedCardDto], description: 'Cards that block this card' }) blockedBy!: RelatedCardDto[];
  @ApiProperty({ type: [RelatedCardDto], description: 'Cards that this card blocks' }) blocks!: RelatedCardDto[];
}
