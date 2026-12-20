export type QuestionType = 'single' | 'multiple' | 'boolean' | 'blank' | 'short';
export type Blueprint = { type: QuestionType; count: number; scoreCents: number; difficulty: number };

export const blueprintPresets: { name: string; rows: Blueprint[] }[] = [
  {
    name: '随堂小测',
    rows: [
      { type: 'single', count: 3, scoreCents: 400, difficulty: 2 },
      { type: 'boolean', count: 2, scoreCents: 400, difficulty: 2 },
    ],
  },
  {
    name: '章节测试',
    rows: [
      { type: 'single', count: 4, scoreCents: 500, difficulty: 3 },
      { type: 'blank', count: 2, scoreCents: 500, difficulty: 3 },
      { type: 'short', count: 2, scoreCents: 1000, difficulty: 3 },
    ],
  },
  {
    name: '期末模拟',
    rows: [
      { type: 'single', count: 3, scoreCents: 500, difficulty: 3 },
      { type: 'multiple', count: 2, scoreCents: 1000, difficulty: 4 },
      { type: 'boolean', count: 1, scoreCents: 500, difficulty: 2 },
      { type: 'blank', count: 2, scoreCents: 1000, difficulty: 3 },
      { type: 'short', count: 2, scoreCents: 2000, difficulty: 4 },
    ],
  },
];

export function blueprintTotals(rows: Blueprint[]) {
  return rows.reduce(
    (sum, row) => ({ count: sum.count + row.count, cents: sum.cents + row.count * row.scoreCents }),
    { count: 0, cents: 0 },
  );
}
