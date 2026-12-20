export const gradingTypes = {
  all: { label: '全部类型', title: '合计待办', key: 'totalPending' },
  assignment: { label: '作业', title: '待批作业', key: 'pendingAssignments' },
  exam: { label: '考试', title: '待阅考试', key: 'pendingExams' },
  appeal: { label: '成绩复核', title: '待审复核', key: 'pendingAppeals' },
} as const;
export type GradingType = keyof typeof gradingTypes;
export type GradingItem = {
  type: Exclude<GradingType, 'all'>;
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  studentName: string;
  submittedAt: string;
  late: boolean;
  status: string;
  targetPath: string;
};
export type GradingQueue = Record<(typeof gradingTypes)[GradingType]['key'], number> & {
  items: GradingItem[];
  total: number;
  page: number;
  pageSize: number;
};

export function gradingFilter(search: URLSearchParams) {
  const type = search.get('type') || 'all';
  const page = Number(search.get('page') || 1);
  return {
    type: Object.hasOwn(gradingTypes, type) ? (type as GradingType) : ('all' as const),
    page: Number.isSafeInteger(page) && page >= 1 && page <= 1000000 ? page : 1,
    courseId: search.get('courseId') || undefined,
  };
}
export function gradingStatus(item: Pick<GradingItem, 'type' | 'status' | 'late'>) {
  if (item.type === 'appeal') return '待处理';
  if (item.type === 'exam') return item.status === 'timed_out' ? '自动交卷 · 待阅' : '已交卷 · 待阅';
  return item.late ? '迟交 · 待批' : '已提交 · 待批';
}
