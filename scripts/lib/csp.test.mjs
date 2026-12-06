import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTED_CSP_DIRECTIVES, parseCsp, diffCsp, readEnforcedCsp } from './csp.mjs';

test('parseCsp：來源轉小寫、重複指令只取第一個並記下', () => {
  const { directives, duplicated } = parseCsp("script-src 'SELF' https://a.example; script-src https://b.example");
  assert.deepEqual([...directives.get('script-src')], ["'self'", 'https://a.example']);
  assert.deepEqual(duplicated, ['script-src']);
});

test('diffCsp：來源順序不同視為相同', () => {
  assert.deepEqual(diffCsp("script-src 'self' https://a.example", "script-src https://a.example 'self'"), []);
});

test('diffCsp：多出的來源與缺少的指令都會報', () => {
  const problems = diffCsp(
    "default-src 'self'; script-src 'self'",
    "script-src 'self' https://evil.example",
  );
  assert.deepEqual(problems, [
    '缺少指令 default-src',
    'script-src 多出未預期來源：https://evil.example（可能是 zone 層規則注入）',
  ]);
});

test('readEnforcedCsp：只讀 enforcing 那行，不會誤抓 Report-Only', () => {
  const text = [
    '/*',
    "  Content-Security-Policy-Report-Only: default-src 'none'",
    "  Content-Security-Policy: default-src 'self'",
  ].join('\n');
  assert.equal(readEnforcedCsp(text), "default-src 'self'");
  assert.equal(readEnforcedCsp("/*\n  Content-Security-Policy-Report-Only: default-src 'none'"), null);
});

// verify-headers 拿 EXPECTED_CSP_DIRECTIVES 比對線上，但那支只在每日排程跑；
// 這條讓「改了 _headers 卻忘了改期望值」（或反過來）在 PR 的 npm test 就紅。
// 兩份仍各自手寫：這裡斷言的是兩份手寫來源沒有分岔，不是由 _headers 推導期望值。
test('public/_headers 的 enforcing CSP 與 EXPECTED_CSP_DIRECTIVES 一致', () => {
  const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  const actual = readEnforcedCsp(headers);
  assert.ok(actual, 'public/_headers 找不到 Content-Security-Policy');
  assert.deepEqual(diffCsp(EXPECTED_CSP_DIRECTIVES.join('; '), actual), []);
});
