import { ApiProperty } from '@nestjs/swagger';
import { CardDto } from '../cards/cards.dto';

export class FacetValueDto {
  @ApiProperty({ description: 'A user id, label id, priority or option; "none" means unassigned' }) value!: string;
  @ApiProperty() count!: number;
}

export class FacetsDto {
  @ApiProperty({ type: [FacetValueDto] }) assignee!: FacetValueDto[];
  @ApiProperty({ type: [FacetValueDto] }) priority!: FacetValueDto[];
  @ApiProperty({ type: [FacetValueDto] }) label!: FacetValueDto[];
  @ApiProperty({ type: [FacetValueDto], description: 'Values "yes" and "no": has an unfinished blocker' })
  blocked!: FacetValueDto[];
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'array', items: { $ref: '#/components/schemas/FacetValueDto' } },
  })
  custom!: Record<string, FacetValueDto[]>;
}

export class HighlightDto {
  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'number' } },
    description: 'Start and end offsets in the title',
  })
  title!: [number, number][];
  @ApiProperty({ description: 'A short piece of the description around the first match' }) snippet!: string;
  @ApiProperty({ type: 'array', items: { type: 'array', items: { type: 'number' } } }) snippetRanges!: [
    number,
    number,
  ][];
}

export class SearchItemDto {
  @ApiProperty({ type: CardDto }) card!: CardDto;
  @ApiProperty({ type: HighlightDto }) highlight!: HighlightDto;
}

export class SearchResultDto {
  @ApiProperty({ type: [SearchItemDto] }) items!: SearchItemDto[];
  @ApiProperty() total!: number;
  @ApiProperty({ type: FacetsDto }) facets!: FacetsDto;
  @ApiProperty({ nullable: true, type: String }) nextCursor!: string | null;
  @ApiProperty({ description: 'The moment the result set is frozen at; cards created later are not included' })
  asOf!: string;
  @ApiProperty({ enum: ['relevance', 'recent'] }) sort!: string;
}
