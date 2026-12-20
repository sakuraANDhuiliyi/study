export type PerformanceRow = {
  id: string;
  name: string;
  studentCount: number;
  scoreCount: number;
  averageScore: number | null;
  passRate: number | null;
  excellentRate: number | null;
  practiceAccuracy: number | null;
  completed: number;
  total: number;
  percent: number;
};
const value = (n: number | null, unit: string) => (n === null ? '数据不足' : n + unit);
export function comparisonFields(row: PerformanceRow): [string, string][] {
  return [
    ['覆盖人数', row.studentCount + ' 人'],
    ['有效成绩', row.scoreCount + ' 份'],
    ['平均分', value(row.averageScore, ' 分')],
    ['及格率', value(row.passRate, '%')],
    ['优秀率', value(row.excellentRate, '%')],
    ['练习正确率', value(row.practiceAccuracy, '%')],
  ];
}
