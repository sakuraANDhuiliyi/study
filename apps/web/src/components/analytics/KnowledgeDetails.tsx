import { useState } from 'react';
import { Grid, Pagination, Table } from 'antd';
import { EmptyState } from '../shared';
import type { KnowledgePoint } from './PerformanceCharts';

const pageSize = 8;

function suggestion(point: KnowledgePoint) {
  return point.total < 3 ? '数据不足' : point.recommendation || '保持间隔复习';
}

export function KnowledgeDetails({ points }: { points: KnowledgePoint[] }) {
  const screens = Grid.useBreakpoint();
  const [page, setPage] = useState(1);
  const current = Math.min(page, Math.max(1, Math.ceil(points.length / pageSize)));
  const pagination = { current, pageSize, hideOnSinglePage: true, onChange: setPage, showSizeChanger: false };

  if (screens.md === false) {
    if (!points.length) return <EmptyState description="暂无知识点统计" />;
    return (
      <>
        <ul className="knowledge-detail-cards" aria-label="知识点统计明细">
          {points.slice((current - 1) * pageSize, current * pageSize).map((point) => (
            <li key={point.name}>
              <header>
                <strong>{point.name}</strong>
                <span>
                  正确率 <b>{point.accuracy}%</b>
                </span>
              </header>
              <p>
                完全答对 {point.correct} 次 · 已作答客观题 {point.total} 次
              </p>
              <p>建议 · {suggestion(point)}</p>
            </li>
          ))}
        </ul>
        <Pagination {...pagination} size="small" total={points.length} />
      </>
    );
  }

  return (
    <Table<KnowledgePoint>
      rowKey="name"
      dataSource={points}
      columns={[
        { title: '知识点', dataIndex: 'name' },
        { title: '完全答对', dataIndex: 'correct' },
        { title: '已作答客观题', dataIndex: 'total' },
        { title: '正确率', dataIndex: 'accuracy', render: (value: number) => value + '%' },
        { title: '建议', render: (_, point) => suggestion(point) },
      ]}
      pagination={pagination}
    />
  );
}
