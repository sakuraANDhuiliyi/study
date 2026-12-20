import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import { Avatar, Badge, Button, Dropdown, Select, Spin, Tooltip, App, Result } from 'antd';
import {
  BookOpen,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronsRight,
  Keyboard,
} from 'lucide-react';
import { ThemeControl, useThemeMenu } from './components/navigation/ThemeControl';
import { FocusPill, FocusTimerProvider } from './components/focus/FocusTimer';
import { CommandMenu, type CommandMenuHandle } from './components/navigation/CommandMenu';
import { navigationFor, currentNavigation, canVisitGrading } from './components/navigation/catalog';
import { SidebarGroups } from './components/navigation/SidebarGroups';
import { RouteBreadcrumb, ScrollToTop } from './components/navigation/RouteHeader';
import { RouteButton } from './components/RouteButton';
import './components/navigation/navigation.css';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from './auth';
import { send, label, getCsrf, useData } from './api';
const Login = lazy(() => import('./pages/Login').then((module) => ({ default: module.Login })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.Dashboard })));
const Focus = lazy(() => import('./pages/Focus').then((module) => ({ default: module.Focus })));
const GradingCenter = lazy(() =>
  import('./pages/assessments/GradingCenter').then((module) => ({ default: module.GradingCenter })),
);
const Planner = lazy(() => import('./pages/Planner').then((module) => ({ default: module.Planner })));
const Notes = lazy(() => import('./pages/Notes').then((module) => ({ default: module.Notes })));
const AiStudy = lazy(() => import('./pages/AiStudy').then((module) => ({ default: module.AiStudy })));
const Academics = lazy(() => import('./pages/Academics').then((module) => ({ default: module.Academics })));
const AcademicWorkbench = lazy(() =>
  import('./pages/AcademicWorkbench').then((module) => ({ default: module.AcademicWorkbench })),
);
const AcademicRecords = lazy(() =>
  import('./pages/AcademicRecords').then((module) => ({ default: module.AcademicRecords })),
);
const AcademicAdmin = lazy(() =>
  import('./pages/AcademicAdmin').then((module) => ({ default: module.AcademicAdmin })),
);
const OrganizationAccess = lazy(() =>
  import('./pages/OrganizationAccess').then((module) => ({ default: module.OrganizationAccess })),
);
const Algorithms = lazy(() =>
  import('./pages/Algorithms').then((module) => ({ default: module.Algorithms })),
);
const AndroidProgramming = lazy(() =>
  import('./pages/ProgrammingPlatforms').then((m) => ({ default: m.AndroidProgramming })),
);
const ProgrammingSite = lazy(() =>
  import('./pages/ProgrammingPlatforms').then((m) => ({ default: m.ProgrammingSite })),
);
const Programming = lazy(() =>
  import('./pages/Programming').then((module) => ({ default: module.Programming })),
);
const Creative = lazy(() => import('./pages/Creative').then((module) => ({ default: module.Creative })));
const AlgorithmForum = lazy(() => import('./pages/AlgorithmForum'));
const AlgorithmDetail = lazy(() =>
  import('./pages/Algorithms').then((module) => ({ default: module.AlgorithmDetail })),
);
const AiAuthoring = lazy(() =>
  import('./pages/AiAuthoring').then((module) => ({ default: module.AiAuthoring })),
);
const Courses = lazy(() => import('./pages/Courses').then((module) => ({ default: module.Courses })));
const LiveClasses = lazy(() => import('./pages/Live').then((module) => ({ default: module.LiveClasses })));
const LiveClassroom = lazy(() =>
  import('./pages/Live').then((module) => ({ default: module.LiveClassroom })),
);
const CourseDetail = lazy(() =>
  import('./pages/Courses').then((module) => ({ default: module.CourseDetail })),
);
const Analytics = lazy(() => import('./pages/Analytics').then((module) => ({ default: module.Analytics })));
const Profile = lazy(() => import('./pages/Analytics').then((module) => ({ default: module.Profile })));
const Assignments = lazy(() =>
  import('./pages/assessments/Assignments').then((module) => ({ default: module.Assignments })),
);
const AssignmentDetail = lazy(() =>
  import('./pages/assessments/AssignmentDetail').then((module) => ({ default: module.AssignmentDetail })),
);
const Questions = lazy(() =>
  import('./pages/assessments/Questions').then((module) => ({ default: module.Questions })),
);
const Practice = lazy(() =>
  import('./pages/assessments/Practice').then((module) => ({ default: module.Practice })),
);
const PracticeSession = lazy(() =>
  import('./pages/assessments/PracticeSession').then((module) => ({ default: module.PracticeSession })),
);
const Exams = lazy(() => import('./pages/assessments/Exams').then((module) => ({ default: module.Exams })));
const ExamDetail = lazy(() =>
  import('./pages/assessments/ExamDetail').then((module) => ({ default: module.ExamDetail })),
);
const ExamAttempt = lazy(() =>
  import('./pages/assessments/ExamAttempt').then((module) => ({ default: module.ExamAttempt })),
);
const Grading = lazy(() =>
  import('./pages/assessments/Grading').then((module) => ({ default: module.Grading })),
);
const Appeals = lazy(() =>
  import('./pages/assessments/Appeals').then((module) => ({ default: module.Appeals })),
);
const Communication = lazy(() =>
  import('./pages/Communication').then((module) => ({ default: module.Communication })),
);
const Notifications = lazy(() =>
  import('./pages/Communication').then((module) => ({ default: module.Notifications })),
);
const Moderation = lazy(() =>
  import('./pages/Communication').then((module) => ({ default: module.Moderation })),
);
const AdminUsers = lazy(() => import('./pages/Admin').then((module) => ({ default: module.AdminUsers })));
const Organization = lazy(() => import('./pages/Admin').then((module) => ({ default: module.Organization })));
const Audit = lazy(() => import('./pages/Admin').then((module) => ({ default: module.Audit })));
const SystemSettings = lazy(() =>
  import('./pages/Admin').then((module) => ({ default: module.SystemSettings })),
);
const RolePermissions = lazy(() =>
  import('./pages/Admin').then((module) => ({ default: module.RolePermissions })),
);
import { PageTitle } from './components/shared';
function Shell() {
  const themeMenu = useThemeMenu();
  const commandMenu = useRef<CommandMenuHandle>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const { user, loading, refresh } = useAuth();
  const [mobile, setMobile] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { message } = App.useApp();
  useEffect(() => {
    if (!mobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobile(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobile]);
  useEffect(() => {
    if (!user) return;
    const socket = io('/notifications', {
      auth: { csrfToken: getCsrf() },
      transports: ['websocket'],
      withCredentials: true,
      reconnection: true,
    });
    const invalidate = () => {
      void queryClient.invalidateQueries({
        predicate: (query) =>
          String(query.queryKey[0]).includes('/communication/') ||
          String(query.queryKey[0]).includes('/notifications'),
      });
    };
    socket.on('invalidate', invalidate);
    socket.on('connect', invalidate);
    return () => {
      socket.disconnect();
    };
  }, [user?.id, user?.organizationId, user?.role, queryClient]);
  const platform = useData('/platform', true);
  const notifications = useData('/notifications?pageSize=1', !!user, 30000);
  if (loading)
    return (
      <div className="initial-loader">
        <Spin size="large" />
        <p>正在连接知学学习平台</p>
      </div>
    );
  if (!user) return <Navigate to="/login" replace />;
  const nav = navigationFor(user);
  const canVisitHome = nav.some((group) => group.items.some((item) => item.path === '/'));
  const active = currentNavigation(nav, location.pathname);
  const navigationScope = JSON.stringify([user.id, user.organizationId, user.role, user.accountMode]);
  async function switchRole(role: string) {
    try {
      await send('/auth/role', { role });
      queryClient.clear();
      await refresh();
      navigate('/');
      message.success(`已切换为${label(role)}`);
    } catch (e) {
      message.error((e as Error).message);
    }
  }
  async function logout() {
    try {
      await send('/auth/logout');
      queryClient.clear();
      await refresh();
      navigate('/login');
    } catch (e) {
      message.error((e as Error).message);
    }
  }
  const brand = (
    <>
      <div className="brand-icon">
        {platform.data?.logoUrl ? (
          <img src={platform.data.logoUrl} alt="" style={{ width: 28, height: 28, objectFit: 'contain' }} />
        ) : (
          <BookOpen size={24} />
        )}
      </div>
      <div>
        <strong>{platform.data?.name || '知学'}</strong>
        <span>LEARNING SPACE</span>
      </div>
    </>
  );
  return (
    <div className="app-shell">
      {mobile && <div className="mobile-mask" onClick={() => setMobile(false)} />}
      <a className="skip-link" href="#main-content">
        跳转到主要内容
      </a>
      <aside id="main-navigation" className={`sidebar ${mobile ? 'sidebar-open' : ''}`}>
        <button className="navigation-close" aria-label="关闭导航" onClick={() => setMobile(false)}>
          <X size={20} />
        </button>
        {canVisitHome ? (
          <Link to="/" className="brand">
            {brand}
          </Link>
        ) : (
          <div className="brand">{brand}</div>
        )}
        <div className="workspace-label">
          <span className="workspace-dot" />
          {user.accountMode === 'PERSONAL' ? '个人学习空间' : `${label(user.role)}工作空间`}
          <ChevronsRight size={14} />
        </div>
        <SidebarGroups
          key={navigationScope}
          groups={nav}
          activePath={active?.path}
          pathname={location.pathname}
          storageKey={`zhixue.navigation.groups.${navigationScope}`}
          unread={notifications.data?.unreadCount || 0}
          onSelect={() => setMobile(false)}
        />
        <div className="sidebar-bottom">
          <button className="sidebar-account" onClick={() => navigate('/profile')}>
            <Avatar style={{ background: '#eef2ff', color: '#4f46e5' }}>{user.name.slice(0, 1)}</Avatar>
            <div>
              <strong>{user.name}</strong>
              <span>{label(user.role)}</span>
            </div>
            <Settings size={16} />
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <Button
              className="menu-toggle"
              type="text"
              onClick={() => setMobile(!mobile)}
              icon={<Menu size={20} />}
              aria-label={mobile ? '关闭导航' : '打开导航'}
              aria-expanded={mobile}
              aria-controls="main-navigation"
            />
            <RouteBreadcrumb active={active} pathname={location.pathname} canVisitHome={canVisitHome} />
          </div>
          <div className="topbar-right">
            <FocusPill />
            <CommandMenu ref={commandMenu} key={navigationScope} onSelect={() => setMobile(false)} />
            <ThemeControl />
            <span className="today-label">
              {new Intl.DateTimeFormat('zh-CN', {
                timeZone: 'Asia/Shanghai',
                month: 'long',
                day: 'numeric',
                weekday: 'long',
              }).format(new Date())}
            </span>
            {user.roles.length > 1 && (
              <Select
                value={user.role}
                onChange={switchRole}
                options={user.roles.map((r) => ({ value: r, label: label(r) }))}
                variant="borderless"
                style={{ minWidth: 105 }}
                aria-label="切换角色"
              />
            )}
            <Tooltip title="消息通知">
              <Badge count={notifications.data?.unreadCount} size="small" overflowCount={99}>
                <Button
                  type="text"
                  icon={<Bell size={20} />}
                  onClick={() => navigate('/notifications')}
                  aria-label="消息通知"
                />
              </Badge>
            </Tooltip>
            <div className="topbar-divider" />
            <Dropdown
              open={accountMenuOpen}
              onOpenChange={setAccountMenuOpen}
              menu={{
                id: 'topbar-account-menu',
                items: [
                  { key: 'profile', label: '个人资料与安全', onClick: () => navigate('/profile') },
                  {
                    key: 'theme',
                    label: `外观主题 · ${themeMenu.title}`,
                    icon: <themeMenu.Icon size={15} />,
                    children: themeMenu.items,
                  },
                  {
                    key: 'shortcuts',
                    label: '快捷键指南',
                    icon: <Keyboard size={15} />,
                    onClick: () => {
                      setAccountMenuOpen(false);
                      commandMenu.current?.showGuide(accountButton.current);
                    },
                  },
                  { key: 'logout', label: '退出登录', icon: <LogOut size={15} />, onClick: logout },
                ],
              }}
            >
              <button
                type="button"
                ref={accountButton}
                className="topbar-account"
                aria-label={`${user.name}的账号菜单`}
                aria-haspopup="menu"
                aria-controls={accountMenuOpen ? 'topbar-account-menu' : undefined}
                aria-expanded={accountMenuOpen}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (!event.repeat) setAccountMenuOpen((shown) => !shown);
                }}
              >
                <Avatar size={32} style={{ background: '#eef2ff', color: '#4f46e5' }}>
                  {user.name.slice(0, 1)}
                </Avatar>
                <span>{user.name}</span>
                <ChevronDown size={13} />
              </button>
            </Dropdown>
          </div>
        </header>
        <main className="main-content" id="main-content" tabIndex={-1}>
          <ScrollToTop />
          {user.accountMode === 'PERSONAL' &&
          !/^\/(?:$|academics(?:\/|$)|planner$|focus$|notes$|analytics$|algorithms(?:\/|$)|programming(?:\/|$)|ai-study$|profile$|organization$|notifications$)/.test(
            location.pathname,
          ) ? (
            <Result
              status="403"
              title="此功能属于组织教学空间"
              subTitle="你的个人学习模块仍可正常使用。加入组织并获得授权后，可使用对应的课程与教学功能。"
              extra={
                <RouteButton to={canVisitHome ? '/academics' : '/profile'} type="primary">
                  {canVisitHome ? '前往专业学习中心' : '前往个人中心'}
                </RouteButton>
              }
            />
          ) : (
            <Outlet />
          )}
        </main>
        <footer className="app-footer">
          <span>知学学习平台 · 让成长有迹可循</span>
          <span>Asia/Shanghai</span>
        </footer>
      </div>
    </div>
  );
}
export function Root() {
  const { user } = useAuth();
  const grader = canVisitGrading(user);
  return (
    <ScreenBoundary>
      <Suspense
        fallback={
          <div className="loading-state">
            <Spin size="large" />
          </div>
        }
      >
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            element={
              <FocusTimerProvider>
                <Shell />
              </FocusTimerProvider>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="planner" element={<Planner />} />
            <Route
              path="focus"
              element={
                <RequirePermission roles={['STUDENT']} anyOf={['learning.use']}>
                  <Focus />
                </RequirePermission>
              }
            />
            <Route path="grading" element={grader ? <GradingCenter /> : <PermissionDenied />} />
            <Route path="notes" element={<Notes />} />
            <Route path="organization" element={<OrganizationAccess />} />
            <Route
              path="academics"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <Academics />
                </RequirePermission>
              }
            />
            <Route
              path="academics/modules/:id"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <AcademicWorkbench />
                </RequirePermission>
              }
            />
            <Route
              path="academics/records"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <AcademicRecords />
                </RequirePermission>
              }
            />
            <Route
              path="admin/academics"
              element={
                <RequirePermission
                  anyOf={['org.manage']}
                  allOf={['users.manage']}
                  roles={['ADMIN', 'SUPER_ADMIN']}
                >
                  <AcademicAdmin />
                </RequirePermission>
              }
            />
            <Route
              path="algorithms"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <Algorithms />
                </RequirePermission>
              }
            />
            <Route
              path="algorithms/:id"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <AlgorithmDetail />
                </RequirePermission>
              }
            />
            <Route
              path="programming"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <Programming />
                </RequirePermission>
              }
            />
            <Route
              path="programming/creative"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <Creative />
                </RequirePermission>
              }
            />
            <Route
              path="programming/creative/:ideaId"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <Creative />
                </RequirePermission>
              }
            />
            <Route path="algorithms/forum" element={<AlgorithmForum />} />
            <Route path="algorithms/forum/:postId" element={<AlgorithmForum />} />
            <Route
              path="programming/android"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <AndroidProgramming />
                </RequirePermission>
              }
            />
            <Route
              path="programming/sites/:id"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <ProgrammingSite />
                </RequirePermission>
              }
            />
            <Route
              path="programming/:id"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <Programming />
                </RequirePermission>
              }
            />
            <Route
              path="ai-authoring"
              element={
                <RequirePermission anyOf={['question.manage']} roles={['TEACHER']}>
                  <AiAuthoring />
                </RequirePermission>
              }
            />
            <Route
              path="ai-study"
              element={
                <RequirePermission anyOf={['learning.use']} roles={['STUDENT']}>
                  <AiStudy />
                </RequirePermission>
              }
            />
            <Route path="courses" element={<Courses />} />
            <Route path="courses/:id" element={<CourseDetail />} />
            <Route path="live" element={<LiveClasses />} />
            <Route path="live/:id" element={<LiveClassroom />} />
            <Route
              path="assignments"
              element={
                <RequirePermission anyOf={['learning.use', 'assessment.manage']}>
                  <Assignments />
                </RequirePermission>
              }
            />
            <Route
              path="assignments/:id"
              element={
                grader ? (
                  <AssignmentDetail />
                ) : (
                  <RequirePermission anyOf={['learning.use', 'assessment.manage']}>
                    <AssignmentDetail />
                  </RequirePermission>
                )
              }
            />
            <Route
              path="questions"
              element={
                <RequirePermission anyOf={['question.manage']}>
                  <Questions />
                </RequirePermission>
              }
            />
            <Route
              path="practice"
              element={
                <RequirePermission anyOf={['learning.use']}>
                  <Practice />
                </RequirePermission>
              }
            />
            <Route
              path="practice/:id"
              element={
                <RequirePermission anyOf={['learning.use']}>
                  <PracticeSession />
                </RequirePermission>
              }
            />
            <Route
              path="exams"
              element={
                <RequirePermission anyOf={['learning.use', 'assessment.manage']}>
                  <Exams />
                </RequirePermission>
              }
            />
            <Route
              path="exams/:id"
              element={
                <RequirePermission anyOf={['learning.use', 'assessment.manage']}>
                  <ExamDetail />
                </RequirePermission>
              }
            />
            <Route
              path="attempts/:id"
              element={
                <RequirePermission anyOf={['learning.use']}>
                  <ExamAttempt />
                </RequirePermission>
              }
            />
            <Route
              path="exam-attempts/:id"
              element={
                <RequirePermission anyOf={['learning.use']}>
                  <ExamAttempt />
                </RequirePermission>
              }
            />
            <Route
              path="grading/:type/:id"
              element={
                <RequirePermission anyOf={['assessment.grade']}>
                  <Grading />
                </RequirePermission>
              }
            />
            <Route
              path="appeals"
              element={
                <RequirePermission anyOf={['assessment.grade', 'learning.use']}>
                  <Appeals />
                </RequirePermission>
              }
            />
            <Route path="analytics" element={<Analytics />} />
            <Route path="communication" element={<Communication />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="profile" element={<Profile />} />
            <Route path="admin/classes" element={<Navigate to="/admin/organization" replace />} />
            <Route path="admin/reports" element={<Navigate to="/admin/moderation" replace />} />
            <Route
              path="admin/users"
              element={
                <RequirePermission anyOf={['users.manage']}>
                  <AdminUsers />
                </RequirePermission>
              }
            />
            <Route
              path="admin/organization"
              element={
                <RequirePermission anyOf={['org.manage']}>
                  <Organization />
                </RequirePermission>
              }
            />
            <Route
              path="admin/roles"
              element={
                <RequirePermission anyOf={['users.manage']}>
                  <RolePermissions />
                </RequirePermission>
              }
            />
            <Route
              path="admin/moderation"
              element={
                <RequirePermission anyOf={['communication.moderate']}>
                  <Moderation />
                </RequirePermission>
              }
            />
            <Route
              path="admin/settings"
              element={
                <RequirePermission anyOf={['settings.org']}>
                  <SystemSettings />
                </RequirePermission>
              }
            />
            <Route
              path="admin/audit"
              element={
                <RequirePermission anyOf={['audit.read']}>
                  <Audit />
                </RequirePermission>
              }
            />
            <Route
              path="*"
              element={
                <>
                  <PageTitle title="页面不存在" description="这个地址可能已经变更，请从左侧导航继续。" />
                  <Link to="/">返回工作台</Link>
                </>
              }
            />
          </Route>
        </Routes>
      </Suspense>
    </ScreenBoundary>
  );
}

function RequirePermission({
  anyOf,
  allOf = [],
  roles,
  children,
}: {
  anyOf: string[];
  allOf?: string[];
  roles?: string[];
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  return (!roles || (!!user && roles.includes(user.role))) &&
    allOf.every((permission) => user?.permissions.includes(permission)) &&
    anyOf.some((p) => user?.permissions.includes(p)) ? (
    <>{children}</>
  ) : (
    <PermissionDenied />
  );
}

function PermissionDenied() {
  return (
    <Result
      status="403"
      title="403"
      subTitle="当前工作身份没有此功能权限，请切换已获授权的身份。"
      extra={<Link to="/">返回工作台</Link>}
    />
  );
}

class ScreenBoundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <Result
        status="error"
        title="页面暂时无法显示"
        subTitle="请重新载入页面。考试已同步的答案会从服务器恢复，未同步草稿保留在当前浏览器会话。"
        extra={<Button onClick={() => window.location.reload()}>重新载入</Button>}
      />
    ) : (
      this.props.children
    );
  }
}
