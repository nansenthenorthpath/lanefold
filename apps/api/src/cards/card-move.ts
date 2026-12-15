export interface Neighbours {
  lower: string | null;
  upper: string | null;
}

export function neighbourKeys(sortedPositions: string[], afterPosition: string | null | undefined): Neighbours {
  if (afterPosition === undefined) return { lower: sortedPositions.at(-1) ?? null, upper: null };
  if (afterPosition === null) return { lower: null, upper: sortedPositions[0] ?? null };
  const index = sortedPositions.indexOf(afterPosition);
  return { lower: afterPosition, upper: sortedPositions[index + 1] ?? null };
}
