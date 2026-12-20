import React, { useState } from 'react';
import { Grid, Pagination, Segmented } from 'antd';
import { EmptyState, Panel } from '../shared';
import { comparisonFields, type PerformanceRow } from './staff-performance-fields';

type ScoreBand = { name: string; range: string; count: number; share: number | null };

export function StaffScoreDistribution({ bands }: { bands: ScoreBand[] }) {
  const total = bands.reduce((sum, band) => sum + band.count, 0);
  return (
    <Panel
      className="staff-score-distribution"
      title="成绩分数段分布"
      description="每名学生每项任务取最近一次有效的已发布成绩，按百分制分段。"
    >
      <p className="staff-sample-count">
        有效成绩 <strong>{total}</strong> 份
      </p>
      {!total && <p className="staff-score-empty">当前范围暂无已发布有效成绩</p>}
      <ol className="staff-score-bands" aria-label="各分数段份数与占比">
        {bands.map((band) => (
          <li key={band.name}>
            <span className="staff-band-label">
              <b>{band.name}</b>
              <small>{band.range}</small>
            </span>
            <div className="analytics-meter" aria-hidden="true">
              {band.count ? (
                <i className="analytics-meter-fill" style={{ width: `${band.share ?? 0}%` }} />
              ) : (
                <i className="analytics-zero-marker" />
              )}
            </div>
            <span className="staff-band-value">
              <strong>{band.count} 份</strong> · {band.share === null ? '—' : band.share + '%'}
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function StaffPerformanceComparison({
  courses,
  classes,
}: {
  courses: PerformanceRow[];
  classes: PerformanceRow[];
}) {
  const [group, setGroup] = useState<'课程' | '班级'>('课程');
  const [page, setPage] = useState(1);
  const mobile = Grid.useBreakpoint().md === false;
  const rows = group === '课程' ? courses : classes;
  const pageSize = 8;
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visible = rows.slice((current - 1) * pageSize, current * pageSize);
  const progress = (row: PerformanceRow) =>
    group === '班级' && (
      <small>
        课时进度 {row.completed} / {row.total} · {row.total ? row.percent + '%' : '暂无课时'}
      </small>
    );
  return (
    <Panel
      className="staff-performance rules-panel"
      title="课程与班级对比"
      description="覆盖人数按有效成员去重。百分制成绩达到 60 分计为及格，达到 90 分计为优秀。练习正确率只计客观题。"
    >
      <Segmented<'课程' | '班级'>
        options={['课程', '班级']}
        value={group}
        onChange={(value) => {
          setGroup(value);
          setPage(1);
        }}
        aria-label="对比维度"
      />
      {visible.length ? (
        mobile ? (
          <ul className="staff-comparison-cards" aria-label={group + '对比'}>
            {visible.map((row) => (
              <li key={row.id}>
                <h3>{row.name}</h3>
                {progress(row)}
                <dl>
                  {comparisonFields(row).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        ) : (
          <table className="staff-comparison-table" aria-label={group + '对比'}>
            <thead>
              <tr>
                <th scope="col">{group}</th>
                {comparisonFields(visible[0]).map(([label]) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    {row.name}
                    {progress(row)}
                  </th>
                  {comparisonFields(row).map(([label, value]) => (
                    <td key={label}>{value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : (
        <EmptyState
          description={group === '课程' ? '当前筛选范围内没有课程' : '当前课程范围内没有关联班级'}
        />
      )}
      {rows.length > pageSize && (
        <Pagination
          size="small"
          current={current}
          pageSize={pageSize}
          total={rows.length}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
    </Panel>
  );
}
