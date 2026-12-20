import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth';
import { Alert, Button } from 'antd';
import { Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, getCsrf, queryString } from '../../api';
import { StandaloneEditor } from '../../components/notes/StandaloneEditor';
import { downloadMarkdown } from '../../components/notes/markdown-export';
import { mistakeBookMarkdown, mistakeNoteDraft, type MistakeMaterial } from './mistake-markdown';
import type { StandaloneFields } from '../../components/notes/types';

export function useMistakeNotes(active: boolean, courseId: string | undefined, total: number) {
  const { user } = useAuth();
  const client = useQueryClient();
  const scope = [user?.organizationId, user?.id, user?.role].join(':');
  const request = useRef<AbortController>();
  const [pending, setPending] = useState<string>();
  const [draft, setDraft] = useState<StandaloneFields>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(undefined);
    setPending(undefined);
    setError('');
    setSaved(false);
    return () => {
      request.current?.abort();
      request.current = undefined;
    };
  }, [active, courseId]);

  async function prepare(id?: string) {
    if (!active || request.current) return;
    const controller = new AbortController();
    const token = getCsrf();
    request.current = controller;
    setPending(id || 'export');
    setError('');
    setSaved(false);
    try {
      const { items } = await api<{ items: MistakeMaterial[] }>(
        '/mistakes/material?' + queryString({ courseId, recordId: id }),
        { signal: controller.signal },
      );
      if (controller.signal.aborted || token !== getCsrf()) return;
      if (!items.length) {
        setError('当前筛选范围内没有可整理的错题。');
      } else if (id) {
        setDraft(mistakeNoteDraft(items[0]));
      } else {
        downloadMarkdown('我的错题本.md', mistakeBookMarkdown(items));
      }
    } catch (e) {
      if (!controller.signal.aborted && token === getCsrf()) setError((e as Error).message);
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        setPending(undefined);
      }
    }
  }

  return {
    saveButton: (id: string) =>
      active && (
        <Button
          type="link"
          disabled={!!pending && pending !== id}
          loading={pending === id}
          onClick={() => void prepare(id)}
        >
          转存为笔记
        </Button>
      ),
    exportButton: active && (
      <Button
        icon={<Download size={16} />}
        disabled={!total || (!!pending && pending !== 'export')}
        loading={pending === 'export'}
        onClick={() => void prepare()}
      >
        导出错题 Markdown
      </Button>
    ),
    feedback: active && (
      <>
        {error && <Alert type="error" showIcon message={error} />}
        {saved && (
          <Alert
            type="success"
            showIcon
            message="错题已保存到独立笔记"
            action={<Link to="/notes">前往我的笔记</Link>}
          />
        )}
        {draft && (
          <StandaloneEditor
            initialValues={draft}
            onClose={() => setDraft(undefined)}
            onSaved={() => {
              void client.invalidateQueries({
                predicate: (q) => q.queryKey[1] === scope && String(q.queryKey[0]).startsWith('/notes?'),
              });
              setDraft(undefined);
              setSaved(true);
            }}
          />
        )}
      </>
    ),
  };
}
