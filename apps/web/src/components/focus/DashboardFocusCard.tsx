import { ArrowRight, Play, Timer } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useFocusTimer } from './FocusTimer';
import { useFocusSummary } from './summary';
import { clockText, minuteLabel, remaining } from './timer';
import './dashboard-focus.css';

export function DashboardFocusCard() {
  const clock = useFocusTimer();
  return clock ? <FocusCard clock={clock} /> : null;
}

function FocusCard({ clock }: { clock: NonNullable<ReturnType<typeof useFocusTimer>> }) {
  const { timer, now } = clock;
  const summary = useFocusSummary(clock.scope);
  const navigate = useNavigate();
  const data = summary.data;
  return (
    <section className="dashboard-focus-card" aria-label="今日专注">
      <header>
        <h2>
          <Timer size={18} aria-hidden="true" />
          今日专注
        </h2>
        {timer && (
          <span className="dashboard-focus-clock">
            {timer.phase === 'review' ? (
              '待记录'
            ) : (
              <>
                {timer.phase === 'running' ? '计时中' : '已暂停'} · {clockText(remaining(timer, now))}
              </>
            )}
          </span>
        )}
      </header>
      {summary.isError ? (
        <div className="dashboard-focus-fallback">
          <span role="status">专注统计暂时无法加载</span>
          <button type="button" onClick={() => void summary.refetch()}>
            重试
          </button>
        </div>
      ) : (
        <dl className="dashboard-focus-metrics" aria-busy={summary.isPending}>
          <div>
            <dt>今日时长</dt>
            <dd>
              {typeof data?.todaySeconds === 'number'
                ? minuteLabel(data.todaySeconds, data.todayMinutes)
                : '—'}
              <small>分钟</small>
            </dd>
          </div>
          <div>
            <dt>连续专注</dt>
            <dd>
              {data?.streakDays ?? '—'}
              <small>天</small>
            </dd>
          </div>
          <div>
            <dt>累计完成</dt>
            <dd>
              {data?.completedCount ?? '—'}
              <small>次</small>
            </dd>
          </div>
        </dl>
      )}
      {timer ? (
        <Link className="dashboard-focus-action" to="/focus">
          返回专注
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      ) : (
        <button
          className="dashboard-focus-action"
          type="button"
          onClick={() => {
            clock.start({ title: '番茄专注', category: '自由专注', plannedMinutes: 25, mode: 'FOCUS' });
            navigate('/focus');
          }}
        >
          <Play size={14} aria-hidden="true" />
          开始 25 分钟番茄
        </button>
      )}
    </section>
  );
}
