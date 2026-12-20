import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Grid, Input, Modal, Popconfirm, Space, Spin, Switch } from 'antd';
import { ApiError, api } from '../../api';
import { useUnsavedWarning } from '../shared';
import { MarkdownField, type EditorMode } from './MarkdownField';
import '../../notes.css';
import type { StandaloneFields, StandaloneNote } from './types';

const initial: StandaloneFields = { title: '', category: null, body: '', pinned: false };

export function StandaloneEditor({
  id,
  initialValues,
  onClose,
  onSaved,
}: {
  id?: string;
  initialValues?: Partial<StandaloneFields>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<EditorMode>('编辑');
  const wide = !!Grid.useBreakpoint().lg;
  const [form] = Form.useForm<StandaloneFields>();
  const [original, setOriginal] = useState<StandaloneNote>();
  const [latest, setLatest] = useState<StandaloneNote>();
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lifecycle = useRef<AbortController>();
  const inFlight = useRef(false);
  const path = '/notes/standalone' + (id ? '/' + encodeURIComponent(id) : '');
  useUnsavedWarning(dirty);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    if (id) {
      setLoading(true);
      setError('');
      api<StandaloneNote>(path, { signal: controller.signal })
        .then((note) => {
          if (controller.signal.aborted) return;
          setOriginal(note);
          form.setFieldsValue(note);
        })
        .catch((e: Error) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [form, id, path, attempt]);

  async function readConflict() {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted) return;
    setLatest(undefined);
    setLoading(true);
    try {
      const fresh = await api<StandaloneNote>(path, { signal });
      if (!signal.aborted) {
        setLatest(fresh);
        setError('');
      }
    } catch (e) {
      if (!signal.aborted) {
        setMissing(e instanceof ApiError && e.status === 404);
        setError((e as Error).message);
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }

  async function save(values: StandaloneFields, base = original, createCopy = false) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || inFlight.current) return;
    const fields = {
      title: values.title.trim(),
      category: values.category?.trim() || null,
      body: values.body,
      pinned: values.pinned,
    };
    const create = !id || createCopy;
    const changes = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => value !== original?.[key as keyof StandaloneFields]),
    );
    if (!create && (!base || !Object.keys(changes).length)) return onClose();
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      await api(create ? '/notes/standalone' : path, {
        method: create ? 'POST' : 'PATCH',
        body: JSON.stringify(create ? fields : { revision: base!.revision, ...changes }),
        signal,
      });
      if (!signal.aborted) onSaved();
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ApiError && e.status === 409 && !create) {
        setConflict(true);
        await readConflict();
      } else {
        setMissing(e instanceof ApiError && e.status === 404 && !create);
        setError((e as Error).message);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setSaving(false);
    }
  }

  function loadLatest() {
    if (!latest) return;
    form.setFieldsValue(latest);
    setOriginal(latest);
    setLatest(undefined);
    setConflict(false);
    setDirty(false);
    setError('');
  }

  function close() {
    if (saving) return;
    if (dirty) setDiscard(true);
    else onClose();
  }

  return (
    <>
      <Modal
        open
        title={id ? '编辑独立笔记' : '新建独立笔记'}
        width={mode === '分栏' && wide ? 1000 : 680}
        className="standalone-note-dialog"
        onCancel={close}
        maskClosable={false}
        footer={null}
      >
        <Form
          form={form}
          className="standalone-note-form"
          layout="vertical"
          initialValues={{ ...initial, ...initialValues }}
          onValuesChange={() => setDirty(true)}
          onFinish={(values) => save(values)}
        >
          {(conflict || error) && (
            <Alert
              className="note-alert"
              type={conflict ? 'warning' : 'error'}
              showIcon
              message={conflict ? '笔记版本冲突，当前输入已保留' : error}
              description={conflict ? error || '这条笔记已在其他页面修改，请核对最新版本。' : undefined}
              action={
                !original && id ? (
                  <Button size="small" onClick={() => setAttempt((n) => n + 1)}>
                    重试读取
                  </Button>
                ) : undefined
              }
            />
          )}
          {conflict && latest && (
            <div className="standalone-note-conflict">
              <details>
                <summary>查看最新版本</summary>
                <strong>{latest.title}</strong>
                {latest.category && <p>{latest.category}</p>}
                <p className="standalone-latest-body">{latest.body}</p>
                <small>
                  {latest.pinned ? '已置顶' : '未置顶'} · 版本 {latest.revision}
                </small>
              </details>
              <Space wrap>
                <Popconfirm
                  title="用最新版本替换当前输入？"
                  okText="载入最新"
                  cancelText="继续编辑"
                  onConfirm={loadLatest}
                >
                  <Button size="small">载入最新版本</Button>
                </Popconfirm>
                <Popconfirm
                  title="将你修改的字段保存到最新版本？"
                  okText="保存我的修改"
                  cancelText="取消"
                  onConfirm={() =>
                    form
                      .validateFields()
                      .then((values) => save(values, latest))
                      .catch(() => {})
                  }
                >
                  <Button size="small" disabled={saving}>
                    保留我的输入并重新保存
                  </Button>
                </Popconfirm>
              </Space>
            </div>
          )}
          {conflict && !latest && !loading && !missing && (
            <Button onClick={readConflict}>重试读取最新版本</Button>
          )}
          {loading && (
            <div className="note-loading">
              <Spin />
              正在读取笔记…
            </div>
          )}
          {(!id || original) && (
            <>
              <Form.Item
                name="title"
                label="笔记标题"
                rules={[{ required: true, whitespace: true, message: '请填写笔记标题' }]}
              >
                <Input placeholder="给笔记起个标题" maxLength={120} disabled={saving} />
              </Form.Item>
              <Form.Item name="category" label="分类（可选）">
                <Input placeholder="例如：期末复习" maxLength={60} disabled={saving} />
              </Form.Item>
              <Form.Item
                name="body"
                label="笔记内容"
                rules={[{ required: true, whitespace: true, message: '请填写笔记内容' }]}
              >
                <MarkdownField mode={mode} wide={wide} onModeChange={setMode} disabled={saving} />
              </Form.Item>
              <div className="standalone-note-footer">
                <Form.Item name="pinned" label="置顶这条笔记" valuePropName="checked">
                  <Switch disabled={saving} />
                </Form.Item>
                <Space wrap>
                  <Button onClick={close} disabled={saving}>
                    取消
                  </Button>
                  {missing ? (
                    <Button
                      type="primary"
                      loading={saving}
                      onClick={() =>
                        form
                          .validateFields()
                          .then((values) => save(values, undefined, true))
                          .catch(() => {})
                      }
                    >
                      另存为新笔记
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      htmlType="submit"
                      loading={saving}
                      disabled={conflict || (!!id && !dirty)}
                    >
                      保存笔记
                    </Button>
                  )}
                </Space>
              </div>
            </>
          )}
        </Form>
      </Modal>
      <Modal
        open={discard}
        title="放弃未保存的修改？"
        okText="放弃修改"
        cancelText="继续编辑"
        onOk={onClose}
        onCancel={() => setDiscard(false)}
      >
        <p>当前输入还没有保存。</p>
      </Modal>
    </>
  );
}
