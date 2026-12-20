import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JobsTable, jobTimestamp, type JobRecord } from '../apps/web/src/components/admin/JobsTable';

test('任务卡片与表格共用列标题，保留零次、历史状态和转义后的错误文本', () => {
  const row: JobRecord = {
    id: 'historical',
    kind: 'LEGACY_EXPORT',
    status: 'PAUSED',
    organizationId: 'org-a',
    organizationName: '历史机构',
    attempts: 0,
    runAt: '2026-09-01T20:00:00Z',
    createdAt: 'invalid',
    lastError: '<b>上次尝试失败</b>',
  };
  const html = renderToStaticMarkup(
    createElement(JobsTable, { records: [row], page: 1, total: 1, onPage() {} }),
  );
  for (const caption of [
    '所属机构',
    '任务类型',
    '状态',
    '尝试次数',
    '计划运行时间（北京时间）',
    '创建时间（北京时间）',
    '最近错误',
  ]) {
    assert.ok(html.includes(`data-label="${caption}"`));
  }
  for (const text of [
    'PAUSED',
    '历史机构',
    'org-a',
    'LEGACY_EXPORT',
    '&lt;b&gt;上次尝试失败&lt;/b&gt;',
    '>0</td>',
  ]) {
    assert.ok(html.includes(text), text);
  }
  assert.equal(jobTimestamp(row.runAt), '2026/09/02 04:00:00');
  assert.equal(jobTimestamp(row.createdAt), '—');
});
