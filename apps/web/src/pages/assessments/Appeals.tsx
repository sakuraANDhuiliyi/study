import { useEffect, useState } from 'react';
import { Alert, Button, Form, Grid, Input, InputNumber, Modal, Select, Table, Tag } from 'antd';
import { ArrowRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { date, queryString, useAction, useData } from '../../api';
import { useAuth } from '../../auth';
import { PageTitle, Panel, QueryState, Status } from '../../components/shared';
import { AssessmentCards } from './AssessmentCards';
import { CourseSelect, money } from './shared';

const decisions: Record<string, string> = { approved: '已通过', rejected: '已驳回' };
function appealStatus(record: any) {
  if (record.status === 'pending') return <Tag color="orange">待处理</Tag>;
  if (record.status === 'resolved' && !record.decision) return <Tag>已处理</Tag>;
  return decisions[record.decision] ? (
    <Tag color={record.decision === 'approved' ? 'green' : 'red'}>{decisions[record.decision]}</Tag>
  ) : (
    <Status value={record.status} />
  );
}

export function Appeals() {
  const narrow = Grid.useBreakpoint().md === false;
  const [courseId, setCourseId] = useState<string>();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const { user } = useAuth();
  const teacher = user?.permissions.includes('assessment.grade');
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const target = teacher ? params.get('appeal') : null;
  const query = useData(
    `/appeals?${queryString(target ? { recordId: target, page: 1, pageSize: 12 } : { search, status, courseId, page, pageSize: 12 })}`,
  );
  const action = useAction('复核处理已保存');
  const [record, setRecord] = useState<any>();
  const [form] = Form.useForm();
  const decision = Form.useWatch('decision', form);
  useEffect(() => {
    if (!target || !query.data) return;
    const item = query.data.items.find((item: { id: string }) => item.id === target);
    if (item?.status === 'pending') {
      setRecord(item);
      form.resetFields();
    }
    setParams(
      (previous) => {
        previous.delete('appeal');
        return previous;
      },
      { replace: true },
    );
  }, [target, query.data, setParams, form]);
  const rowAction = (r: any) =>
    teacher ? (
      <Button
        type="link"
        disabled={r.status !== 'pending'}
        onClick={() => {
          setRecord(r);
          form.resetFields();
        }}
      >
        处理复核
      </Button>
    ) : (
      <Link to={`/exam-attempts/${r.attemptId}`}>查看本人答卷</Link>
    );
  return (
    <>
      <PageTitle
        eyebrow="GRADE REVIEW"
        title="成绩复核"
        description={
          teacher
            ? '回应评分疑问，按审批流程记录处理意见与成绩变更。'
            : '查看本人提交的复核申请、处理意见与当前有效成绩。'
        }
      />
      <div className="filter-bar assessment-filters appeal-filters">
        <Input.Search
          aria-label="搜索考试名称或复核理由"
          placeholder="搜索考试名称或复核理由"
          allowClear
          style={{ maxWidth: 285 }}
          maxLength={200}
          onSearch={(value) => {
            setSearch(value.trim());
            setPage(1);
          }}
        />
        <label className="appeal-course-label" htmlFor="appeal-course">
          筛选复核课程
        </label>
        <CourseSelect
          id="appeal-course"
          value={courseId}
          onChange={(value) => {
            setCourseId(value);
            setPage(1);
          }}
        />
        <Select
          aria-label="复核状态筛选"
          style={{ minWidth: 138 }}
          value={status}
          options={[
            { value: '', label: '全部状态' },
            { value: 'pending', label: '待处理' },
            ...Object.entries(decisions).map(([value, label]) => ({ value, label })),
            { value: 'resolved', label: '全部已处理' },
          ]}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        />
      </div>
      <Panel>
        <QueryState query={query}>
          {narrow ? (
            <AssessmentCards
              label="成绩复核"
              page={page}
              pageSize={12}
              onChange={setPage}
              total={query.data?.total ?? 0}
            >
              {(query.data?.items ?? []).map((r: any) => (
                <li key={r.id}>
                  <header>
                    <span>{r.courseTitle}</span>
                    {appealStatus(r)}
                  </header>
                  <h3>{r.attempt?.exam?.title || r.attemptId}</h3>
                  <p>
                    {r.studentName || r.userId} · {date(r.createdAt)}
                  </p>
                  <p>复核理由 · {r.reason}</p>
                  {r.resolution && <p>处理意见 · {r.resolution}</p>}
                  <footer>
                    <span>当前成绩 · {money(r.attempt?.scoreCents)}</span>
                    {rowAction(r)}
                  </footer>
                </li>
              ))}
            </AssessmentCards>
          ) : (
            <Table
              rowKey="id"
              dataSource={query.data?.items || []}
              columns={[
                { title: '申请时间', dataIndex: 'createdAt', render: (v) => date(v) },
                { title: '申请学生', render: (_, r: any) => r.studentName || r.user?.name || r.userId },
                {
                  title: '考试',
                  render: (_, r: any) => r.exam?.title || r.attempt?.exam?.title || r.attemptId,
                },
                { title: '复核理由', dataIndex: 'reason' },
                { title: '状态', render: (_, r) => appealStatus(r) },
                { title: '处理意见', dataIndex: 'resolution', render: (v) => v || '—' },
                { title: '当前成绩', render: (_, r: any) => money(r.attempt?.scoreCents) },
                {
                  title: '操作',
                  render: (_, r: any) => rowAction(r),
                },
              ]}
              pagination={{
                current: page,
                pageSize: 12,
                total: query.data?.total,
                onChange: setPage,
                showSizeChanger: false,
                hideOnSinglePage: true,
              }}
            />
          )}
        </QueryState>
      </Panel>
      <Modal
        title="处理成绩复核"
        open={!!record}
        onCancel={() => setRecord(undefined)}
        onOk={() => form.submit()}
        confirmLoading={action.isPending}
      >
        <Alert type="info" showIcon message={record?.reason} style={{ marginBottom: 20 }} />
        <Link className="inline-link" to={`/grading/exam/${record?.attemptId}`} target="_blank">
          核对原始答卷
          <ArrowRight size={14} />
        </Link>
        <Form
          form={form}
          layout="vertical"
          style={{ marginTop: 20 }}
          onValuesChange={(changed) => {
            if (changed.decision === 'rejected') form.setFieldValue('score', undefined);
            if (changed.score != null && !form.getFieldValue('decision'))
              form.setFieldValue('decision', 'approved');
          }}
          onFinish={async (values) => {
            await action.mutateAsync({
              path: `/appeals/${record.id}/resolve`,
              body: {
                resolution: values.resolution,
                decision: values.decision || undefined,
                ...(values.score !== undefined && values.score !== null
                  ? { scoreCents: Math.round(values.score * 100) }
                  : {}),
              },
            });
            setRecord(undefined);
          }}
        >
          <Form.Item
            name="decision"
            label="复核结论"
            rules={[{ required: true, message: '请选择通过或驳回申请' }]}
          >
            <Select
              placeholder="选择复核结论"
              options={[
                { value: 'approved', label: '通过申请' },
                { value: 'rejected', label: '驳回申请' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="resolution"
            label="处理意见及原因"
            rules={[{ required: true, min: 5, message: '至少填写 5 个字的处理意见' }]}
          >
            <Input.TextArea rows={4} />
          </Form.Item>
          <Form.Item name="score" label="修订后总分（留空则保持原成绩）">
            <InputNumber
              disabled={decision === 'rejected' || !user?.permissions.includes('grade.revise')}
              min={0}
              precision={2}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <p className="form-hint">
            修改成绩需要独立权限，保存原分、新分、原因和操作者。统计会使用修订后的有效成绩。
          </p>
        </Form>
      </Modal>
    </>
  );
}
