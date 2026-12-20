import React, { type HTMLAttributes } from 'react';
import { Table, Tag, type TableColumnsType } from 'antd';

export type JobRecord = {
  id: string;
  organizationId: string;
  organizationName: string;
  kind: string;
  status: string;
  attempts: number;
  runAt: string;
  lastError: string | null;
  createdAt: string;
};
export const jobStatusOptions = [
  { value: 'ALL', label: '全部状态' },
  { value: 'PENDING', label: '待处理' },
  { value: 'RUNNING', label: '运行中' },
  { value: 'SUCCEEDED', label: '已完成' },
  { value: 'FAILED', label: '失败' },
] as const;
const beijingClock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
export function jobTimestamp(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? beijingClock.format(time) : '—';
}
const columns: TableColumnsType<JobRecord> = [
  {
    title: '所属机构',
    key: 'organization',
    width: '15%',
    render: (_, job) => (
      <div className="jobs-text">
        <strong>{job.organizationName}</strong>
        <small>{job.organizationId}</small>
      </div>
    ),
  },
  {
    title: '任务类型',
    dataIndex: 'kind',
    width: '14%',
    render: (kind) => <span className="jobs-text">{kind}</span>,
  },
  {
    title: '状态',
    dataIndex: 'status',
    width: 80,
    render: (status) => <Tag>{jobStatusOptions.find((item) => item.value === status)?.label ?? status}</Tag>,
  },
  { title: '尝试次数', dataIndex: 'attempts', width: 80 },
  { title: '计划运行时间（北京时间）', dataIndex: 'runAt', width: 176, render: jobTimestamp },
  { title: '创建时间（北京时间）', dataIndex: 'createdAt', width: 156, render: jobTimestamp },
  {
    title: '最近错误',
    dataIndex: 'lastError',
    render: (error) => <span className="jobs-text">{error || '—'}</span>,
  },
];
// Use the column title as the visible caption when each row becomes a mobile card.
const captionedColumns = columns.map((column) => ({
  ...column,
  onCell: () => ({ 'data-label': column.title }) as HTMLAttributes<HTMLTableCellElement>,
}));
export function JobsTable({
  records,
  total,
  page,
  onPage,
}: {
  records: JobRecord[];
  total: number;
  page: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="jobs-table-region" role="region" aria-label="后台任务列表" tabIndex={0}>
      <Table<JobRecord>
        rowKey="id"
        dataSource={records}
        onRow={(record) =>
          ({ 'data-testid': 'jobs-row-' + record.id }) as HTMLAttributes<HTMLTableRowElement>
        }
        size="small"
        tableLayout="fixed"
        locale={{ emptyText: '没有符合筛选的后台任务' }}
        columns={captionedColumns}
        pagination={{
          hideOnSinglePage: true,
          current: page,
          pageSize: 20,
          total,
          onChange: onPage,
          showSizeChanger: false,
        }}
      />
    </div>
  );
}
