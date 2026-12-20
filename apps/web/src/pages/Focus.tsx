import { minuteLabel, durationLabel } from '../components/focus/timer';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Input, InputNumber, Pagination, Popconfirm, Result, Select, Tag } from 'antd';
import {
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Check,
  CircleCheck,
  Clock3,
  Coffee,
  Flame,
  History,
  Pause,
  Play,
  Timer as TimerIcon,
  Trash2,
} from 'lucide-react';
import { api, getCsrf, queryString } from '../api';
import { EmptyState, PageTitle, QueryState } from '../components/shared';
import { useFocusTimer } from '../components/focus/FocusTimer';
import {
  clockText,
  durationMs,
  elapsed,
  focusCategories,
  remaining,
  type FocusCategory,
  type FocusPlan,
  type FocusStatus,
} from '../components/focus/timer';

import { useFocusSummary, type FocusSummary } from '../components/focus/summary';

type Session = FocusPlan & {
  id: string;
  status: FocusStatus;
  actualSeconds: number;
  reflection: string | null;
  startedAt: string;
  endedAt: string;
};
const presets = [
  { label: '经典番茄', minutes: 25, mode: 'FOCUS' },
  { label: '深度专注', minutes: 45, mode: 'FOCUS' },
  { label: '短休息', minutes: 5, mode: 'SHORT_BREAK' },
  { label: '长休息', minutes: 15, mode: 'LONG_BREAK' },
  { label: '自定义', minutes: 0, mode: 'FOCUS' },
] as const;
const modeNames = { FOCUS: '专注', SHORT_BREAK: '短休息', LONG_BREAK: '长休息' };
const categoryOptions = focusCategories.map((value) => ({ label: value, value }));
const beijing = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function FocusClock() {
  const clock = useFocusTimer()!;
  const { timer, now, busy } = clock;
  const [preset, setPreset] = useState(0);
  const [custom, setCustom] = useState<number | null>(30);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<FocusCategory | null>(null);
  const [invalid, setInvalid] = useState('');
  const titleInput = useRef<HTMLInputElement>(null);
  const minutes = presets[preset].minutes || custom || 0;
  const display = timer ? remaining(timer, now) : minutes * 60;
  const review = timer?.phase === 'review';
  const state = !timer
    ? '准备开始'
    : timer.phase === 'running'
      ? '计时中'
      : timer.phase === 'paused'
        ? '已暂停'
        : '等待记录';
  const mode = timer?.mode ?? presets[preset].mode;
  const progress = timer ? elapsed(timer, now) / durationMs(timer) : 0;
  function start() {
    if (!title.trim()) {
      setInvalid('请填写专注主题');
      titleInput.current?.focus();
      return;
    }
    if (minutes < 1 || minutes > 180 || !Number.isInteger(minutes)) {
      setInvalid('请填写 1 至 180 之间的整数分钟');
      return;
    }
    setInvalid('');
    clock.start({ title, category, mode, plannedMinutes: minutes });
  }
  return (
    <section className="panel focus-clock" aria-label="专注计时器">
      <div className="focus-clock-title">
        <h2>专注计时</h2>
        <span className={'focus-state focus-state-' + (timer?.phase || 'ready')}>
          <i />
          {state}
        </span>
      </div>
      <div className="focus-dial">
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle className="focus-dial-track" cx="110" cy="110" r="98" />
          <circle
            className="focus-dial-progress"
            cx="110"
            cy="110"
            r="98"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={progress * 100}
            transform="rotate(-90 110 110)"
          />
        </svg>
        <div className="focus-dial-face">
          {mode === 'FOCUS' ? <TimerIcon size={18} aria-hidden /> : <Coffee size={18} aria-hidden />}
          <strong role="timer" aria-label={review ? '本次有效时长' : '剩余时间'} aria-live="off">
            {clockText(review ? Math.floor(timer.elapsedMs / 1000) : display)}
          </strong>
          <span>
            {review ? '本次有效时长' : modeNames[mode] + ' · ' + (timer?.plannedMinutes ?? minutes) + ' 分钟'}
          </span>
        </div>
      </div>
      {!timer ? (
        <form
          className="focus-setup"
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
        >
          <fieldset className="focus-presets">
            <legend>计时模式</legend>
            <div>
              {presets.map((option, i) => (
                <label key={option.label}>
                  <input
                    type="radio"
                    name="focus-preset"
                    checked={i === preset}
                    onChange={() => {
                      setPreset(i);
                      setInvalid('');
                    }}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {presets[preset].minutes === 0 && (
            <label className="focus-field">
              自定义时长（分钟）
              <InputNumber
                aria-label="自定义时长（分钟）"
                min={1}
                max={180}
                precision={0}
                value={custom}
                onChange={(v) => {
                  setCustom(v);
                  setInvalid('');
                }}
              />
            </label>
          )}
          <div className="focus-fields">
            <label className="focus-field">
              专注主题
              <input
                className="focus-title-input"
                aria-invalid={invalid === '请填写专注主题'}
                ref={titleInput}
                maxLength={120}
                value={title}
                placeholder="这段时间想完成什么？"
                onChange={(event) => {
                  setTitle(event.target.value);
                  setInvalid('');
                }}
              />
            </label>
            <label className="focus-field">
              学习分类
              <Select
                aria-label="学习分类"
                allowClear
                placeholder="选择分类（可选）"
                value={category ?? undefined}
                options={categoryOptions}
                onChange={(v) => setCategory(v ?? null)}
              />
            </label>
          </div>
          {invalid && (
            <div role="alert" className="focus-form-error">
              {invalid}
            </div>
          )}
          <Button type="primary" htmlType="submit" size="large" icon={<Play size={16} />}>
            开始计时
          </Button>
        </form>
      ) : (
        <div className="focus-active">
          <h3>{timer.title}</h3>
          <div className="focus-metadata">
            <span>{modeNames[timer.mode]}</span>
            {timer.category && <Tag>{timer.category}</Tag>}
            <span>计划 {timer.plannedMinutes} 分钟</span>
          </div>
          {timer.phase === 'review' ? (
            <>
              {timer.status === 'COMPLETED' && (
                <label className="focus-field">
                  专注复盘（可选）
                  <Input.TextArea
                    aria-label="专注复盘（可选）"
                    placeholder="记下这次的进展，或下一步想做的事"
                    maxLength={500}
                    showCount
                    rows={3}
                    value={timer.reflection}
                    disabled={timer.locked}
                    onChange={(e) => clock.reflect(e.target.value)}
                  />
                </label>
              )}
              {clock.error && (
                <Alert type="error" showIcon message="记录暂未确认" description={clock.error} />
              )}
              <Button
                type="primary"
                size="large"
                icon={<Check size={17} />}
                loading={busy}
                onClick={clock.save}
              >
                {timer.locked ? '重试保存记录' : '保存专注记录'}
              </Button>
              {timer.locked && !busy && (
                <Popconfirm
                  title="清除本地计时？"
                  description="已保存到历史的记录会保留。"
                  okText="清除本地计时"
                  cancelText="取消"
                  onConfirm={clock.discardUnconfirmed}
                >
                  <Button type="text">结束本地计时</Button>
                </Popconfirm>
              )}
            </>
          ) : (
            <div className="focus-controls">
              <Button
                type="primary"
                size="large"
                icon={timer.phase === 'running' ? <Pause size={16} /> : <Play size={16} />}
                onClick={clock.pauseOrResume}
              >
                {timer.phase === 'running' ? '暂停' : '继续'}
              </Button>
              <Button
                size="large"
                icon={<CircleCheck size={16} />}
                disabled={elapsed(timer, now) < 1000}
                onClick={clock.finish}
              >
                完成并记录
              </Button>
              <Popconfirm
                title="放弃本次计时？"
                description="已计时的部分会保存到历史，不计入专注统计。"
                okText="确认放弃"
                cancelText="继续保留"
                onConfirm={clock.abandon}
              >
                <Button type="text" size="small">
                  放弃重置
                </Button>
              </Popconfirm>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function FocusStats({ scope }: { scope: string }) {
  const summary = useFocusSummary(scope);
  return (
    <section className="panel focus-stats" aria-label="专注统计">
      <h2>专注统计</h2>
      <p className="focus-caption">按北京时间统计已完成的专注时段</p>
      <QueryState query={summary}>{summary.data && <StatsData data={summary.data} />}</QueryState>
    </section>
  );
}
function StatsData({ data }: { data: FocusSummary }) {
  const max = Math.max(1, ...data.days.map((day) => day.seconds));
  return (
    <>
      <dl className="focus-metrics">
        {(
          [
            ['今日专注', minuteLabel(data.todaySeconds, data.todayMinutes), '分钟', Clock3],
            ['本周专注', minuteLabel(data.weekSeconds, data.weekMinutes), '分钟', CalendarDays],
            ['连续专注', data.streakDays, '天', Flame],
            ['累计完成', data.completedCount, '次', CircleCheck],
          ] as const
        ).map(([name, value, unit, Icon]) => (
          <div key={name}>
            <dt>
              <Icon size={15} aria-hidden />
              {name}
            </dt>
            <dd>
              {value}
              <small>{unit}</small>
            </dd>
          </div>
        ))}
      </dl>
      <div className="focus-chart-header">
        <h3>近 7 天</h3>
        <span>专注时长 · 分钟</span>
      </div>
      <ol className="focus-week" aria-label="近 7 天专注时长分布">
        {data.days.map((day) => (
          <li
            key={day.date}
            aria-label={
              day.date + '，专注 ' + durationLabel(day.seconds) + '，完成 ' + day.completedCount + ' 次'
            }
          >
            <div className="focus-bar-area">
              <div
                className={'focus-bar' + (day.seconds ? '' : ' is-zero')}
                style={{ height: day.seconds ? Math.max(4, (70 * day.seconds) / max) : 2 }}
              >
                <b>{minuteLabel(day.seconds, day.minutes)}</b>
              </div>
            </div>
            <time dateTime={day.date}>{day.date.slice(5).replace('-', '/')}</time>
          </li>
        ))}
      </ol>
    </>
  );
}

function FocusHistory({ scope }: { scope: string }) {
  const [category, setCategory] = useState<string>(),
    [status, setStatus] = useState<FocusStatus>();
  const [page, setPage] = useState(1),
    [deleting, setDeleting] = useState('');
  const { message } = App.useApp();
  const client = useQueryClient();
  const lifecycle = useRef<AbortController>();
  useLayoutEffect(() => {
    const c = new AbortController();
    lifecycle.current = c;
    return () => c.abort();
  }, []);
  const pageSize = 6;
  const query = useQuery({
    queryKey: ['focus', scope, getCsrf(), 'history', category, status, page],
    queryFn: ({ signal }) =>
      api<{ items: Session[]; total: number }>(
        '/focus/sessions?' + queryString({ category, status, page, pageSize }),
        { signal },
      ),
    retry: false,
    refetchOnMount: 'always',
  });
  const total = query.data?.total;
  useEffect(() => {
    if (total !== undefined && page > 1 && (page - 1) * pageSize >= total)
      setPage(Math.max(1, Math.ceil(total / pageSize)));
  }, [total, page]);
  async function remove(id: string) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || deleting) return;
    setDeleting(id);
    try {
      await api('/focus/sessions/' + encodeURIComponent(id), { method: 'DELETE', signal });
      if (signal.aborted) return;
      message.success('已删除专注记录');
      void client.invalidateQueries({ queryKey: ['focus', scope] });
    } catch (e) {
      if (!signal.aborted) message.error((e as Error).message);
    } finally {
      if (!signal.aborted) setDeleting('');
    }
  }
  return (
    <section className="panel focus-history" aria-label="专注历史">
      <div className="focus-history-head">
        <h2>
          <History size={19} aria-hidden />
          专注历史
        </h2>
        <div className="focus-history-filters">
          <Select
            aria-label="按分类筛选专注记录"
            value={category ?? ''}
            options={[{ value: '', label: '全部分类' }, ...categoryOptions]}
            onChange={(v) => {
              setCategory(v || undefined);
              setPage(1);
            }}
          />
          <Select<FocusStatus | ''>
            aria-label="按状态筛选专注记录"
            value={status ?? ''}
            options={[
              { value: '', label: '全部状态' },
              { value: 'COMPLETED', label: '已完成' },
              { value: 'ABANDONED', label: '已放弃' },
            ]}
            onChange={(v) => {
              setStatus(v || undefined);
              setPage(1);
            }}
          />
        </div>
      </div>
      <QueryState query={query}>
        {query.data &&
          (query.data.items.length ? (
            <ul className="focus-records">
              {query.data.items.map((row) => (
                <li key={row.id}>
                  <span className="focus-record-icon">
                    {row.mode === 'FOCUS' ? <ChartNoAxesColumnIncreasing size={17} /> : <Coffee size={17} />}
                  </span>
                  <div className="focus-record-body">
                    <h3>{row.title}</h3>
                    <div className="focus-metadata">
                      <Tag color={row.status === 'COMPLETED' ? 'green' : 'default'}>
                        {row.status === 'COMPLETED' ? '已完成' : '已放弃'}
                      </Tag>
                      <span>{modeNames[row.mode]}</span>
                      {row.category && <span>{row.category}</span>}
                      <span>{durationLabel(row.actualSeconds)}</span>
                      <time dateTime={row.endedAt}>{beijing.format(new Date(row.endedAt))}</time>
                    </div>
                    {row.reflection && <p>{row.reflection}</p>}
                  </div>
                  <Popconfirm
                    title="删除这条专注记录？"
                    description="删除后将重新计算专注统计。"
                    okText="确认删除"
                    cancelText="取消"
                    onConfirm={() => remove(row.id)}
                  >
                    <Button
                      type="text"
                      icon={<Trash2 size={15} />}
                      aria-label={'删除记录：' + row.title}
                      loading={deleting === row.id}
                      disabled={!!deleting && deleting !== row.id}
                    />
                  </Popconfirm>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              description={
                category || status ? '当前筛选下没有专注记录' : '还没有专注记录，开始你的第一次计时吧。'
              }
            />
          ))}
      </QueryState>
      {query.isSuccess && (
        <Pagination
          hideOnSinglePage
          current={page}
          total={query.data.total}
          pageSize={pageSize}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
    </section>
  );
}

export function Focus() {
  const clock = useFocusTimer();
  if (!clock) return <Result status="403" title="当前身份无法使用专注空间" />;
  return (
    <div className="focus-page">
      <PageTitle title="专注空间" description="为一件事留出一段专注时间，记录每次学习的进展。" />
      <div className="focus-workspace">
        <FocusClock />
        <FocusStats scope={clock.scope} />
      </div>
      <FocusHistory scope={clock.scope} />
    </div>
  );
}
