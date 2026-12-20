import {
  Bell,
  BookOpen,
  BrainCircuit,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  Code2,
  FileCheck2,
  GraduationCap,
  LayoutDashboard,
  LibraryBig,
  MessagesSquare,
  NotebookPen,
  PenLine,
  Radio,
  Settings,
  Timer,
  ShieldCheck,
  Sparkles,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { User } from '../../api';
import { canReadWeeklyReport } from '../analytics/weekly-report';
import { noteAccess } from '../notes/access';

export type NavigationItem = { path: string; title: string; icon: LucideIcon; keywords: string };
export type NavigationGroup = { group: string; items: NavigationItem[] };
type NavigationUser = Pick<User, 'role' | 'permissions' | 'accountMode' | 'features'>;

export function canVisitGrading(user?: NavigationUser) {
  if (!user || user.accountMode !== 'ORGANIZATION' || !user.permissions.includes('assessment.grade'))
    return false;
  if (user.role === 'TEACHER')
    return user.permissions.includes('course.read') && user.permissions.includes('course.manage');
  return (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') && user.permissions.includes('course.admin');
}

export function navigationFor(
  user: NavigationUser,
  surface: 'sidebar' | 'commands' = 'sidebar',
): NavigationGroup[] {
  const student = user.role === 'STUDENT';
  const admin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const institution = user.accountMode !== 'PERSONAL';
  const has = (permission: string) => user.permissions.includes(permission);
  const courses = has(admin ? 'course.admin' : 'course.read');
  const learning = has('learning.use');
  const assessment = courses && has(student ? 'learning.use' : 'assessment.manage');
  const practice = user.features?.practice !== false;
  const communication = user.features?.communication !== false;
  const lab = student && learning && practice;
  const commands = surface === 'commands';

  const groups: NavigationGroup[] = [];
  const add = (
    group: string,
    path: string,
    title: string,
    icon: LucideIcon,
    keywords: string,
    allowed = true,
  ) => {
    if (!allowed) return;
    let section = groups.find((entry) => entry.group === group);
    if (!section) {
      section = { group, items: [] };
      groups.push(section);
    }
    section.items.push({ path, title, icon, keywords });
  };
  const study = '学习空间',
    collaboration = '协作与交流',
    teaching = '教学管理',
    management = '机构管理';
  add(study, '/', '学习工作台', LayoutDashboard, '首页 主页 dashboard home', institution || lab);
  add(
    study,
    '/planner',
    '学习日历',
    CalendarDays,
    '日程 待办 计划 calendar todo',
    !has(student ? 'learning.use' : 'assessment.manage') || courses,
  );
  add(study, '/focus', '专注空间', Timer, '番茄钟 专注 计时 pomodoro timer', student && learning);
  const notes = noteAccess(user);
  add(
    study,
    '/notes',
    '我的笔记',
    NotebookPen,
    '课时 记录 独立笔记 分类 置顶 notebook',
    notes.lessons || notes.standalone,
  );
  add(study, '/academics', '专业学习中心', GraduationCap, '专业 学科 模块 实验 SQL', lab);
  add(
    student ? study : teaching,
    '/courses',
    student ? '我的课程' : '课程管理',
    BookOpen,
    '选课 教学 course',
    institution && courses,
  );
  add(
    study,
    '/live',
    '互动直播',
    Radio,
    '课堂 在线直播',
    institution && courses && user.features?.live !== false,
  );
  add(
    student ? study : teaching,
    '/assignments',
    student ? '我的作业' : '作业管理',
    ClipboardList,
    '提交 批改 homework',
    institution && assessment,
  );
  add(
    teaching,
    '/grading',
    '批阅中心',
    ClipboardCheck,
    '批改 作业 阅卷 成绩复核 队列 grading',
    canVisitGrading(user),
  );
  add(
    study,
    '/practice',
    '练习中心',
    PenLine,
    '刷题 错题 收藏',
    institution && courses && learning && practice,
  );
  add(study, '/algorithms', '算法练习', Code2, '刷题 题库 编程 判题 代码 judge', lab);
  add(study, '/programming', '编程工作室', Code2, '代码 项目 源码 开发 studio', lab);
  add(study, '/programming/creative', '创意广场', Sparkles, '作品 创作 分享 idea', lab);
  add(study, '/ai-study', 'AI 错题复盘', BrainCircuit, '解析 人工智能 复习', lab && courses);
  add(
    teaching,
    '/questions',
    '题库管理',
    LibraryBig,
    '试题 试卷',
    institution && !student && courses && has('question.manage'),
  );
  add(
    teaching,
    '/ai-authoring',
    'AI 出题',
    BrainCircuit,
    '人工智能 生成 试题',
    institution && user.role === 'TEACHER' && courses && has('question.manage'),
  );
  add(
    student ? study : teaching,
    '/exams',
    student ? '在线考试' : '考试管理',
    FileCheck2,
    '试卷 作答 测验',
    institution && assessment,
  );
  add(
    student ? study : teaching,
    '/analytics',
    institution ? (student ? '学习分析' : '教学分析') : '学习周报',
    ChartNoAxesCombined,
    canReadWeeklyReport(user) ? '数据 成绩 统计 趋势 导出 周报 weekly' : '数据 成绩 统计 趋势 导出',
    institution ? courses && (student || has('analysis.read')) : canReadWeeklyReport(user),
  );
  add(
    study,
    '/organization',
    institution ? '我的组织' : '加入学习组织',
    Building2,
    '机构 加入 申请',
    student && learning,
  );
  add(
    collaboration,
    '/algorithms/forum',
    '算法论坛',
    MessagesSquare,
    '讨论 社区 帖子',
    practice && communication,
  );
  add(
    collaboration,
    '/communication',
    '交流中心',
    MessagesSquare,
    '消息 讨论 会话',
    institution && communication && has('communication.read') && courses,
  );
  add(collaboration, '/notifications', '消息通知', Bell, '提醒 公告 收件箱', institution || commands);
  add(
    collaboration,
    '/appeals',
    '成绩复核',
    ClipboardCheck,
    '申诉 成绩',
    institution && courses && has(student ? 'learning.use' : 'assessment.grade'),
  );
  if (commands) {
    add(study, '/academics/records', '学习记录与笔记', NotebookPen, '实验 历史 导出', lab);
    add(study, '/programming/android', 'Android 工作室', Code2, '安卓 移动开发 应用', lab);
    add(study, '/profile', '个人中心', Settings, '个人资料 账号 安全 密码');
  }
  if (admin && institution) {
    add(management, '/admin/users', '用户管理', Users, '账号 成员 学生', has('users.manage'));
    add(management, '/admin/organization', '组织与教学', Building2, '机构 班级 授课', has('org.manage'));
    add(
      management,
      '/admin/academics',
      '专业与成员申请',
      GraduationCap,
      '学科 审批',
      has('org.manage') && has('users.manage'),
    );
    add(management, '/admin/roles', '角色与权限', ShieldCheck, '授权 身份', has('users.manage'));
    add(
      management,
      '/admin/moderation',
      '内容治理',
      MessagesSquare,
      '举报 审核',
      communication && has('communication.moderate'),
    );
    add(management, '/admin/settings', '系统设置', Settings, '配置 平台', has('settings.org'));
    add(management, '/admin/audit', '审计日志', ClipboardCheck, '操作 记录', has('audit.read'));
    if (commands)
      add(
        management,
        '/admin/audit?tab=jobs',
        '后台任务',
        ClipboardCheck,
        '运行 调度 作业 jobs',
        has('audit.read'),
      );
  }
  return groups;
}

// Search only within the caller's already-authorized items.
export function searchNavigation(groups: NavigationGroup[], query: string): NavigationItem[] {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase();
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  return groups.flatMap(({ group, items }) =>
    items.filter((item) => {
      const haystack = normalize([item.title, item.path, item.keywords, group].join(' '));
      return words.every((word) => haystack.includes(word));
    }),
  );
}

export function currentNavigation(groups: NavigationGroup[], pathname: string) {
  const grading =
    pathname.startsWith('/grading/') && groups.some((g) => g.items.some((i) => i.path === '/grading'));
  const path = !grading && /^\/(exam-attempts|attempts|grading)\//.test(pathname) ? '/exams' : pathname;
  return groups
    .flatMap(({ items }) => items)
    .filter((item) => path === item.path || (item.path !== '/' && path.startsWith(item.path + '/')))
    .sort((a, b) => b.path.length - a.path.length)[0];
}
