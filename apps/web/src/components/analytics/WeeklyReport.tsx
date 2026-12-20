import { useEffect, useRef, useState } from 'react';
import { Button, Radio } from 'antd';
import { ArrowRight, BookOpen, CalendarDays, CheckCheck, Download, NotebookPen, Timer } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, useData } from '../../api';
import { QueryState } from '../shared';
import { downloadMarkdown } from '../notes/markdown-export';
import {
  periodText,
  weekdays,
  weeklyMarkdown,
  weeklyMetricGroups,
  weeklyNoteTitle,
  weeklyRules,
  type WeeklyReportData,
} from './weekly-report';
import './weekly-report.css';

function ReportActions({ report }: { report: WeeklyReportData }) {
  const client = useQueryClient();
  const [noteId, setNoteId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function save() {
    if (request.current || noteId) return;
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setSaving(true);
    try {
      const note = await api<{ id: string }>('/notes/standalone', {
        method: 'POST',
        body: JSON.stringify({
          title: weeklyNoteTitle(report),
          category: '学习周报',
          body: weeklyMarkdown(report),
          pinned: false,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setNoteId(note.id);
      void client.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/notes?') });
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  return (
    <div className="weekly-actions">
      <Button
        icon={<Download size={15} />}
        onClick={() =>
          downloadMarkdown('学习周报-' + report.period.startDate + '.md', weeklyMarkdown(report))
        }
      >
        导出周报 .md
      </Button>
      {noteId ? (
        <span role="status" className="weekly-saved">
          <CheckCheck size={16} />
          已保存
          <Link to={'/notes?note=' + encodeURIComponent(noteId)}>查看笔记</Link>
        </span>
      ) : (
        <Button icon={<NotebookPen size={15} />} onClick={save} loading={saving}>
          存为独立笔记
        </Button>
      )}
      {error && (
        <span role="alert" className="weekly-save-error">
          {error}
        </span>
      )}
    </div>
  );
}

function Rhythm({ days }: Pick<WeeklyReportData, 'days'>) {
  const maximum = Math.max(1, ...days.map((d) => d.focusMinutes));
  return (
    <section className="panel weekly-rhythm" aria-labelledby="weekly-rhythm-title">
      <h2 id="weekly-rhythm-title">七日学习节奏</h2>
      <p className="weekly-caption">每日专注分钟数与学习活动次数</p>
      <div className="weekly-rhythm-grid">
        <span aria-hidden="true" className="weekly-rhythm-axis">
          分钟
        </span>
        <ol aria-label="每日专注与学习活动">
          {days.map((day, index) => (
            <li
              key={day.date}
              aria-label={`${day.date}，${weekdays[index]}，专注 ${day.focusMinutes} 分钟，学习活动 ${day.activities} 次`}
            >
              <div className="weekly-day-plot" aria-hidden="true">
                <strong>{day.focusMinutes}</strong>
                <i style={{ height: `calc((100% - 22px) * ${day.focusMinutes / maximum})` }} />
              </div>
              <span aria-hidden="true">{weekdays[index]}</span>
              <small aria-hidden="true">{day.date.slice(5).replace('-', '/')}</small>
              <b aria-hidden="true">{day.activities}</b>
            </li>
          ))}
        </ol>
        <span aria-hidden="true" className="weekly-activities-axis">
          次数
        </span>
      </div>
    </section>
  );
}

function ReportBody({ report }: { report: WeeklyReportData }) {
  const [effort, ...details] = weeklyMetricGroups(report);
  const icons = [Timer, CheckCheck, NotebookPen];
  return (
    <>
      <div className="weekly-period">
        <div>
          <h2>
            <CalendarDays size={19} aria-hidden="true" />
            <span>{periodText(report.period)}</span>
          </h2>
          <p>对比前一周 {periodText(report.previousPeriod)} · 北京时间</p>
        </div>
        <ReportActions key={report.period.startDate} report={report} />
      </div>
      <section aria-label={effort.title} className="weekly-highlights">
        {effort.items.map((item, index) => {
          const Icon = icons[index];
          return (
            <article key={item.key} className="weekly-highlight" aria-label={item.label}>
              <div>
                <Icon size={16} aria-hidden="true" />
                <span>{item.label}</span>
              </div>
              <strong>
                {item.value}
                <small>{item.unit}</small>
              </strong>
              <p>
                <span>前一周 {item.previous}</span> <b>{item.change}</b>
              </p>
            </article>
          );
        })}
      </section>
      <div className="weekly-middle">
        <Rhythm days={report.days} />
        <section className="panel weekly-suggestions" aria-labelledby="weekly-suggestions-title">
          <h2 id="weekly-suggestions-title">下一步建议</h2>
          {report.suggestions.length ? (
            <ul>
              {report.suggestions.map((item, index) => (
                <li key={index}>
                  <Link to={item.targetPath}>
                    <span>{item.text}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="weekly-caption">当前没有待跟进事项。</p>
          )}
        </section>
      </div>
      <div className="weekly-details">
        {details.map((group) => (
          <section key={group.title} className="panel weekly-breakdown" aria-label={group.title}>
            <h2>
              <BookOpen size={17} aria-hidden="true" />
              {group.title}
            </h2>
            <table>
              <caption className="analytics-visually-hidden">{group.title}前后两周对比</caption>
              <thead>
                <tr>
                  <th scope="col">指标</th>
                  <th scope="col">本期</th>
                  <th scope="col">前一周</th>
                  <th scope="col">变化</th>
                </tr>
              </thead>
              <tbody>
                {group.items.map((item) => (
                  <tr key={item.key}>
                    <th scope="row">{item.label}</th>
                    <td>{item.display}</td>
                    <td>{item.previous}</td>
                    <td>{item.change}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <details className="weekly-method">
        <summary>统计口径</summary>
        <ul>
          {weeklyRules(report).map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </details>
    </>
  );
}

export function WeeklyReport() {
  const [search, setSearch] = useSearchParams();
  const offset = search.get('weekOffset') === '-1' ? -1 : 0;
  const query = useData<WeeklyReportData>('/analytics/weekly-report?weekOffset=' + offset);
  return (
    <div className="weekly-report">
      <div className="weekly-week-picker">
        <Radio.Group
          aria-label="周报周期"
          value={offset}
          onChange={({ target }) => {
            const params = new URLSearchParams(search);
            if (target.value === -1) params.set('weekOffset', '-1');
            else params.delete('weekOffset');
            setSearch(params, { replace: true });
          }}
          options={[
            { value: 0, label: '本周' },
            { value: -1, label: '上周' },
          ]}
          optionType="button"
        />
      </div>
      <QueryState query={query}>{query.data && <ReportBody report={query.data} />}</QueryState>
    </div>
  );
}
