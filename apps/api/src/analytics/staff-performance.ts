const pair = (first: string, second: string) => JSON.stringify([first, second]);

type Named = { id: string; name: string };
type Member = { courseId: string; userId: string };
type Inputs = {
  courses: { id: string; title: string }[];
  classes: Named[];
  courseClasses: { courseId: string; classId: string }[];
  classMembers: { userId: string; classId: string }[];
  enrollments: Member[];
  scores: (Member & { score: number })[];
  practice: { session: Member; correct: boolean | null }[];
  lessons: { id: string; courseId: string }[];
  progress: (Member & { lessonId: string; completed: boolean })[];
};

function tally() {
  return {
    students: new Set<string>(),
    scoreCount: 0,
    scoreSum: 0,
    passed: 0,
    excellent: 0,
    correct: 0,
    answered: 0,
    completed: 0,
    total: 0,
  };
}
const round = (value: number) => Math.round(value * 10) / 10;
const rate = (count: number, total: number) => (total ? round((count * 100) / total) : null);
function row({ id, name }: Named, t: ReturnType<typeof tally>) {
  return {
    id,
    name,
    studentCount: t.students.size,
    scoreCount: t.scoreCount,
    averageScore: t.scoreCount ? round(t.scoreSum / t.scoreCount) : null,
    passRate: rate(t.passed, t.scoreCount),
    excellentRate: rate(t.excellent, t.scoreCount),
    practiceAccuracy: rate(t.correct, t.answered),
    practiceCount: t.answered,
    completed: t.completed,
    total: t.total,
    percent: t.total ? Math.round((t.completed * 100) / t.total) : 0,
  };
}
const bands = [
  { name: '待提升', range: '低于 60 分', lower: 0 },
  { name: '及格', range: '60 至不足 70 分', lower: 60 },
  { name: '中等', range: '70 至不足 80 分', lower: 70 },
  { name: '良好', range: '80 至不足 90 分', lower: 80 },
  { name: '优秀', range: '90 至 100 分', lower: 90 },
];

/** A class only receives observations from its linked courses and the student's active memberships. */
export function staffPerformance(input: Inputs) {
  const courseTotals = new Map(input.courses.map((c) => [c.id, tally()]));
  const classTotals = new Map(input.classes.map((c) => [c.id, tally()]));
  const classesByUser = new Map<string, string[]>();
  for (const { userId, classId } of input.classMembers) {
    const list = classesByUser.get(userId) ?? [];
    list.push(classId);
    classesByUser.set(userId, list);
  }
  const linked = new Set(input.courseClasses.map((c) => pair(c.courseId, c.classId)));
  const lessonIds = new Set(input.lessons.map((l) => pair(l.courseId, l.id)));
  const lessonCounts = new Map<string, number>();
  for (const lesson of input.lessons) {
    lessonCounts.set(lesson.courseId, (lessonCounts.get(lesson.courseId) ?? 0) + 1);
  }
  const groups = new Map<string, ReturnType<typeof tally>[]>();
  for (const { courseId, userId } of input.enrollments) {
    const course = courseTotals.get(courseId);
    if (!course) continue;
    const memberGroups = [course];
    for (const classId of classesByUser.get(userId) ?? []) {
      const cls = classTotals.get(classId);
      if (cls && linked.has(pair(courseId, classId))) memberGroups.push(cls);
    }
    for (const g of memberGroups) {
      g.students.add(userId);
      g.total += lessonCounts.get(courseId) ?? 0;
    }
    groups.set(pair(courseId, userId), memberGroups);
  }
  const counts = new Array<number>(bands.length).fill(0);
  let sampleCount = 0;
  for (const { courseId, userId, score } of input.scores) {
    const memberGroups = groups.get(pair(courseId, userId));
    if (!memberGroups || !Number.isFinite(score) || score < 0 || score > 100) continue;
    sampleCount++;
    const upper = bands.findIndex((band) => score < band.lower);
    const index = upper === -1 ? bands.length - 1 : upper - 1;
    counts[index]++;
    for (const group of memberGroups) {
      group.scoreCount++;
      group.scoreSum += score;
      if (score >= 60) group.passed++;
      if (score >= 90) group.excellent++;
    }
  }
  for (const {
    session: { courseId, userId },
    correct,
  } of input.practice) {
    if (correct === null) continue;
    for (const group of groups.get(pair(courseId, userId)) ?? []) {
      group.answered++;
      if (correct) group.correct++;
    }
  }
  for (const p of input.progress) {
    if (p.completed && lessonIds.has(pair(p.courseId, p.lessonId))) {
      for (const group of groups.get(pair(p.courseId, p.userId)) ?? []) group.completed++;
    }
  }
  return {
    scoreBands: bands.map(({ name, range }, i) => ({
      name,
      range,
      count: counts[i],
      share: rate(counts[i], sampleCount),
    })),
    courseComparison: input.courses.map((c) => row({ id: c.id, name: c.title }, courseTotals.get(c.id)!)),
    classComparison: input.classes.map((c) => row(c, classTotals.get(c.id)!)),
  };
}
