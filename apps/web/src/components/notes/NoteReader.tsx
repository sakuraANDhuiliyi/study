import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect } from 'react';
import { Modal } from 'antd';
import { api, date } from '../../api';
import { QueryState } from '../shared';
import { NoteMarkdown } from './Markdown';
import type { StandaloneNote } from './types';
import { NoteDownload } from './NoteDownloads';

export function NoteReader({ id, scope, onClose }: { id: string; scope: string; onClose: () => void }) {
  useLayoutEffect(() => {
    // The first keystroke can arrive before the modal's focus trap is active.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [onClose]);
  const query = useQuery({
    queryKey: ['standalone-reader', scope, id],
    queryFn: ({ signal }) => api<StandaloneNote>('/notes/standalone/' + encodeURIComponent(id), { signal }),
    gcTime: 0,
    retry: false,
  });
  return (
    <Modal
      open
      title={query.data?.title || '查看笔记全文'}
      width={740}
      onCancel={onClose}
      focusTriggerAfterClose={false}
      footer={query.data ? <NoteDownload id={id} /> : null}
      className="note-reader-dialog"
    >
      <QueryState query={query}>
        {query.data && (
          <>
            <p className="note-reader-metadata">
              {[query.data.category, '更新于 ' + date(query.data.updatedAt)].filter(Boolean).join(' · ')}
            </p>
            <NoteMarkdown body={query.data.body} />
          </>
        )}
      </QueryState>
    </Modal>
  );
}
