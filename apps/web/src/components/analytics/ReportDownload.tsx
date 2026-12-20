import { useLayoutEffect, useRef, useState } from 'react';
import { App, Button } from 'antd';
import { Download } from 'lucide-react';
import { getCsrf } from '../../api';

/** Keyed to the current account, role and filters so late responses cannot download an old scope. */
export function ReportDownload({
  filters,
  disabled,
  describedBy,
}: {
  filters: string;
  disabled: boolean;
  describedBy?: string;
}) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);

  async function download() {
    if (disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const session = getCsrf();
    const active = () => !controller.signal.aborted && session === getCsrf();
    setBusy(true);
    try {
      const params = new URLSearchParams(filters);
      params.set('format', 'report');
      const response = await fetch(`/api/analytics/export?${params}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!active()) return;
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (response.status === 401 && active()) window.dispatchEvent(new Event('auth-expired'));
        throw new Error(body.error?.message || body.message || '导出失败，请重试');
      }
      if (!/^text\/csv(?:;|$)/i.test(response.headers.get('content-type') || ''))
        throw new Error('导出失败，服务未返回 CSV 文件');
      const blob = await response.blob();
      if (!active()) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      try {
        link.href = url;
        link.download = 'learning-analysis.csv';
        document.body.append(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      if (active()) message.error(error instanceof Error ? error.message : '导出失败，请重试');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <Button
      aria-describedby={describedBy}
      loading={busy}
      disabled={disabled}
      icon={<Download size={15} />}
      onClick={download}
    >
      导出 CSV
    </Button>
  );
}
