import { useEffect, useRef, useState } from 'react';
import { App, Button } from 'antd';
import { Download } from 'lucide-react';
import { api, getCsrf } from '../../api';
import {
  downloadMarkdown,
  markdownFilename,
  notebookMarkdown,
  noteMarkdown,
  type ExportNote,
} from './markdown-export';
import type { NoteSource, StandaloneNote } from './types';

type Filters = { source: NoteSource; courseId?: string; search?: string; pinned?: string };

export function NoteDownload(props: { id: string } | { filters: Filters; total?: number }) {
  const single = 'id' in props;
  const reason = single
    ? ''
    : props.total === undefined
      ? '正在读取筛选结果'
      : props.total === 0
        ? '当前筛选无笔记可导出'
        : props.total > 100
          ? '每次最多导出 100 条，请缩小筛选范围'
          : '';
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>();
  const { message } = App.useApp();
  useEffect(() => () => request.current?.abort(), []);

  async function download() {
    if (reason || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const csrf = getCsrf();
    const current = () => !controller.signal.aborted && csrf === getCsrf();
    setBusy(true);
    try {
      if (single) {
        const note = await api<StandaloneNote>('/notes/standalone/' + encodeURIComponent(props.id), {
          signal: controller.signal,
        });
        if (current()) downloadMarkdown(markdownFilename(note.title), noteMarkdown(note));
      } else {
        const { items } = await api<{ items: ExportNote[] }>('/notes/export', {
          method: 'POST',
          body: JSON.stringify(props.filters),
          signal: controller.signal,
        });
        if (!current()) return;
        if (!items.length) return void message.info('当前筛选无笔记可导出');
        downloadMarkdown('我的学习笔记.md', notebookMarkdown(items));
      }
    } catch (error) {
      if (current()) message.error((error as Error).message);
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="note-download">
      <Button
        icon={<Download size={15} />}
        type={single ? 'text' : 'default'}
        onClick={download}
        loading={busy}
        disabled={!!reason}
        title={reason || undefined}
      >
        {single ? '导出 .md' : '导出筛选笔记'}
      </Button>
      {!single && (props.total === 0 || (props.total ?? 0) > 100) && (
        <small className="note-export-hint">{reason}</small>
      )}
    </div>
  );
}
