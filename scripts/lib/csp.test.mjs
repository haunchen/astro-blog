import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EXPECTED_CSP_DIRECTIVES,
  INLINE_SCRIPT_HASHES,
  parseCsp,
  diffCsp,
  readEnforcedCsp,
  inlineScriptHashes,
  diffInlineScriptHashes,
  missingRawTokens,
} from './csp.mjs';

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

test("diffCsp：hash 來源大小寫敏感，'sha256-AbC=' 與 'sha256-abc=' 是不同的來源", () => {
  assert.deepEqual(diffCsp("script-src 'sha256-AbC='", "script-src 'sha256-abc='"), [
    "script-src 缺少來源：'sha256-AbC='",
    "script-src 多出未預期來源：'sha256-abc='（可能是 zone 層規則注入）",
  ]);
});

test('diffCsp：實際值多出期望沒有的指令會報', () => {
  assert.deepEqual(diffCsp("default-src 'self'", "default-src 'self'; report-uri https://evil.example"), [
    '多出未預期的指令 report-uri（可能是 zone 層規則注入）',
  ]);
});

test('diffCsp：同一指令在實際值出現兩次會報重複', () => {
  assert.deepEqual(diffCsp("default-src 'self'", "default-src 'self'; default-src 'none'"), [
    '指令重複出現（規格上後者會被忽略）：default-src',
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

test('inlineScriptHashes：只算可執行的內聯 script，略過有 src 與 JSON-LD 的', () => {
  const html = [
    '<script>alert(1)</script>',
    '<script src="/a.js"></script>',
    '<script type="application/ld+json">{"a":1}</script>',
    '<SCRIPT type="module">alert(1)</SCRIPT>',
    '<script data-src="x">alert(1)</script>',
  ].join('');
  const h = "'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='";
  assert.deepEqual(inlineScriptHashes(html), [h, h, h]);
});

test('inlineScriptHashes：內容含 CRLF 時，hash 與 LF 版相同（HTML 解析會先正規化換行）', () => {
  assert.deepEqual(inlineScriptHashes('<script>a\r\nb</script>'), inlineScriptHashes('<script>a\nb</script>'));
});

test('diffInlineScriptHashes：一致時沒有問題', () => {
  assert.deepEqual(diffInlineScriptHashes(["'sha256-a'", "'sha256-b'"], ["'sha256-b'", "'sha256-a'"]), []);
});

test('diffInlineScriptHashes：頁面多出、清單多出都會報', () => {
  assert.deepEqual(diffInlineScriptHashes(["'sha256-a'"], ["'sha256-x'"]), [
    "有內聯 script 不在 CSP 放行清單（瀏覽器會擋下）：'sha256-x'",
    "CSP 放行的 hash 在頁面上找不到：'sha256-a'",
  ]);
});

test('diffInlineScriptHashes：一段都沒抓到不能算通過', () => {
  const problems = diffInlineScriptHashes([], []);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /一段內聯 script 都沒有/);
});

test('missingRawTokens：大小寫不同視為缺少', () => {
  assert.deepEqual(
    missingRawTokens("script-src 'self' 'sha256-abc='; img-src 'self'", ["'sha256-abc='", "'sha256-ABC='"]),
    ["'sha256-ABC='"],
  );
});

test('public/_headers 的 enforcing CSP 逐字含 INLINE_SCRIPT_HASHES', () => {
  const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  const actual = readEnforcedCsp(headers);
  assert.ok(actual, 'public/_headers 找不到 Content-Security-Policy');
  assert.deepEqual(missingRawTokens(actual, INLINE_SCRIPT_HASHES), []);
});
