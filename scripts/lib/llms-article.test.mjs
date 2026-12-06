import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickArticleFromLlmsTxt } from './llms-article.mjs';

test('取第一個 .md 網址，推出 md 與 HTML 路徑', () => {
  const text = [
    '# 站名',
    '- [第一篇](https://frankchen.tw/first-post/)：摘要（[Markdown](https://frankchen.tw/first-post.md)）',
    '- [第二篇](https://frankchen.tw/second/)：摘要（[Markdown](https://frankchen.tw/second.md)）',
  ].join('\n');
  assert.deepEqual(pickArticleFromLlmsTxt(text), {
    mdPath: '/first-post.md',
    htmlPath: '/first-post/',
  });
});

test('全形右括號不會被吃進網址', () => {
  const text = '見（https://frankchen.tw/a-post.md）';
  assert.deepEqual(pickArticleFromLlmsTxt(text), { mdPath: '/a-post.md', htmlPath: '/a-post/' });
});

test('沒有任何 .md 網址時回傳 error', () => {
  assert.deepEqual(pickArticleFromLlmsTxt('# 空的'), { error: 'llms.txt 未宣告任何 .md 變體網址' });
});
