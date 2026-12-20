import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { App } from 'antd';
import { AlarmClockCheck, Pause, Timer as TimerIcon } from 'lucide-react';
import { api, getCsrf } from '../../api';
import { useAuth } from '../../auth';
import {
  clockText,
  elapsed,
  finishTimer,
  remaining,
  restoreTimer,
  sessionPayload,
  settleTimer,
  startTimer,
  togglePause,
  type FocusPlan,
  type Timer,
} from './timer';
import './focus.css';

type Clock = {
  timer: Timer | null;
  now: number;
  scope: string;
  busy: boolean;
  error: string;
  start(plan: FocusPlan): void;
  pauseOrResume(): void;
  finish(): void;
  abandon(): void;
  reflect(text: string): void;
  save(): void;
  discardUnconfirmed(): void;
};
const Context = createContext<Clock | null>(null);
export const useFocusTimer = () => useContext(Context);

export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'STUDENT' || !user.permissions.includes('learning.use')) return <>{children}</>;
  const scope = JSON.stringify([user.organizationId, user.id, user.accountMode ?? 'ORGANIZATION', user.role]);
  const csrf = getCsrf();
  return (
    <ClockProvider key={scope + csrf} scope={scope} csrf={csrf}>
      {children}
    </ClockProvider>
  );
}

function ClockProvider({ children, scope, csrf }: { children: ReactNode; scope: string; csrf: string }) {
  const storageKey = 'zhixue.focus.v1.' + scope;
  const [timer, setTimer] = useState<Timer | null>(() => {
    try {
      return restoreTimer(sessionStorage.getItem(storageKey), Date.now());
    } catch {
      return null;
    }
  });
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const alive = useRef(false);
  const { message } = App.useApp();
  const client = useQueryClient();
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pending.current?.abort();
    };
  }, []);
  useLayoutEffect(() => {
    try {
      if (timer) sessionStorage.setItem(storageKey, JSON.stringify(timer));
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* The timer remains usable in memory when browser storage is disabled. */
    }
  }, [storageKey, timer]);
  const running = timer?.phase === 'running';
  useEffect(() => {
    if (!running) return;
    function tick() {
      const at = Date.now();
      setNow(at);
      setTimer((current) => current && settleTimer(current, at));
    }
    tick();
    const interval = window.setInterval(tick, 500);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [running]);
  const store = useCallback(
    async (review: Extract<Timer, { phase: 'review' }>) => {
      if (pending.current || getCsrf() !== csrf || !alive.current) return;
      const controller = new AbortController();
      pending.current = controller;
      setTimer({ ...review, locked: true });
      setBusy(true);
      setError('');
      try {
        await api('/focus/sessions', {
          method: 'POST',
          body: JSON.stringify(sessionPayload(review)),
          signal: controller.signal,
        });
        if (!alive.current || getCsrf() !== csrf || controller.signal.aborted) return;
        setTimer(null);
        void client.invalidateQueries({ queryKey: ['focus', scope] });
        message.success(review.status === 'ABANDONED' ? '已重置计时并记录放弃状态' : '专注记录已保存');
      } catch (e) {
        if (alive.current && !controller.signal.aborted && getCsrf() === csrf)
          setError(e instanceof Error ? e.message : '记录暂未保存，请重试');
      } finally {
        pending.current = null;
        if (alive.current) setBusy(false);
      }
    },
    [client, csrf, message, scope],
  );
  const value: Clock = {
    timer,
    now,
    scope,
    busy,
    error,
    start(plan) {
      const at = Date.now();
      setNow(at);
      setError('');
      setTimer((current) => current ?? startTimer(plan, at));
    },
    pauseOrResume() {
      const at = Date.now();
      setNow(at);
      setTimer((current) => current && togglePause(current, at));
    },
    finish() {
      const at = Date.now();
      setNow(at);
      setTimer((current) => current && finishTimer(current, at, 'COMPLETED'));
    },
    abandon() {
      if (!timer || timer.phase === 'review') return;
      const result = finishTimer(timer, Date.now(), 'ABANDONED');
      setTimer(result);
      if (result?.phase === 'review' && result.status === 'ABANDONED') void store(result);
    },
    reflect(text) {
      setTimer((current) =>
        current?.phase === 'review' && !current.locked ? { ...current, reflection: text } : current,
      );
    },
    discardUnconfirmed() {
      if (!pending.current && timer?.phase === 'review' && timer.locked) {
        setTimer(null);
        setError('');
        void client.invalidateQueries({ queryKey: ['focus', scope] });
      }
    },
    save() {
      if (timer?.phase === 'review') void store(timer);
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function FocusPill() {
  const clock = useFocusTimer();
  if (!clock?.timer) return null;
  const { timer, now } = clock;
  const state = timer.phase === 'running' ? '计时中' : timer.phase === 'paused' ? '已暂停' : '待记录';
  const Icon = timer.phase === 'paused' ? Pause : timer.phase === 'review' ? AlarmClockCheck : TimerIcon;
  const text = timer.phase === 'review' ? state : clockText(remaining(timer, now));
  return (
    <Link
      className="focus-pill"
      to="/focus"
      title={'返回专注空间 · ' + state}
      aria-label={
        '返回专注空间，' +
        state +
        '，' +
        (timer.phase === 'review' ? Math.floor(elapsed(timer, now) / 1000) + ' 秒' : text)
      }
    >
      <Icon size={15} aria-hidden />
      <span>{text}</span>
    </Link>
  );
}
