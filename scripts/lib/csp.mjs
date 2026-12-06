/**
 * CSP 的期望值與比對邏輯。
 * verify-headers.mjs 拿它比對正式站，csp.test.mjs 拿它比對 public/_headers。
 */

// 期望值直接對照 public/_headers。改那個檔時請同步改這裡——
// 刻意不從 _headers 自動解析：那樣兩邊會一起錯，就失去對照的意義了。
export const EXPECTED_CSP_DIRECTIVES = [
  "default-src 'self'",
  // Cloudflare Web Analytics 的 beacon 與回報端點：邊緣注入的第三方資源，
  // 不在 repo 裡，只看原始碼會漏掉（2026-07-23 實測 CSP 違規才發現）。
  //
  // AdSense 那一長串來源與 script-src 的 'unsafe-inline'：為什麼要讓步、付出了什麼、
  // 未來怎麼收回，全寫在 public/_headers 的 CSP 註解區（docs/specs/monetization.md D5），
  // 這裡不重述。但這支腳本的職責要分清楚：它比對的是「線上實際值 == _headers 的意圖」，
  // 不是「CSP 夠不夠嚴」。所以 _headers 一放寬，這裡就必須跟著放寬——否則報出來的
  // 不是 zone 層竄改，而是本檔自己的漂移（2026-08-07 的每日檢查就這樣紅了一次，
  // 訊息還寫著「可能是 zone 層規則注入」，實際注入者是我們自己的 hotfix）。
  // GA4 帶進來的三個來源（www.googletagmanager.com / stats.g.doubleclick.net /
  // analytics.google.com）都只服務次要請求——主要測量走閘道的第一方路徑，'self' 已涵蓋。
  // 補的理由與刻意不補 ga-audiences 的取捨同樣寫在 public/_headers 的 CSP 註解區。
  "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://partner.googleadservices.com https://adservice.google.com https://www.googletagservices.com https://fundingchoicesmessages.google.com https://ep2.adtrafficquality.google https://www.googletagmanager.com",
  "connect-src 'self' https://cloudflareinsights.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://fundingchoicesmessages.google.com https://ep1.adtrafficquality.google https://stats.g.doubleclick.net https://analytics.google.com",
  // frame-src 是 AdSense 例外帶進來的新指令（廣告與同意橫幅都跑在 iframe 裡）。
  // 沒有 'self'：本站自己不嵌任何同源 iframe。
  "frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://www.google.com https://fundingchoicesmessages.google.com https://ep2.adtrafficquality.google",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://googleads.g.doubleclick.net https://www.google.com https://ep1.adtrafficquality.google",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  'upgrade-insecure-requests',
];

/**
 * 把 CSP 值解析成 `指令名 -> 來源集合`。
 *
 * 為什麼不能用 `value.includes('script-src ...')` 那種整串比對：
 *   (a) 來源順序改變（語意完全相同）會誤報失敗；
 *   (b) 更嚴重——zone 層若偷偷多塞一個來源，例如
 *       `script-src 'self' https://static.cloudflareinsights.com https://evil.example`，
 *       includes 仍然為真，完全偵測不到。而這支腳本存在的唯一理由就是偵測
 *       zone 層的靜默竄改，漏掉「多出來的來源」等於漏掉最該抓的那種攻擊。
 * 改成集合比對後，順序無關、多一個少一個都會報。
 *
 * 來源一律轉小寫：CSP 的關鍵字（'self' / 'none'）與主機名稱都是大小寫不敏感的，
 * 不正規化會把 'SELF' 誤判成多出來的來源。
 */
export function parseCsp(value) {
  const directives = new Map();
  const duplicated = [];
  for (const part of value.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const name = tokens[0].toLowerCase();
    // CSP 規格：同一指令重複出現時，後面的會被忽略，只有第一次出現的生效。
    // 這裡照規格取第一個，同時把重複的記下來另外報——重複本身就代表有人（或
    // 某條 zone 規則）在串接 CSP，即使結果無害也該被看見。
    if (directives.has(name)) {
      duplicated.push(name);
      continue;
    }
    directives.set(name, new Set(tokens.slice(1).map((s) => s.toLowerCase())));
  }
  return { directives, duplicated };
}

/**
 * 比對兩份 CSP，回傳問題清單（空陣列＝一致）。
 * 集合比對：順序無關，多一個來源、少一個來源、多一個指令都會報（理由見 parseCsp）。
 */
export function diffCsp(expectedValue, actualValue) {
  const expected = parseCsp(expectedValue).directives;
  const { directives: actual, duplicated } = parseCsp(actualValue);
  const problems = [];

  for (const [name, expectedSources] of expected) {
    const actualSources = actual.get(name);
    if (!actualSources) {
      problems.push(`缺少指令 ${name}`);
      continue;
    }
    const missing = [...expectedSources].filter((s) => !actualSources.has(s));
    const extra = [...actualSources].filter((s) => !expectedSources.has(s));
    if (missing.length) problems.push(`${name} 缺少來源：${missing.join(' ')}`);
    if (extra.length) {
      problems.push(`${name} 多出未預期來源：${extra.join(' ')}（可能是 zone 層規則注入）`);
    }
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) {
      problems.push(`多出未預期的指令 ${name}（可能是 zone 層規則注入）`);
    }
  }
  if (duplicated.length) {
    problems.push(`指令重複出現（規格上後者會被忽略）：${[...new Set(duplicated)].join(' ')}`);
  }
  return problems;
}

/**
 * 從 public/_headers 的內文取出 enforcing CSP 的值（不含 Report-Only）。找不到回傳 null。
 * 全檔只有 /* 規則設 CSP；若哪天出現第二條，回傳第一條。
 */
export function readEnforcedCsp(headersText) {
  const m = headersText.match(/^[ \t]+Content-Security-Policy:[ \t]*(.+)$/m);
  return m ? m[1].trim() : null;
}
