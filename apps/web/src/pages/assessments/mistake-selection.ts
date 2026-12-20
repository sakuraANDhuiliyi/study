type SelectableMistake = { id: string; available: boolean; question?: unknown; review?: unknown };
export function canSelectMistake(item: SelectableMistake) {
  return item.available && Boolean(item.question) && item.review !== null;
}
export function selectMistakePage<T extends SelectableMistake>(
  selected: Record<string, T>,
  items: T[],
  limit: number,
): Record<string, T> {
  const result = { ...selected };
  let remaining = limit - Object.keys(selected).length;
  for (const item of items) {
    if (remaining <= 0) break;
    if (result[item.id] || !canSelectMistake(item)) continue;
    result[item.id] = item;
    remaining--;
  }
  return result;
}
