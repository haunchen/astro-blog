import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POST_CATEGORIES, checkPostFrontmatter } from './post-frontmatter.mjs';

const POST = 'src/content/posts/sample/index.md';
const COVER = 'src/content/posts/sample/images/cover.webp';
const exists = (p) => p === COVER;

function valid(overrides = {}) {
  return {
    title: '標題',
    description: '說'.repeat(130),
    date: new Date('2026-12-01'),
    category: 'n8n',
    cover: './images/cover.webp',
    ...overrides,
  };
}

test('合格的 frontmatter 回傳空陣列', () => {
  assert.deepEqual(checkPostFrontmatter(valid(), POST, exists), []);
});

test('category 不在允許清單時報錯並列出允許值', () => {
  const reasons = checkPostFrontmatter(valid({ category: 'foo' }), POST, exists);
  assert.equal(reasons.length, 1);
  assert.match(reasons[0], /category「foo」不在允許清單/);
  assert.match(reasons[0], /n8n, ai, devops, flutter, hardware, tools/);
});

test('category 有值但不是字串時報必須是字串', () => {
  assert.deepEqual(checkPostFrontmatter(valid({ category: ['n8n'] }), POST, exists), ['category 必須是字串']);
});

test('cover 有值但不是字串時報必須是字串', () => {
  assert.deepEqual(checkPostFrontmatter(valid({ cover: 123 }), POST, exists), ['cover 必須是字串']);
});

test('缺 cover 時報缺少', () => {
  const data = valid();
  delete data.cover;
  assert.deepEqual(checkPostFrontmatter(data, POST, exists), ['缺少 cover']);
});

test('cover 指向不存在的檔案時報錯，路徑以文章所在目錄解析', () => {
  const reasons = checkPostFrontmatter(valid({ cover: './images/missing.webp' }), POST, exists);
  assert.deepEqual(reasons, ['cover 指向的檔案不存在：src/content/posts/sample/images/missing.webp']);
});

test('description 長度超出 120–160 時報錯', () => {
  const reasons = checkPostFrontmatter(valid({ description: '短' }), POST, exists);
  assert.deepEqual(reasons, ['description 長度為 1 字，須介於 120–160']);
});

test('缺必要欄位時逐一列出', () => {
  const reasons = checkPostFrontmatter({ cover: './images/cover.webp' }, POST, exists);
  assert.deepEqual(reasons, ['缺少 title', '缺少 description', '缺少 date', '缺少 category']);
});

test('POST_CATEGORIES 與 src/content.config.ts 的 category enum 一致', () => {
  const src = readFileSync(new URL('../../src/content.config.ts', import.meta.url), 'utf8');
  const m = src.match(/category:\s*z\.enum\(\[([^\]]*)\]\)/);
  assert.ok(m, '在 content.config.ts 找不到 category: z.enum([...])');
  const slugs = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.deepEqual(slugs, POST_CATEGORIES);
});
