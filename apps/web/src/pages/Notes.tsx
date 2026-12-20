import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Input, Pagination, Popconfirm, Result, Select, Tag } from 'antd';
import { ArrowUpRight, NotebookPen, Pin, Plus, Trash2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { RouteButton } from '../components/RouteButton';
import { api, ApiError, date, queryString } from '../api';
import { EmptyState, PageTitle, Panel, QueryState } from '../components/shared';
import { LessonNote } from '../components/LessonNote';
import { RemoteSelect } from '../components/RemoteSelect';
import { StandaloneEditor } from '../components/notes/StandaloneEditor';
import { NoteReader } from '../components/notes/NoteReader';
import { NoteDownload } from '../components/notes/NoteDownloads';
import { noteAccess } from '../components/notes/access';
import type { NoteRow, NoteSource } from '../components/notes/types';
import { useAuth } from '../auth';
import { AcademicRecords } from './AcademicRecords';
import '../notes.css';

export function Notes() {
  const { user } = useAuth();
  if (!user) return null;
  const access = noteAccess(user);
  if (!access.lessons && !access.standalone) return <Result status="403" title="当前身份没有笔记访问权限" />;
  const scope = [user.organizationId, user.id, user.role].join(':');
  const view = JSON.stringify([scope, user.accountMode, access.lessons, access.standalone, access.records]);
  return <Notebook key={view} scope={scope} view={view} access={access} />;
}

function Notebook({
  scope,
  view,
  access,
}: {
  scope: string;
  view: string;
  access: ReturnType<typeof noteAccess>;
}) {
  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState<string>();
  const [pinned, setPinned] = useState<string>();
  const [source, setSource] = useState<NoteSource>(
    access.standalone && access.lessons ? 'all' : access.standalone ? 'standalone' : 'lesson',
  );
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [params, setParams] = useSearchParams();
  const [openedNote, setReading] = useState<string>();
  const linkedNote = access.standalone ? params.get('note') : null;
  const reading = openedNote || linkedNote;
  const readerTrigger = useRef<HTMLElement | null>(null);
  const closeReader = useCallback(() => {
    setReading(undefined);
    if (linkedNote) {
      const next = new URLSearchParams(params);
      next.delete('note');
      setParams(next, { replace: true, preventScrollReset: true });
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
  }, [linkedNote, params, setParams]);
  useLayoutEffect(() => {
    if (reading || !readerTrigger.current) return;
    if (readerTrigger.current.isConnected) readerTrigger.current.focus({ preventScroll: true });
    readerTrigger.current = null;
  }, [reading]);
  const [pending, setPending] = useState('');
  const client = useQueryClient();
  const { message } = App.useApp();
  const lifecycle = useRef<AbortController>();
  const acting = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    return () => controller.abort();
  }, []);
  const path =
    '/notes?' +
    queryString({
      search,
      courseId,
      pinned,
      source: access.standalone ? source : undefined,
      page,
      pageSize: 12,
    });
  const query = useQuery({
    queryKey: [path, scope, view],
    queryFn: ({ signal }) => api<{ items: NoteRow[]; total: number }>(path, { signal }),
    retry: (count, error) =>
      !(error instanceof ApiError && [401, 403, 404].includes(error.status)) && count < 1,
  });
  function refresh() {
    return client.invalidateQueries({
      predicate: (q) => q.queryKey[1] === scope && String(q.queryKey[0]).startsWith('/notes?'),
    });
  }
  async function changeNote(note: NoteRow, remove = false) {
    const signal = lifecycle.current?.signal;
    if (note.source !== 'standalone' || !signal || signal.aborted || acting.current) return;
    acting.current = true;
    setPending(note.id);
    try {
      await api('/notes/standalone/' + encodeURIComponent(note.id), {
        method: remove ? 'DELETE' : 'PATCH',
        body: JSON.stringify(
          remove ? { revision: note.revision } : { revision: note.revision, pinned: !note.pinned },
        ),
        signal,
      });
      if (signal.aborted) return;
      message.success(remove ? '笔记已删除' : note.pinned ? '已取消置顶' : '笔记已置顶');
      if (page > 1 && query.data?.items.length === 1 && (remove || pinned)) setPage(page - 1);
      void refresh();
    } catch (e) {
      if (signal.aborted) return;
      message.error((e as Error).message);
      if (e instanceof ApiError && [409, 404].includes(e.status)) void refresh();
    } finally {
      acting.current = false;
      if (!signal.aborted) setPending('');
    }
  }
  const sourceOptions = [
    ...(access.lessons && access.standalone ? [{ value: 'all', label: '全部笔记' }] : []),
    ...(access.standalone ? [{ value: 'standalone', label: '独立笔记' }] : []),
    ...(access.lessons ? [{ value: 'lesson', label: '课时笔记' }] : []),
  ];
  return (
    <div className="notes-library">
      <PageTitle
        eyebrow="PERSONAL NOTES"
        title="我的学习笔记"
        description={
          access.lessons
            ? '整理学习思考与课时要点，所有笔记仅你可见。'
            : '整理自己的学习思考与复习资料，所有笔记仅你可见。'
        }
        extra={
          <div className="notes-heading-actions">
            <NoteDownload
              key={JSON.stringify([search, pinned, source, courseId])}
              filters={{ search, pinned, source, courseId }}
              total={query.isError ? undefined : query.data?.total}
            />
            {access.lessons && (
              <RouteButton to="/courses" icon={<NotebookPen size={16} />}>
                前往课程记笔记
              </RouteButton>
            )}
            {access.standalone && (
              <Button type="primary" icon={<Plus size={16} />} onClick={() => setEditor({})}>
                新建笔记
              </Button>
            )}
          </div>
        }
      />
      <div className="filter-bar notes-filters">
        {sourceOptions.length > 1 && (
          <Select
            aria-label="笔记来源"
            value={source}
            options={sourceOptions}
            onChange={(value) => {
              setSource(value);
              if (value === 'standalone') setCourseId(undefined);
              setPage(1);
            }}
          />
        )}
        <Input.Search
          placeholder={access.lessons ? '搜索笔记、课时或课程' : '搜索笔记标题、分类或内容'}
          aria-label="搜索私人笔记"
          maxLength={120}
          allowClear
          onSearch={(value) => {
            setSearch(value.trim());
            setPage(1);
          }}
        />
        {access.lessons && source !== 'standalone' && (
          <>
            <label className="note-visually-hidden" htmlFor="notes-course-filter">
              笔记课程
            </label>
            <RemoteSelect
              id="notes-course-filter"
              endpoint="/courses"
              labelField="title"
              placeholder="全部课程"
              value={courseId}
              allowClear
              onChange={(value) => {
                setCourseId(value);
                setPage(1);
              }}
            />
          </>
        )}
        <Select
          aria-label="笔记置顶筛选"
          placeholder="全部置顶状态"
          value={pinned}
          allowClear
          onChange={(value) => {
            setPinned(value);
            setPage(1);
          }}
          options={[
            { value: 'true', label: '只看置顶' },
            { value: 'false', label: '未置顶' },
          ]}
        />
        <span className="filter-count">共 {query.data?.total ?? '—'} 条笔记</span>
      </div>
      <QueryState query={query}>
        {query.data?.items.length ? (
          <>
            <div className="notes-grid">
              {query.data.items.map((note) => (
                <Panel key={(note.source || 'lesson') + ':' + note.id} className="note-card">
                  <div className="note-card-heading">
                    <div>
                      <p className="note-source">
                        {note.source === 'standalone'
                          ? ['独立笔记', note.category].filter(Boolean).join(' · ')
                          : '课时笔记 · ' + note.courseTitle}
                      </p>
                      <h2>{note.source === 'standalone' ? note.title : note.lessonTitle}</h2>
                    </div>
                    {note.pinned && (
                      <Tag color="blue" icon={<Pin size={12} />}>
                        置顶
                      </Tag>
                    )}
                  </div>
                  <p className="note-preview">{note.preview}</p>
                  <div className="note-card-actions">
                    <span>更新于 {date(note.updatedAt)}</span>
                    {note.source === 'standalone' ? (
                      <div className="standalone-card-actions">
                        <Button
                          onClick={(event) => {
                            readerTrigger.current = event.currentTarget;
                            setReading(note.id);
                          }}
                        >
                          查看全文
                        </Button>
                        <NoteDownload id={note.id} />
                        <Button onClick={() => setEditor({ id: note.id })} disabled={pending === note.id}>
                          编辑笔记
                        </Button>
                        <Button
                          type="text"
                          icon={<Pin size={14} />}
                          aria-pressed={note.pinned}
                          onClick={() => changeNote(note)}
                          disabled={!!pending}
                        >
                          {note.pinned ? '取消置顶' : '置顶'}
                        </Button>
                        <Popconfirm
                          title="删除这条独立笔记？"
                          description="删除后无法恢复。"
                          okText="确认删除"
                          cancelText="取消"
                          onConfirm={() => changeNote(note, true)}
                        >
                          <Button
                            type="text"
                            danger
                            icon={<Trash2 size={15} />}
                            aria-label={'删除' + note.title}
                            disabled={!!pending}
                          >
                            删除
                          </Button>
                        </Popconfirm>
                      </div>
                    ) : (
                      <div>
                        <LessonNote lessonId={note.lessonId} compact />
                        <Link
                          className="inline-link"
                          to={`/courses/${note.courseId}?lesson=${encodeURIComponent(note.lessonId)}`}
                        >
                          返回课时 <ArrowUpRight size={14} />
                        </Link>
                      </div>
                    )}
                  </div>
                </Panel>
              ))}
            </div>
            <Pagination
              hideOnSinglePage
              className="notes-pagination"
              current={page}
              total={query.data.total}
              pageSize={12}
              showSizeChanger={false}
              onChange={setPage}
            />
          </>
        ) : (
          <Panel>
            <EmptyState
              description={
                page > 1
                  ? '当前页已无笔记，请返回第一页查看。'
                  : search || courseId || pinned
                    ? '没有符合条件的私人笔记'
                    : source === 'lesson'
                      ? '还没有学习笔记，进入课时后记录第一条吧。'
                      : '这里还没有笔记。点击「新建笔记」记录你的学习思考。'
              }
            >
              {page > 1 ? (
                <Button onClick={() => setPage(1)}>返回第一页</Button>
              ) : access.lessons && source !== 'standalone' ? (
                <RouteButton to="/courses">查看我的课程</RouteButton>
              ) : null}
            </EmptyState>
          </Panel>
        )}
      </QueryState>
      {access.records && <AcademicRecords notes embedded />}
      {reading && <NoteReader id={reading} scope={view} onClose={closeReader} />}
      {editor && (
        <StandaloneEditor
          key={editor.id || 'new'}
          id={editor.id}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            message.success('独立笔记已保存');
            void refresh();
          }}
        />
      )}
    </div>
  );
}
