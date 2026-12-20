import { useLayoutEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useData } from '../../api';
import type { NavigationItem } from './catalog';

// Subscribe to the detail page's existing, session-scoped query without fetching
// another copy. A rejected request must never put an old private title in the header.
function LoadedTitle({ endpoint, fallback }: { endpoint: string; fallback: string }) {
  const query = useData<{ title?: string; exam?: { title: string } }>(endpoint, false);
  return <>{(!query.isError && (query.data?.title || query.data?.exam?.title)) || fallback}</>;
}
function detailTitle(path: string) {
  const [section, second, third] = path.split('/').filter(Boolean);
  const named = (endpoint: string, fallback: string) => (
    <LoadedTitle endpoint={endpoint} fallback={fallback} />
  );
  if (section === 'academics') {
    if (second === 'records') return '学习记录与笔记';
    if (second === 'modules' && third) return named('/academics/modules/' + third, '学习模块');
  }
  if (section === 'algorithms') {
    if (second === 'forum' && third) return named('/algorithm-forum/posts/' + third, '论坛帖子');
    if (second) return named('/algorithms/problems/' + second, '算法题目');
  }
  if (section === 'programming') {
    if (second === 'creative' && third) return named('/programming/creative/' + third, '创意详情');
    if (second === 'android') return 'Android 工作室';
    if (second === 'sites') return '站点工作室';
    if (second) return named('/programming/projects/' + second, '编程项目');
  }
  if (second) {
    switch (section) {
      case 'courses':
        return named('/courses/' + second, '课程详情');
      case 'assignments':
        return named('/assignments/' + second, '作业详情');
      case 'exams':
        return named('/exams/' + second, '考试详情');
      case 'live':
        return named('/live/classes/' + second, '直播课堂');
      case 'practice':
        return '练习详情';
      case 'attempts':
      case 'exam-attempts':
        return named('/attempts/' + second, '考试作答');
      case 'grading':
        return '阅卷详情';
    }
  }
  return '详情';
}

export function RouteBreadcrumb({
  active,
  pathname,
  canVisitHome,
}: {
  active?: NavigationItem;
  pathname: string;
  canVisitHome: boolean;
}) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const isDetail = Boolean(active && active.path !== path);
  const current = isDetail
    ? detailTitle(path)
    : active?.title || (path === '/profile' ? '个人中心' : '当前页面');
  return (
    <nav aria-label="面包屑" className="route-crumbs">
      {canVisitHome ? (
        <Link className="crumb-home" aria-label="返回学习工作台" to="/">
          我的空间
        </Link>
      ) : (
        <span className="crumb-home">我的空间</span>
      )}
      <span className="crumb-home" aria-hidden="true">
        /
      </span>
      {isDetail && active && (
        <>
          <Link aria-label={'返回' + active.title} to={active.path}>
            {active.title}
          </Link>
          <span aria-hidden="true">/</span>
        </>
      )}
      <strong aria-current="page">{current}</strong>
    </nav>
  );
}

// A target can exist before an asynchronous page is tall enough to reach it.
// Stop as soon as it aligns, the visitor interacts, or the route is replaced.
function followInitialAnchor(id: string) {
  const main = document.getElementById('main-content');
  if (!main) return;
  const interactions = new AbortController();
  let frame = 0;
  const onLayout = () => {
    if (!frame) frame = requestAnimationFrame(align);
  };
  const size = new ResizeObserver(onLayout);
  const content = new MutationObserver(onLayout);
  // A missing anchor or one near the end of a short page may never align.
  const deadline = window.setTimeout(stop, 10000);
  function stop() {
    interactions.abort();
    size.disconnect();
    content.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(deadline);
  }
  function align() {
    frame = 0;
    const target = document.getElementById(id);
    if (!target || target.getClientRects().length === 0) return;
    // A late-mounted fragment does not always match the browser's :target.
    target.classList.add('shell-scroll-anchor');
    const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    target.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
    target.classList.remove('shell-scroll-anchor');
    if (target.getBoundingClientRect().top <= margin + 1) stop();
  }
  for (const event of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
    window.addEventListener(event, stop, { capture: true, passive: true, signal: interactions.signal });
  }
  content.observe(main, { childList: true, subtree: true });
  size.observe(main);
  size.observe(document.body);
  align();
  return stop;
}

export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useLayoutEffect(() => {
    if (hash) {
      try {
        return followInitialAnchor(decodeURIComponent(hash.slice(1)));
      } catch {
        return;
      }
    }
    for (const element of document.querySelectorAll<HTMLElement>('.main-shell, #main-content')) {
      element.scrollTop = 0;
      element.scrollLeft = 0;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, hash]);
  return null;
}
