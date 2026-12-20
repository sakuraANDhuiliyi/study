import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readingPosition } from '../apps/web/src/components/course-reading';

const a = { id: 'l1' };
const b = { id: 'l2' };
const c = { id: 'l3' };
const chapters = [{ lessons: [a, b] }, { lessons: [] }, { lessons: [c] }];

test('连续学习沿接口章节与课时顺序移动，跨过空章节，首末节没有越界目标', () => {
  assert.deepEqual(readingPosition(chapters, null), {
    current: a,
    previous: undefined,
    next: b,
    number: 1,
    total: 3,
  });
  assert.deepEqual(readingPosition(chapters, b.id), {
    current: b,
    previous: a,
    next: c,
    number: 2,
    total: 3,
  });
  assert.deepEqual(readingPosition(chapters, c.id), {
    current: c,
    previous: b,
    next: undefined,
    number: 3,
    total: 3,
  });
});

test('空目录、单课时及不在授权目录中的深链接均不指向其他课时', () => {
  for (const [input, requested, total] of [
    [[], null, 0],
    [chapters, 'unavailable', 3],
  ] as const) {
    assert.deepEqual(readingPosition(input, requested), {
      current: undefined,
      previous: undefined,
      next: undefined,
      number: 0,
      total,
    });
  }
  assert.deepEqual(readingPosition([{ lessons: [a] }], a.id), {
    current: a,
    previous: undefined,
    next: undefined,
    number: 1,
    total: 1,
  });
});
