import { useState } from 'react';
import { Button, Grid, Input, Pagination, Select, Table, Tag } from 'antd';
import { ArrowRight, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { date, isTeacher, queryString, useData } from '../../api';
import { useAuth } from '../../auth';
import { EmptyState, PageTitle, Panel, QueryState, Status } from '../../components/shared';
import { CourseSelect, money } from './shared';
import { AssessmentCreator } from './AssessmentCreator';

import './study-lists.css';

const windows: Record<string, string> = {
  upcoming: '未开始',
  open: '进行中',
  entryClosed: '已截止入场',
  ended: '已结束',
  cancelled: '已取消',
  draft: '草稿',
};
function examStatus(exam: any) {
  return (
    <div className="exam-state">
      <Status value={exam.status} />
      {exam.status === 'published' && windows[exam.window] && (
        <Tag color={exam.window === 'open' ? 'green' : undefined}>{windows[exam.window]}</Tag>
      )}
    </div>
  );
}
export function Exams() {
  const { user } = useAuth();
  const teacher = isTeacher(user);
  const [params] = useSearchParams();
  const [courseId, setCourseId] = useState(params.get('courseId') || undefined);
  const [search, setSearch] = useState('');
  const [window, setWindow] = useState<string>();
  const narrow = Grid.useBreakpoint().md === false;
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const query = useData(`/exams?${queryString({ courseId, search, window, page, pageSize: 12 })}`);
  const paging = {
    current: page,
    total: query.data?.total ?? 0,
    pageSize: 12,
    onChange: setPage,
    hideOnSinglePage: true,
    showSizeChanger: false,
  };
  const examLink = (r: any) => (
    <Link className="inline-link" to={`/exams/${r.id}`}>
      {teacher ? '管理考试' : '查看考试'}
      <ArrowRight size={13} />
    </Link>
  );
  const participation = (r: any) =>
    teacher ? (
      `${r._count?.attempts || 0} / ${r._count?.audience || 0}`
    ) : (
      <div className="exam-state">
        {r.attempts?.[0] ? <Status value={r.attempts[0].status} /> : <Tag>尚未参加</Tag>}
        {r.publishedScoreCents != null && <strong>已发布成绩 {money(r.publishedScoreCents)} 分</strong>}
      </div>
    );
  return (
    <>
      <PageTitle
        eyebrow="EXAMINATION CENTER"
        title={teacher ? '考试管理' : '在线考试'}
        description={
          teacher
            ? '安排考试、管理阅卷，在每一个环节保留清晰记录。'
            : '确认考试安排，做好准备，从容检验学习成果。'
        }
        extra={
          teacher && (
            <Button type="primary" icon={<Plus size={16} />} onClick={() => setOpen(true)}>
              创建考试
            </Button>
          )
        }
      />
      <div className="filter-bar assessment-filters">
        <Input.Search
          placeholder="搜索考试名称"
          allowClear
          onSearch={(value) => {
            setSearch(value);
            setPage(1);
          }}
          style={{ maxWidth: 300 }}
        />
        <CourseSelect
          value={courseId}
          onChange={(value) => {
            setCourseId(value);
            setPage(1);
          }}
        />
        <Select
          className="exam-window-select"
          aria-label="考试状态筛选"
          value={window ?? ''}
          options={[
            { value: '', label: '全部状态' },
            ...Object.entries(windows)
              .filter(([key]) => teacher || key !== 'draft')
              .map(([value, label]) => ({ value, label })),
          ]}
          onChange={(value) => {
            setWindow(value || undefined);
            setPage(1);
          }}
        />
        <span className="filter-count">共 {query.data?.total || 0} 场考试</span>
      </div>
      <Panel>
        <QueryState query={query}>
          {narrow ? (
            <>
              {query.data?.items?.length ? (
                <ul className="assessment-cards" aria-label="考试列表">
                  {query.data.items.map((r: any) => (
                    <li key={r.id}>
                      <header>
                        <span>{r.courseTitle}</span>
                        {examStatus(r)}
                      </header>
                      <h3>
                        <Link to={`/exams/${r.id}`}>{r.title}</Link>
                      </h3>
                      <p>
                        {date(r.startsAt)} 至 {date(r.endsAt)}
                      </p>
                      <p>
                        {r.durationMinutes} 分钟 · 满分 {money(r.totalCents)} 分
                      </p>
                      {participation(r)}
                      <footer>{examLink(r)}</footer>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState description="当前条件下没有考试" />
              )}
              <Pagination {...paging} />
            </>
          ) : (
            <Table
              rowKey="id"
              dataSource={query.data?.items || []}
              columns={[
                {
                  title: '考试名称',
                  render: (_, r: any) => (
                    <div>
                      <Link to={`/exams/${r.id}`} className="table-title">
                        {r.title}
                      </Link>
                      <div className="table-secondary">
                        {r.courseTitle && `${r.courseTitle} · `}
                        {r.durationMinutes} 分钟 · 满分 {money(r.totalCents)} 分
                      </div>
                    </div>
                  ),
                },
                {
                  title: '考试时间',
                  render: (_, r: any) => (
                    <div>
                      {date(r.startsAt)}
                      <div className="table-secondary">至 {date(r.endsAt)}</div>
                    </div>
                  ),
                },
                { title: '考试状态', render: (_, r: any) => examStatus(r) },
                {
                  title: teacher ? '作答次数 / 应考人数' : '我的状态',
                  render: (_, r: any) => participation(r),
                },
                {
                  title: '操作',
                  render: (_, r: any) => examLink(r),
                },
              ]}
              pagination={paging}
            />
          )}
        </QueryState>
      </Panel>
      <AssessmentCreator kind="exams" open={open} onClose={() => setOpen(false)} />
    </>
  );
}
