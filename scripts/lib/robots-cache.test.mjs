import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMaxAge, classifyRobotsMismatch } from './robots-cache.mjs';

test('parseMaxAge 取出 max-age，沒有時回傳 null', () => {
  assert.equal(parseMaxAge('public, max-age=3600'), 3600);
  assert.equal(parseMaxAge('max-age=600, must-revalidate'), 600);
  assert.equal(parseMaxAge('public, s-maxage=60'), null);
  assert.equal(parseMaxAge(null), null);
});

test('來源端一致、Age 未超過 max-age → 邊緣快取未過期', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: 3235, maxAge: 3600 }), 'edge-stale');
});

test('來源端一致但 Age 已超過 max-age → 該過期沒過期', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: 37386, maxAge: 3600 }), 'stale-overdue');
});

test('來源端一致但回應沒有 max-age → 無從判斷何時過期，視為該過期沒過期', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: 100, maxAge: null }), 'stale-overdue');
});

test('來源端一致、Age 恰等於 max-age → 仍算邊緣快取未過期（超過才算過期）', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: 3600, maxAge: 3600 }), 'edge-stale');
});

test('來源端一致但 Age 不是數字（標頭解析失敗）→ 不當成快取副本，判漂移', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: NaN, maxAge: 3600 }), 'drift');
});

test('來源端也不一致 → 真的漂移', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: false, age: 100, maxAge: 3600 }), 'drift');
});

test('Age 為 0（不是快取副本）卻不一致 → 真的漂移', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: 0, maxAge: 3600 }), 'drift');
});
