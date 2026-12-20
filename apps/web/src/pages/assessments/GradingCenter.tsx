import { Pagination, Select, Table, Tag } from 'antd';
import { ChevronRight, ClipboardCheck, FileCheck2, Inbox, MessageSquareText } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { date, queryString, useData } from '../../api';
import { RemoteSelect } from '../../components/RemoteSelect';
import { EmptyState, PageTitle, Panel, QueryState } from '../../components/shared';
import {
  gradingFilter,
  gradingStatus,
  gradingTypes,
  type GradingItem,
  type GradingQueue,
  type GradingType,
} from './grading-view';
import './grading-center.css';

const icons = { all: Inbox, assignment: ClipboardCheck, exam: FileCheck2, appeal: MessageSquareText };
const kinds = Object.keys(gradingTypes) as GradingType[];
const badge = (item: GradingItem) => (
  <Tag color={{ assignment: 'geekblue', exam: 'purple', appeal: 'gold' }[item.type]}>
    {gradingTypes[item.type].label}
  </Tag>
);
const action = (item: GradingItem) => (
  <Link className="grading-action" to={item.targetPath}>
    {item.type === 'appeal' ? '去处理' : '去批阅'}
    <ChevronRight size={14} aria-hidden />
  </Link>
);
export function GradingCenter() {
  const [search, setSearch] = useSearchParams();
  const { type, courseId, page } = gradingFilter(search);
  const query = useData<GradingQueue>(
    '/grading/queue?' + queryString({ type, courseId, page, pageSize: 12 }),
  );
  const data = query.data;
  function update(next: { type?: GradingType; courseId?: string; page?: number }) {
    const filter = { ...{ type, courseId, page: 1 }, ...next };
    setSearch(
      queryString({
        ...filter,
        type: filter.type === 'all' ? undefined : filter.type,
        page: filter.page === 1 ? undefined : filter.page,
      }),
    );
  }
  return (
    <div className="grading-center">
      <PageTitle
        eyebrow="TEACHING"
        title="批阅中心"
        description="按提交时间从早到晚，处理授权课程的作业、答卷与成绩复核。"
      />
      <div className="grading-metrics" aria-label="待批统计">
        {kinds.map((kind) => {
          const metric = gradingTypes[kind],
            Icon = icons[kind];
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={kind === type}
              className={'grading-kpi grading-kpi-' + kind}
              onClick={() => update({ type: kind })}
            >
              <span>
                <Icon size={18} aria-hidden />
                {metric.title}
              </span>
              <strong>{query.isSuccess ? data![metric.key] : '—'}</strong>
            </button>
          );
        })}
      </div>
      <div className="filter-bar grading-filters" role="group" aria-label="批阅队列筛选">
        <div>
          <label htmlFor="grading-course">课程</label>
          <RemoteSelect
            id="grading-course"
            endpoint="/courses"
            labelField="title"
            value={courseId}
            onChange={(value) => update({ courseId: value })}
            placeholder="全部授权课程"
          />
        </div>
        <div>
          <label htmlFor="grading-type">事项类型</label>
          <Select
            id="grading-type"
            value={type}
            onChange={(value) => update({ type: value })}
            options={kinds.map((value) => ({ value, label: gradingTypes[value].label }))}
          />
        </div>
      </div>
      <QueryState query={query}>
        {data && (
          <Panel title="待批队列" description={`当前筛选共 ${data.total} 项`}>
            {data.items.length ? (
              <>
                <div className="grading-table">
                  <Table<GradingItem>
                    rowKey={(row) => row.type + row.id}
                    pagination={false}
                    dataSource={data.items}
                    columns={[
                      {
                        title: '任务 / 课程',
                        render: (_, r) => (
                          <div className="grading-task">
                            <strong>{r.title}</strong>
                            <small>{r.courseTitle}</small>
                          </div>
                        ),
                      },
                      { title: '类型', render: (_, r) => badge(r) },
                      { title: '学生', dataIndex: 'studentName' },
                      {
                        title: '提交 / 申请时间',
                        dataIndex: 'submittedAt',
                        render: (value: string) => date(value),
                      },
                      { title: '状态', render: (_, r) => gradingStatus(r) },
                      { title: '操作', render: (_, r) => action(r) },
                    ]}
                  />
                </div>
                <ul className="grading-cards" aria-label="待批事项">
                  {data.items.map((r) => (
                    <li key={r.type + r.id}>
                      <div>
                        {badge(r)}
                        <span>{gradingStatus(r)}</span>
                      </div>
                      <h3>{r.title}</h3>
                      <p>{r.courseTitle}</p>
                      <footer>
                        <span>
                          {r.studentName} · {date(r.submittedAt)}
                        </span>
                        {action(r)}
                      </footer>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState description="当前筛选没有待批事项" />
            )}
            <Pagination
              hideOnSinglePage
              current={page}
              total={data.total}
              pageSize={12}
              showSizeChanger={false}
              onChange={(value) => update({ page: value })}
            />
          </Panel>
        )}
      </QueryState>
    </div>
  );
}
