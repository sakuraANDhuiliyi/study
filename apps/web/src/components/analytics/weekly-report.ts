import type { User } from '../../api';

export function canReadWeeklyReport(user: Pick<User, 'role' | 'permissions' | 'accountMode'>) {
  return (
    user.role === 'STUDENT' &&
    user.permissions.includes('learning.use') &&
    (user.accountMode === 'PERSONAL' || user.permissions.includes('course.read'))
  );
}

const metricDefinitions = {
  focusMinutes: ['专注时长', '分钟'],
  focusSessions: ['完成专注', '次'],
  standaloneNotes: ['独立笔记', '篇'],
  algorithmSubmissions: ['算法提交', '次'],
  newlySolved: ['首次解题', '题'],
  practiceQuestions: ['练习作答', '题'],
  practiceAccuracy: ['练习正确率', '%'],
  completedLessons: ['完成课时', '节'],
  lessonNotes: ['课时笔记', '篇'],
  completedAssignments: ['完成作业', '份'],
  completedExams: ['完成考试', '场'],
  averageScore: ['平均成绩', '分'],
} as const;

export type WeeklyMetricName = keyof typeof metricDefinitions;
type WeeklyMetric = { value: number | null; previous: number | null; delta: number | null };
type Period = { startDate: string; endDate: string };
export type WeeklyReportData = {
  weekOffset: 0 | -1;
  accountMode: 'PERSONAL' | 'ORGANIZATION';
  period: Period;
  previousPeriod: Period;
  metrics: Record<WeeklyMetricName, WeeklyMetric>;
  days: { date: string; focusMinutes: number; activities: number }[];
  suggestions: { text: string; targetPath: string }[];
};

const groups: { title: string; keys: WeeklyMetricName[] }[] = [
  { title: '学习投入', keys: ['focusMinutes', 'focusSessions', 'standaloneNotes'] },
  { title: '算法练习', keys: ['algorithmSubmissions', 'newlySolved'] },
  {
    title: '课程学习',
    keys: [
      'completedLessons',
      'lessonNotes',
      'practiceQuestions',
      'practiceAccuracy',
      'completedAssignments',
      'completedExams',
      'averageScore',
    ],
  },
];

export function weeklyMetricGroups(report: WeeklyReportData) {
  return groups.flatMap(({ title, keys }) => {
    if (title === '课程学习' && report.accountMode === 'PERSONAL') return [];
    const items = keys.flatMap((key) => {
      const metric = report.metrics[key];
      if ((key === 'algorithmSubmissions' || key === 'newlySolved') && metric.value === null) return [];
      if (
        (key === 'practiceQuestions' || key === 'practiceAccuracy') &&
        report.metrics.practiceQuestions.value === null
      )
        return [];
      const [label, unit] = metricDefinitions[key];
      const changeUnit = key === 'practiceAccuracy' ? '个百分点' : unit;
      const change =
        metric.delta === null
          ? '无可比数据'
          : metric.delta === 0
            ? '持平'
            : `${metric.delta > 0 ? '+' : '−'}${Math.abs(metric.delta)} ${changeUnit}`;
      return [
        {
          key,
          label,
          unit,
          value: metric.value,
          display: metric.value === null ? '暂无样本' : `${metric.value}${unit === '%' ? '' : ' '}${unit}`,
          previous:
            metric.previous === null ? '暂无样本' : `${metric.previous}${unit === '%' ? '' : ' '}${unit}`,
          change,
        },
      ];
    });
    return items.length ? [{ title, items }] : [];
  });
}
export const periodText = ({ startDate, endDate }: Period) => startDate + ' 至 ' + endDate;
export const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const weeklyNoteTitle = (report: WeeklyReportData) => '学习周报 · ' + periodText(report.period);

export function weeklyRules(report: WeeklyReportData) {
  return [
    '以北京时间周一至周日为一周。笔记统计当周新增或有可核实更新的现存笔记，同一篇在同一周只计一次。',
    ...(report.accountMode === 'ORGANIZATION'
      ? [
          '平均成绩按提交周归集，每项任务取本周最新的已发布有效成绩，统一换算为百分制。课时按完成事件统计，缺少历史事件的旧课时取现存完成记录的最后更新时间。',
        ]
      : []),
    '下一步建议反映当前仍待处理的事项。',
  ];
}

export function weeklyMarkdown(report: WeeklyReportData) {
  const lines = [
    '# ' + weeklyNoteTitle(report),
    '',
    '对比前一周 ' + periodText(report.previousPeriod) + '（北京时间）',
  ];
  for (const group of weeklyMetricGroups(report)) {
    lines.push(
      '',
      '## ' + group.title,
      '',
      ...group.items.map(
        (item) => `- ${item.label}：${item.display}（前一周 ${item.previous}，${item.change}）`,
      ),
    );
  }
  lines.push(
    '',
    '## 七日学习节奏',
    '',
    ...report.days.map(
      (day, index) =>
        `- ${day.date}（${weekdays[index]}）：专注 ${day.focusMinutes} 分钟，学习活动 ${day.activities} 次`,
    ),
    '',
    '## 下一步建议',
    '',
  );
  if (report.suggestions.length) {
    for (const suggestion of report.suggestions) lines.push('- ' + suggestion.text.replace(/\s+/g, ' '));
  } else lines.push('当前没有待跟进事项。');
  lines.push('', '## 统计口径', '', ...weeklyRules(report).map((rule) => '- ' + rule));
  return lines.join('\n') + '\n';
}
