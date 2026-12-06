# Open issue 盤點後的修補 Implementation Plan

Goal: 把 2026-12-06 盤點判定「真的要修」的項目一次修完、掛同一個 PR：pre-commit 驗分類與封面（#64）、三份 llms.txt 取文章路徑的重複程式碼抽成共用（#47）、`_headers` 與 `verify-headers` 的 CSP 期望值在 PR CI 比對（#72）、`verify-robots` 失敗分類（#37）、舊 WP 網址補一條 301（#74 個案一）、關掉 Cloudflare JS Detections 後收回 `script-src 'unsafe-inline'` 並更正 Bot Fight 的過時文字（#70、#37）。

Done when: `npm test` 全綠且包含新增的四個測試檔；`npm run build && npm run verify:seo` 全過；`public/_headers` 的 enforcing CSP 的 `script-src` 不含 `'unsafe-inline'`、改含兩個 sha256、檔內不再有 `Content-Security-Policy-Report-Only`；`grep -rn "resolveArticlePath\|resolveMarkdownPath" scripts/` 無輸出；`grep -rn "Bot Fight 模式的 JS Detections" scripts/ public/` 無輸出；合併部署後 `npm run verify:headers` 全過（含「內聯 script 與 CSP 放行的 hash 一致」為 PASS；ETag 那條維持「已知例外」）。

Architecture: 每個修補各自抽出一支 `scripts/lib/` 純函式模組並補單元測試，CLI／hook 只負責 I/O。CSP 期望值從 `verify-headers.mjs` 移到 `scripts/lib/csp.mjs`，一條單元測試讀 `public/_headers` 比對它，靠 `seo-pr.yml` 已有的 `npm test` 在 PR 上執行，不改 workflow。收緊 CSP 放在最後，前面有一道正式站閘門（Task 6）。

Tech Stack: Node ESM、`node --test`、gray-matter、bash（`.githooks/pre-commit`）、Cloudflare Pages `_headers`／`_redirects`。

Context: `CONTEXT.md`

範圍說明：
- 盤點時列的「#64 `modifiedTime` 補 `.toISOString()`」不做。`src/layouts/BaseLayout.astro:23` 的 `article.modifiedTime` 型別是 `Date`，`:216` 已經自己呼叫 `.toISOString()`，產出也驗過是 ISO 字串，兩邊沒有不一致。
- 收回 `'unsafe-inline'` 偏離了 `docs/plans/2026-08-04-adsense-placement.md` 檔尾「三次抽查、間隔一週」的原訂驗收條件，這是使用者的決定。風險：某種沒抽查到的廣告素材若用內聯腳本，會被 CSP 擋下、版位空白，不會報錯。因應：Task 6 在 JS Detections 關閉後做一次抽查，Task 8 把偏離和回退方法寫進 spec。回退只要 revert Task 7 的 commit。
- Cloudflare JS Detections 的 API 呼叫由主對話在 plan 之外執行（需要使用者的 token），不在任何 task 裡。2026-12-06 已關閉；API 要用 `PUT` 帶完整設定，`PATCH` 對 API token 回 10405。
- Task 6 閘門的實測結果改變了 Task 7、8 的做法：關掉 JS Detections 後，嚴格版 CSP 下仍有兩則內聯違規，來源是 Cloudflare Google 代碼閘道注入的兩段 GA4 script（只對瀏覽器 UA 注入，內容在不同頁面、請求與 Chrome／Firefox／iOS Safari UA 下都相同）。使用者決定以 sha256 放行這兩段，並讓 `verify-headers` 每天以瀏覽器 UA 重算 hash 比對。代價：Google 改了那兩段內容時 GA4 可能停止收資料，直到日檢紅燈、更新 hash 為止。另外 HTML 的 ETag 在關掉 JS Detections 後仍沒有回來（與 pages.dev 的差異剩閘道的兩段內聯 script 與 `/.webmcp/bridge.js` 的 script 標籤，哪個造成的沒有拆開驗），使用者決定 ETag 維持「已知例外」。

## Global Constraints

- 專案是 ESM（`package.json` 的 `"type": "module"`），新檔一律 `.mjs`、`import`／`export`。
- 測試跑法：`npm test`（`node --test "scripts/lib/*.test.mjs"`），新測試檔必須放在 `scripts/lib/` 且檔名以 `.test.mjs` 結尾，否則不會被收進去。
- 註解與訊息用正體中文（台灣用語）。不寫沿革註記（「本次新增」「原為 X」「已改正」）；日期只在它本身是事件內容時寫。
- `.githooks/pre-commit` 裡的 JS 包在 bash 單引號字串內：JS 程式碼裡不能出現 `'`，字串一律用 `"` 或反引號。
- `verify-*` 腳本預設打正式站 `https://frankchen.tw`，第一個參數可換來源。
- 線上驗證腳本之間刻意不共用「判定」邏輯（一支寫壞不該讓另一支一起瞎掉），只共用「取受測路徑」與「期望值」這類資料來源。
- Commit 訊息格式沿用 repo 慣例：`fix(範圍): 中文說明（#issue）`。

---

### Task 1: pre-commit 驗分類清單與封面檔案

Files:
- Create: `scripts/lib/post-frontmatter.mjs`
- Test: `scripts/lib/post-frontmatter.test.mjs`
- Modify: `.githooks/pre-commit`

Interfaces:
- Produces: `POST_CATEGORIES: string[]`；`checkPostFrontmatter(data: object, postFile: string, fileExists: (repoPath: string) => boolean): string[]`（回傳問題清單，空陣列＝通過；`postFile` 與傳給 `fileExists` 的路徑都是 repo 相對的 POSIX 路徑）

Done when: `node --test scripts/lib/post-frontmatter.test.mjs` 全過；在任一篇文章把 `category` 暫改成 `foo` 並 `git add` 後跑 `bash .githooks/pre-commit`，輸出含「category「foo」不在允許清單」且 exit 1；還原後再跑 exit 0。

Step 1: 寫失敗的測試

`scripts/lib/post-frontmatter.test.mjs`：

```js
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
```

Step 2: 跑測試確認失敗

Run: `node --test scripts/lib/post-frontmatter.test.mjs`
Expected: FAIL（`Cannot find module ... post-frontmatter.mjs`）

Step 3: 寫實作

`scripts/lib/post-frontmatter.mjs`：

```js
import path from 'node:path';

/**
 * 文章分類的允許值。Astro 端的權威是 src/content.config.ts 的 category z.enum，
 * 這裡是給 pre-commit 用的同一份清單：content.config.ts 要經過 Astro 的
 * astro:content 才載入得了，秒級的 hook 讀不到它。兩份靠
 * post-frontmatter.test.mjs 的比對綁住，改一邊沒改另一邊，npm test 會紅。
 */
export const POST_CATEGORIES = ['n8n', 'ai', 'devops', 'flutter', 'hardware', 'tools'];

const REQUIRED_FIELDS = ['title', 'description', 'date', 'category', 'cover'];

/**
 * pre-commit 的 frontmatter 秒級檢查，回傳問題清單（空陣列＝通過）。
 *
 * 目的是把 build 才會擋下的錯提前到 commit 當下：分類打錯、封面檔不存在，
 * 原本都要等 zod 與 image() 在 build 時才報。
 *
 * @param {object} data gray-matter 解析出的 frontmatter
 * @param {string} postFile 文章的 repo 相對 POSIX 路徑
 * @param {(repoPath: string) => boolean} fileExists 判斷 repo 相對路徑是否存在
 */
export function checkPostFrontmatter(data, postFile, fileExists) {
  const reasons = [];
  for (const field of REQUIRED_FIELDS) {
    const value = data[field];
    if (value === undefined || value === null || value === '') reasons.push(`缺少 ${field}`);
  }
  if (typeof data.description === 'string' && data.description !== '') {
    const len = data.description.length;
    if (len < 120 || len > 160) reasons.push(`description 長度為 ${len} 字，須介於 120–160`);
  }
  if (typeof data.category === 'string' && data.category !== '' && !POST_CATEGORIES.includes(data.category)) {
    reasons.push(`category「${data.category}」不在允許清單（${POST_CATEGORIES.join(', ')}）`);
  }
  if (typeof data.cover === 'string' && data.cover !== '') {
    const coverPath = path.posix.join(path.posix.dirname(postFile), data.cover);
    if (!fileExists(coverPath)) reasons.push(`cover 指向的檔案不存在：${coverPath}`);
  }
  return reasons;
}
```

Step 4: 跑測試確認通過

Run: `node --test scripts/lib/post-frontmatter.test.mjs`
Expected: PASS（7 tests）

Step 5: 讓 pre-commit 改用這個模組

在 `.githooks/pre-commit` 把整段 `node -e '` 到 `' -- "${FILES[@]}"`（含）換成下面這段。改用 ESM（`--input-type=module`）才能 import `scripts/lib/`；git hook 的工作目錄是 repo 根，所以相對路徑 `./scripts/lib/...` 解析得到。封面是否存在查的是 git 索引（`git cat-file -e :路徑`），跟這支 hook 驗 staged 內容的原則一致：封面檔沒 `git add` 就算沒有。

```bash
node --input-type=module -e '
import { execFileSync } from "node:child_process";
import matter from "gray-matter";
import { checkPostFrontmatter } from "./scripts/lib/post-frontmatter.mjs";

const files = process.argv.slice(1);
let failed = false;

// 查的是 git 索引而非工作目錄：commit 的是索引內容，封面檔沒 add 進去就等於不存在。
const stagedExists = (repoPath) => {
  try {
    execFileSync("git", ["cat-file", "-e", `:${repoPath}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

for (const file of files) {
  let raw;
  try {
    raw = execFileSync("git", ["show", `:${file}`], { encoding: "utf8" });
  } catch (err) {
    console.error(`[pre-commit] 無法讀取 staged 內容：${file}`);
    failed = true;
    continue;
  }

  let data;
  try {
    ({ data } = matter(raw));
  } catch (err) {
    console.error(`[pre-commit] ${file}：frontmatter 解析失敗（${err.message}）`);
    failed = true;
    continue;
  }

  const reasons = checkPostFrontmatter(data, file, stagedExists);
  if (reasons.length > 0) {
    console.error(`[pre-commit] ${file}：${reasons.join("；")}`);
    failed = true;
  }
}

if (failed) {
  console.error("");
  console.error("[pre-commit] 文章 frontmatter 檢查未通過，commit 已擋下。");
  process.exit(1);
}
' -- "${FILES[@]}"
```

同檔第 5–7 行的檔頭註解「只驗證這次要 commit 的文章：frontmatter 必要欄位與文章區塊結構」改成「只驗證這次要 commit 的文章：frontmatter 必要欄位、分類是否在允許清單、封面檔是否已 add，以及文章區塊結構」。

Step 6: 實機驗 hook

Run:
```bash
f=src/content/posts/n8n-credentials-setup-complete-guide/index.md
cp "$f" /tmp/pc-backup.md
sed -i.bak 's/^category: .*/category: foo/' "$f" && rm -f "$f.bak"
git add "$f" && bash .githooks/pre-commit; echo "exit=$?"
cp /tmp/pc-backup.md "$f" && git add "$f" && bash .githooks/pre-commit; echo "exit=$?"
git restore --staged "$f"
```
Expected: 第一次輸出含 `category「foo」不在允許清單` 與 `exit=1`；最後 `git status` 沒有那篇文章的變更。（第二次 hook 呼叫時索引已與 HEAD 相同、沒有 staged 文章，hook 直接 exit 0，只用來確認還原乾淨，不算正向驗證；正向情境由 Step 4 的單元測試涵蓋。）

註：`src/content/posts/test-markdown-rendering/index.md` 的 description 只有 46 字，現行 hook 就會擋它，這是既有狀態，本 task 不處理。

Step 7: Commit

```bash
git add scripts/lib/post-frontmatter.mjs scripts/lib/post-frontmatter.test.mjs .githooks/pre-commit
git commit -m "fix(pre-commit): 驗 category 是否在允許清單與 cover 檔案是否已 add（#64）"
```

---

### Task 2: llms.txt 取受測文章的邏輯抽成共用（negotiation、agent-ua）

Files:
- Create: `scripts/lib/llms-article.mjs`
- Test: `scripts/lib/llms-article.test.mjs`
- Modify: `scripts/verify-negotiation.mjs`（刪 `resolveArticlePath()`）
- Modify: `scripts/verify-agent-ua.mjs`（刪 `resolveArticlePath()`）
- Modify: `src/pages/llms.txt.ts`（「刻意不在這裡寫出完整範例網址」那段註解的第 2 點）

Interfaces:
- Produces: `pickArticleFromLlmsTxt(text: string): { mdPath: string, htmlPath: string } | { error: string }`；`resolveArticleFromLlmsTxt(origin: string): Promise<{ mdPath, htmlPath } | { error }>`（`origin` 不含結尾斜線）

Done when: `node --test scripts/lib/llms-article.test.mjs` 全過；`grep -n "resolveArticlePath" scripts/verify-negotiation.mjs scripts/verify-agent-ua.mjs` 無輸出；`node scripts/verify-negotiation.mjs` 與 `node scripts/verify-agent-ua.mjs` 對正式站跑完都是「全部符合預期」或與改動前相同的結果。

Step 1: 寫失敗的測試

`scripts/lib/llms-article.test.mjs`：

```js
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
```

Step 2: 跑測試確認失敗

Run: `node --test scripts/lib/llms-article.test.mjs`
Expected: FAIL（找不到模組）

Step 3: 寫實作

`scripts/lib/llms-article.mjs`：

```js
/**
 * 從線上 llms.txt 取一篇真實文章當線上驗證的受測對象。
 * verify-headers、verify-negotiation、verify-agent-ua 三支共用。
 *
 * 不寫死 slug：文章可能改名或下架，寫死遲早 404，屆時看起來像受測功能壞了，
 * 其實是檢查本身過期。從 llms.txt 取則永遠指向線上站當下真的有宣告的文章，
 * 順帶也驗了「宣告管道確實存在」。
 *
 * 取「第一個」.md 網址有前提：src/pages/llms.txt.ts 的前段刻意不寫出完整的 .md
 * 範例網址，所以第一個必然落在文章清單裡。前段若補一個 /index.md 之類的連結，
 * 這裡會推出 /index/，三支腳本會同時報假紅燈。
 *
 * 共用的只有「取哪一篇」，各腳本要驗什麼仍各寫各的：判定邏輯共用的話，一支寫壞
 * 會讓三支同時瞎掉。
 */

const MD_URL_RE = /https:\/\/[^\s)）]+\.md/;

/** 純函式：從 llms.txt 內文挑出第一個 .md 網址並推出對應的 HTML 路徑。 */
export function pickArticleFromLlmsTxt(text) {
  const match = text.match(MD_URL_RE);
  if (!match) return { error: 'llms.txt 未宣告任何 .md 變體網址' };
  let mdPath;
  try {
    mdPath = new URL(match[0]).pathname;
  } catch {
    return { error: `llms.txt 宣告的 .md 網址無法解析：${match[0]}` };
  }
  return { mdPath, htmlPath: mdPath.replace(/\.md$/, '/') };
}

/** 抓 `${origin}/llms.txt` 後交給 pickArticleFromLlmsTxt。網路錯誤一律轉成 { error }。 */
export async function resolveArticleFromLlmsTxt(origin) {
  let text;
  try {
    const res = await fetch(`${origin}/llms.txt`, { redirect: 'follow' });
    if (!res.ok) return { error: `llms.txt 請求回應 ${res.status}` };
    text = await res.text();
  } catch (err) {
    return { error: `llms.txt 請求失敗：${err.message}` };
  }
  return pickArticleFromLlmsTxt(text);
}
```

Step 4: 跑測試確認通過

Run: `node --test scripts/lib/llms-article.test.mjs`
Expected: PASS（3 tests）

Step 5: verify-negotiation 改用共用模組

`scripts/verify-negotiation.mjs`：
1. 在檔案第一行可執行程式碼（`const ORIGIN = ...` 那行）之前加：
   ```js
   import { resolveArticleFromLlmsTxt } from './lib/llms-article.mjs';
   ```
2. 刪掉 `function varyIncludesAccept(res) { ... }` 之後那整段 `/** 從線上 llms.txt 取一篇真實文章的 md 變體路徑，推回它的 HTML 網址。 ... */` 文件註解，連同緊接的 `async function resolveArticlePath() { ... }` 整個函式。
3. 把 `const article = await resolveArticlePath();` 換成：
   ```js
   // 一定要驗文章頁：S10／S11 明文要求「任一文章頁」，而文章走的是 R1 手寫的 markdown
   // 管線（spec D12），與首頁／about／category 的 R10 建置後轉換管線是不同的程式碼路徑。
   // 只驗 R10 頁面，文章那條管線協商壞了也測不出來。取哪一篇見 lib/llms-article.mjs。
   const article = await resolveArticleFromLlmsTxt(ORIGIN);
   ```

Step 6: verify-agent-ua 改用共用模組

`scripts/verify-agent-ua.mjs`：
1. 在 `const ORIGIN = ...` 那行之前加 `import { resolveArticleFromLlmsTxt } from './lib/llms-article.mjs';`
2. 刪掉 `/** 從線上 llms.txt 取一篇真實文章的 md 變體路徑，推回它的 HTML 網址。 ... */` 文件註解與緊接的 `async function resolveArticlePath() { ... }` 整個函式。
3. 把 `const article = await resolveArticlePath();` 換成 `const article = await resolveArticleFromLlmsTxt(ORIGIN);`

Step 7: 更新 llms.txt.ts 的註解

`src/pages/llms.txt.ts` 把這三行：

```ts
    // 2. verify-headers.mjs 與 verify-negotiation.mjs 都取「本檔第一個 .md 網址」當
    //    受測文章，靠的就是第一個必然落在下方文章清單裡。前段補一個 /index.md 之類的
    //    連結，那兩支會去打 /index/ 並同時報假紅燈。
```

換成：

```ts
    // 2. scripts/lib/llms-article.mjs 取「本檔第一個 .md 網址」當線上驗證的受測文章
    //    （verify-headers、verify-negotiation、verify-agent-ua 三支共用），靠的就是第一個
    //    必然落在下方文章清單裡。前段補一個 /index.md 之類的連結，三支會去打 /index/
    //    並同時報假紅燈。
```

Step 8: 對正式站跑一次

Run: `node scripts/verify-negotiation.mjs && node scripts/verify-agent-ua.mjs`
Expected: 兩支最後都印「全部符合預期」（如果改動前就有既存 FAIL，結果應與 `git stash` 後跑的一樣；不得出現「可從 llms.txt 取得」相關的 FAIL）

Step 9: Commit

```bash
git add scripts/lib/llms-article.mjs scripts/lib/llms-article.test.mjs scripts/verify-negotiation.mjs scripts/verify-agent-ua.mjs src/pages/llms.txt.ts
git commit -m "refactor(verify): llms.txt 取受測文章的邏輯抽成共用模組（#47）"
```

---

### Task 3: CSP 期望值移到 lib，加 `_headers` 比對測試；verify-headers 改用共用模組

Files:
- Create: `scripts/lib/csp.mjs`
- Test: `scripts/lib/csp.test.mjs`
- Modify: `scripts/verify-headers.mjs`（`EXPECTED_CSP_DIRECTIVES`、`parseCsp()`、CSP 那條 check 的 `verify`、`resolveMarkdownPath()`）

Interfaces:
- Consumes: `resolveArticleFromLlmsTxt(origin)`（Task 2）
- Produces: `EXPECTED_CSP_DIRECTIVES: string[]`；`parseCsp(value: string): { directives: Map<string, Set<string>>, duplicated: string[] }`；`diffCsp(expectedValue: string, actualValue: string): string[]`；`readEnforcedCsp(headersText: string): string | null`

Done when: `node --test scripts/lib/csp.test.mjs` 全過；把 `public/_headers` enforcing CSP 的 `script-src` 暫時刪掉一個來源後，`npm test` 紅燈且訊息指出 `script-src 缺少來源`，還原後轉綠；`node scripts/verify-headers.mjs` 對正式站結果與改動前相同。

Step 1: 寫失敗的測試

`scripts/lib/csp.test.mjs`：

```js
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
```

Step 2: 跑測試確認失敗

Run: `node --test scripts/lib/csp.test.mjs`
Expected: FAIL（找不到模組）

Step 3: 建 `scripts/lib/csp.mjs`

把 `scripts/verify-headers.mjs` 裡的 `EXPECTED_CSP_DIRECTIVES` 陣列（含上方「期望值直接對照 public/_headers…」兩行註解與陣列內所有註解，逐字搬，不改內容）與 `parseCsp()`（含上方整段 `/** 把 CSP 值解析成 ... */` 文件註解，逐字搬）剪下，貼進新檔並加上 `export`，再補 `diffCsp` 與 `readEnforcedCsp`。完成後的檔案結構：

```js
/**
 * CSP 的期望值與比對邏輯。
 * verify-headers.mjs 拿它比對正式站，csp.test.mjs 拿它比對 public/_headers。
 */

// 期望值直接對照 public/_headers。改那個檔時請同步改這裡——
// 刻意不從 _headers 自動解析：那樣兩邊會一起錯，就失去對照的意義了。
export const EXPECTED_CSP_DIRECTIVES = [
  // …（從 verify-headers.mjs 逐字搬過來的陣列內容與註解）
];

/**
 * 把 CSP 值解析成 `指令名 -> 來源集合`。
 * …（從 verify-headers.mjs 逐字搬過來的文件註解）
 */
export function parseCsp(value) {
  // …（從 verify-headers.mjs 逐字搬過來的函式本體）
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
```

Step 4: 跑測試確認通過

Run: `node --test scripts/lib/csp.test.mjs`
Expected: PASS（5 tests）

Step 5: verify-headers 改用 lib

`scripts/verify-headers.mjs`：
1. 在 `import { parseLinkHeader } from './lib/link-header.mjs';` 下方加：
   ```js
   import { EXPECTED_CSP_DIRECTIVES, diffCsp } from './lib/csp.mjs';
   import { resolveArticleFromLlmsTxt } from './lib/llms-article.mjs';
   ```
2. 確認 Step 3 已把 `EXPECTED_CSP_DIRECTIVES`、`parseCsp()` 與它們的註解從本檔移除。
3. `CHECKS` 陣列裡 `name: 'CSP 完整生效（未被 zone 層規則覆寫）'` 那條的整個 `verify: (value) => { ... },` 換成：
   ```js
       verify: (value) => {
         if (!value) return '沒有 CSP 標頭';
         const problems = diffCsp(EXPECTED_CSP_DIRECTIVES.join('; '), value);
         return problems.length ? `${problems.join('｜')}｜實際收到：${value}` : null;
       },
   ```
4. 刪掉 `resolveMarkdownPath()` 的整段文件註解（`/** 從線上 llms.txt 取一個 md 變體路徑當受測對象。 ... */`）與函式本體。
5. `const markdownPath = await resolveMarkdownPath();` 換成 `const article = await resolveArticleFromLlmsTxt(ORIGIN);`，下方依序替換（全檔）：
   - `markdownPath.path.replace(/\.md$/, '/')` → `article.htmlPath`
   - `markdownPath.path` → `article.mdPath`
   - `markdownPath.error` → `article.error`
6. `resolveOgImagePath` 文件註解裡的「（理由同 resolveMarkdownPath）」改成「（理由同 lib/llms-article.mjs）」。
7. `verifyLinks()` 文件註解裡的「（見 parseCsp 的同一段理由）」改成「（見 lib/csp.mjs 的 parseCsp）」。
8. 確認本檔已無 `parseCsp(` 的呼叫：`grep -n "parseCsp(\|resolveMarkdownPath" scripts/verify-headers.mjs` 應無輸出。

Step 6: 確認比對測試真的會擋

Run:
```bash
cp public/_headers /tmp/headers-backup
sed -i.bak 's| https://www.googletagmanager.com; connect-src| ; connect-src|' public/_headers && rm -f public/_headers.bak
npm test 2>&1 | grep -E "script-src 缺少來源|^# (pass|fail)"
cp /tmp/headers-backup public/_headers
npm test 2>&1 | grep -E "^# (pass|fail)"
```
Expected: 第一次有 `script-src 缺少來源：https://www.googletagmanager.com` 且 `# fail 1`；還原後 `# fail 0`。（sed 只改 enforcing 那行：Report-Only 那行也有同樣字串，若兩行都被改，以 `git diff public/_headers` 確認後照樣能驗；重點是還原後 `git diff public/_headers` 為空。）

Step 7: 對正式站跑

Run: `node scripts/verify-headers.mjs`
Expected: 與改動前相同（CSP、Markdown 變體、文章頁 Link、OG 圖幾條 PASS；ETag 那條仍是「已知例外」）

Step 8: Commit

```bash
git add scripts/lib/csp.mjs scripts/lib/csp.test.mjs scripts/verify-headers.mjs
git commit -m "test(headers): PR 上比對 _headers 的 CSP 與 verify-headers 期望值（#72）"
```

---

### Task 4: verify-robots 分清「邊緣快取未過期」與「真的漂移」

Review: deep

Files:
- Create: `scripts/lib/robots-cache.mjs`
- Test: `scripts/lib/robots-cache.test.mjs`
- Modify: `scripts/verify-robots.mjs`
- Modify: `docs/specs/seo-perfection.md`（R7）

Interfaces:
- Produces: `parseMaxAge(cacheControl: string | null): number | null`；`classifyRobotsMismatch({ originMatches: boolean, age: number, maxAge: number | null }): 'edge-stale' | 'stale-overdue' | 'drift'`

Done when: `node --test scripts/lib/robots-cache.test.mjs` 全過；`node scripts/verify-robots.mjs` 對正式站全 PASS；把 `public/robots.txt` 暫加一行註解後跑，輸出 `[FAIL]`、判定為「來源端也與 repo 不一致」、exit 1（反向驗證：來源與 repo 不一致時不會被降成 WARN），還原後全 PASS。

Step 1: 寫失敗的測試

`scripts/lib/robots-cache.test.mjs`：

```js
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

test('來源端也不一致 → 真的漂移', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: false, age: 100, maxAge: 3600 }), 'drift');
});

test('Age 為 0（不是快取副本）卻不一致 → 真的漂移', () => {
  assert.equal(classifyRobotsMismatch({ originMatches: true, age: 0, maxAge: 3600 }), 'drift');
});
```

Step 2: 跑測試確認失敗

Run: `node --test scripts/lib/robots-cache.test.mjs`
Expected: FAIL（找不到模組）

Step 3: 寫實作

`scripts/lib/robots-cache.mjs`：

```js
/**
 * verify-robots 的失敗分類。
 *
 * Cloudflare 的快取狀態分 PoP，不是全球一份：來源端已是新版時，個別節點仍可能供應
 * 部署前的副本，直到它自己的 TTL 到期。GitHub runner 每次打到的節點不固定，於是
 * 改完 robots.txt 後的一個 TTL 內，同一份內容的日檢會時綠時紅（2026-07-23 實測相隔
 * 48 秒的兩次 run 一綠一紅）。這裡把「裸網址拿到的 ≠ repo」再依來源端與快取年齡分類。
 */

/** 從 Cache-Control 取 max-age 秒數；沒有就回傳 null（s-maxage 不算）。 */
export function parseMaxAge(cacheControl) {
  const m = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * 只在「裸網址內容 ≠ repo」時呼叫。
 * - edge-stale：來源端正確、拿到的是還沒過期的快取副本 → 會自癒，WARN
 * - stale-overdue：來源端正確，但副本年齡已超過 max-age（或沒有 max-age 可判斷）→ 需 purge，FAIL
 * - drift：來源端也不對，或拿到的根本不是快取副本 → 部署或 zone 設定問題，FAIL
 */
export function classifyRobotsMismatch({ originMatches, age, maxAge }) {
  if (!originMatches) return 'drift';
  if (!(age > 0)) return 'drift';
  if (maxAge === null || age > maxAge) return 'stale-overdue';
  return 'edge-stale';
}
```

Step 4: 跑測試確認通過

Run: `node --test scripts/lib/robots-cache.test.mjs`
Expected: PASS（6 tests）

Step 5: verify-robots 接上分類

`scripts/verify-robots.mjs`：

1. 檔頭註解第 17–25 行（從「刻意不加 cache-busting query string」到「任一項不符即 exit 1。」）換成：
   ```js
    * 刻意不加 cache-busting query string：加了就會繞過邊緣快取，量到的是「原始檔
    * 對不對」，而那個 repo 裡就看得到。這支要問的是「爬蟲此刻拿到什麼」，所以必須
    * 用跟爬蟲一樣的裸網址請求。只有在裸網址與 repo 不一致時，才額外用 cache-busting
    * 問一次來源端，把失敗分成「邊緣快取未過期」（WARN，不讓 job 失敗）與真的漂移
    * （FAIL），判定規則見 scripts/lib/robots-cache.mjs。
    *
    * 用法：
    *   node scripts/verify-robots.mjs                 # 檢查 https://frankchen.tw
    *   node scripts/verify-robots.mjs <origin>        # 檢查指定來源（例如 preview）
    *
    * 任一項 FAIL 即 exit 1；WARN 不影響退出碼。
   ```
2. 在 `import { fileURLToPath } from 'node:url';` 下方加 `import { classifyRobotsMismatch, parseMaxAge } from './lib/robots-cache.mjs';`
3. 「檢查 2」的結構是 `if (!existsSync(SOURCE_FILE)) { ... } else { ...; if (normalize(served) === normalize(source)) { PASS } else { FAIL 輸出 ...; if (age > 0) { ... } } }`。替換範圍是內層的 `if (normalize(served) === normalize(source)) {` 開始，到它的 `else` 區塊結尾的 `  }`（兩格縮排，緊接在 `if (age > 0) { ... }` 的 `    }` 之後）為止，含這一行；其後那一行頂格的 `}`（外層 existsSync 的 else 結尾）保留不動。換成：
   ```js
     if (normalize(served) === normalize(source)) {
       console.log('[PASS] 線上內容與 repo 的 public/robots.txt 一致');
     } else {
       // 不一致時再問一次來源端（cache-busting 的請求會繞過邊緣快取）。
       let originMatches = false;
       let originNote;
       try {
         const originRes = await fetch(`${ORIGIN}/robots.txt?_verify=${Date.now()}`, { redirect: 'follow' });
         if (originRes.ok) {
           originMatches = normalize(await originRes.text()) === normalize(source);
           originNote = originMatches ? '與 repo 一致' : '也與 repo 不一致';
         } else {
           originNote = `回應 ${originRes.status}`;
         }
       } catch (err) {
         originNote = `請求失敗：${err.message}`;
       }
       const maxAge = parseMaxAge(res.headers.get('cache-control'));
       const verdict = classifyRobotsMismatch({ originMatches, age, maxAge });
       if (verdict === 'edge-stale') warnings.push('content-edge-stale');
       else failures.push(`content-${verdict}`);

       const servedLines = normalize(served).split('\n');
       const sourceLines = normalize(source).split('\n');
       console.log(`${verdict === 'edge-stale' ? '[WARN]' : '[FAIL]'} 線上內容與 repo 的 public/robots.txt 一致`);
       console.log(`       線上 ${servedLines.length} 行 / repo ${sourceLines.length} 行`);
       // 只列前兩處。逐行比對遇到「插入或刪除一行」時，之後每一行都會對不上，
       // 全列出來只是把同一個差異重複五次，反而蓋掉真正的第一處。
       const max = Math.max(servedLines.length, sourceLines.length);
       let shown = 0;
       for (let i = 0; i < max && shown < 2; i++) {
         if (servedLines[i] !== sourceLines[i]) {
           console.log(`       第 ${i + 1} 行起不同：`);
           console.log(`         線上：${servedLines[i] ?? '（無此行）'}`);
           console.log(`         repo：${sourceLines[i] ?? '（無此行）'}`);
           shown++;
         }
       }
       if (servedLines.length !== sourceLines.length) {
         console.log('       行數不同，第一處差異之後的行都會位移，以第一處為準。');
       }
       console.log(`       快取狀態：cf-cache-status: ${cacheStatus}｜Age: ${age}｜Cache-Control: ${cacheControl}`);
       console.log(`       繞過快取向來源端取：${originNote}`);

       if (verdict === 'edge-stale') {
         console.log(
           `       判定：邊緣快取尚未過期，約 ${maxAge - age} 秒後自然更新，不計入失敗。` +
             'Cloudflare 的快取分 PoP，這次打到的節點還持有部署前的副本。',
         );
       } else if (verdict === 'stale-overdue') {
         console.log(
           '       判定：來源端正確，但這份快取副本已超過 max-age（或回應沒有 max-age）仍在供應。' +
             '快取項沿用它「被快取當下」的 TTL，事後調降 public/_headers 的 max-age 救不了已在裡面的那一份。',
         );
         console.log(
           '       處理方式：Cloudflare Dashboard → Caching → Configuration → ' +
             'Purge Cache，對 ' + ORIGIN + '/robots.txt 做單一 URL 清除。',
         );
       } else {
         console.log('       判定：來源端也與 repo 不一致（或不是快取副本）——部署沒生效、被 zone 層改寫，或檔案本身不對。');
       }
     }
   ```
4. `const notes = [];` 下方加 `const warnings = [];`。
5. 檔尾的 `console.log('全部符合預期。');` 換成：
   ```js
   console.log(warnings.length ? `全部符合預期（含 ${warnings.length} 項 WARN，見上方）。` : '全部符合預期。');
   ```

驗收時要知道的行為：舊副本若帶的是舊的長 TTL（例如 `max-age=86400`、`Age: 37386`），會判 WARN 而非 FAIL，因為它確實會在自己的 TTL 到期時自癒；`_headers` 現在的 TTL 是 3600，新進快取的副本最多一小時。

Step 6: 正式站與反向驗證

Run:
```bash
node scripts/verify-robots.mjs; echo "exit=$?"
echo "# probe" >> public/robots.txt
node scripts/verify-robots.mjs; echo "exit=$?"
git checkout public/robots.txt
```
Expected: 第一次全 PASS、`exit=0`；第二次 `[FAIL] 線上內容與 repo 的 public/robots.txt 一致`、`繞過快取向來源端取：也與 repo 不一致`、判定為「來源端也與 repo 不一致」、`exit=1`。

Step 7: spec 補上分 PoP 的前提

`docs/specs/seo-perfection.md` 的 `### R7: CI 級別的 SEO 回歸防線` 區塊，在 `- **Risk**:` 那一條（到「實跑結果。」為止）之後加一條：

```markdown
- **判讀線上驗證的前提**：Cloudflare 的快取狀態分 PoP，不是全球一份。本機量到新版或
  `MISS`，不能推論全球都更新了；日檢也只反映 GitHub runner 當下打到的那個節點。
  2026-07-23 改 robots.txt 後，相隔 48 秒的兩次日檢一綠一紅，`Age` 從 500 到 3365 都有。
  `verify-robots` 因此在裸網址不一致時另問來源端，把「邊緣快取未過期」降為 WARN，
  來源端也不對或副本超過 max-age 仍是 FAIL。
```

Step 8: Commit

```bash
git add scripts/lib/robots-cache.mjs scripts/lib/robots-cache.test.mjs scripts/verify-robots.mjs docs/specs/seo-perfection.md
git commit -m "fix(verify-robots): 區分邊緣快取未過期與真的內容漂移（#37）"
```

---

### Task 5: 舊 WP 網址 n8n-integrations-credentials-guide 補 301

Files:
- Modify: `public/_redirects`

Done when: `npm run build && npm run verify:seo` 全過（其中「_redirects 的站內目標都存在於建置產物」會驗目標存在）；`npm run preview:pages` 起來後，`curl -sI http://localhost:8788/n8n-integrations-credentials-guide/` 回 `301` 且 `Location` 結尾是 `/n8n-credentials-setup-complete-guide/`。

Step 1: 加規則

在 `public/_redirects` 檔尾加：

```
# WP 時期的 slug 改名：舊網址 n8n-integrations-credentials-guide 的內容在新站是
# n8n-credentials-setup-complete-guide。帶與不帶結尾斜線各一條，比照上面分類那段。
/n8n-integrations-credentials-guide   /n8n-credentials-setup-complete-guide/  301
/n8n-integrations-credentials-guide/  /n8n-credentials-setup-complete-guide/  301
```

Step 2: 建置與靜態驗證

Run: `npm run build && npm run verify:seo`
Expected: 全部 PASS

Step 3: 實際打 redirect

Run（在另一個終端先跑 `npm run preview:pages`，看到 Ready 後）：
```bash
curl -sI http://localhost:8788/n8n-integrations-credentials-guide/ | grep -iE "^HTTP|^location"
curl -sI http://localhost:8788/n8n-integrations-credentials-guide | grep -iE "^HTTP|^location"
```
Expected: 兩次都是 `HTTP/1.1 301` 與 `location: /n8n-credentials-setup-complete-guide/`（或完整網址）。測完停掉 preview。

Step 4: Commit

```bash
git add public/_redirects
git commit -m "fix(redirects): 舊 WP 網址 n8n-integrations-credentials-guide 301 到新文章（#74）"
```

---

### Task 6: 閘門：確認 JS Detections 已關、廣告在嚴格 CSP 下沒有內聯違規

執行者：主對話（需要 Chrome 與正式站），不派 implementer。

Files: 無

Done when: 下列三項全部成立。任一項不成立就停，不做 Task 7、8，回報使用者。

Step 1: 正式站 HTML 已經沒有 JS Detections 注入

Run:
```bash
for i in 1 2 3; do curl -s https://frankchen.tw/n8n-credentials-setup-complete-guide/ | grep -c "challenge-platform/scripts/jsd"; done
```
Expected: 三次都是 `0`（Cloudflare 設定約 45 秒傳播，第一輪若還是 1，隔一分鐘再跑）。

Step 2: HTML 的 ETag 回來了

Run: `curl -sI https://frankchen.tw/about/ | grep -i "^etag"`
Expected: 有一行 `etag: ...`（佐證 HTML 不再被邊緣改寫）。

Step 3: 正式站文章頁的 Report-Only 沒有 script-src 內聯違規

用 Chrome（claude-in-chrome）開新分頁，視窗寬至少 1600px，載入兩篇不同文章（例如 `/n8n-credentials-setup-complete-guide/` 與 `/ups-battery-buying-guide/`），各等 15 秒讓 AdSense 載完並捲到文末版位，再用 `read_console_messages` 以 pattern `Content-Security-Policy|Report Only|script-src` 讀 console。

Expected: 沒有任何 `script-src` 的違規（Report-Only 那份就是 Task 7 之後的 enforcing 內容，這裡零違規＝收緊後不會擋到東西）。有違規就記下 blocked URI 與來源，停下回報。

實測結果（2026-12-06）：Step 1 通過（約 30 秒後各次請求都不再注入）。Step 2 不成立，ETag 仍沒有回來。Step 3 有兩則內聯違規，來源是 Google 代碼閘道的兩段固定內容 GA4 script，AdSense 零違規（以 `ReportingObserver` 的 buffered 報告確認，頁面插入的測試 script 有被記到，代表抓得到）。已停下回報，使用者決定 hash 放行、ETag 維持已知例外，Task 7、8 依此改寫。

---

### Task 7: `script-src` 以兩個 sha256 取代 `'unsafe-inline'`，verify-headers 每天比對內聯 script 的 hash

Review: deep

Files:
- Modify: `public/_headers`
- Modify: `scripts/lib/csp.mjs`（`EXPECTED_CSP_DIRECTIVES`，新增 `INLINE_SCRIPT_HASHES`、`inlineScriptHashes`、`diffInlineScriptHashes`、`missingRawTokens`）
- Modify: `scripts/lib/csp.test.mjs`
- Modify: `scripts/verify-headers.mjs`（新增內聯 script hash 檢查；`VALIDATOR_CHECK` 的註解與訊息）

Interfaces:
- Consumes: `EXPECTED_CSP_DIRECTIVES`、`parseCsp`、`diffCsp`、`readEnforcedCsp`（Task 3）
- Produces:
  - `INLINE_SCRIPT_HASHES: string[]`：CSP 放行的內聯 script hash，每個元素是含單引號的 CSP 來源字串，例如 `"'sha256-…='"`，大小寫照原樣
  - `inlineScriptHashes(html: string): string[]`：HTML 中每段「可執行的內聯 script」的 CSP hash 來源字串，依出現順序
  - `diffInlineScriptHashes(allowed: string[], found: string[]): string[]`：問題清單，空陣列＝一致
  - `missingRawTokens(cspValue: string, tokens: string[]): string[]`：`tokens` 中沒有逐字（大小寫敏感）出現在 `cspValue` 的那些

Done when: `npm test` 全過（含 `public/_headers 的 enforcing CSP 與 EXPECTED_CSP_DIRECTIVES 一致` 與新加的 hash 測試）；`grep -n "Content-Security-Policy-Report-Only" public/_headers` 無輸出；`grep -n "Bot Fight 模式的 JS Detections" public/_headers scripts/` 無輸出；`npm run build && npm run verify:seo` 全過；`node scripts/verify-headers.mjs` 對正式站跑時，「內聯 script 與 CSP 放行的 hash 一致」那項的問題只有「回應標頭的 CSP 沒有逐字含 …」兩行（線上還沒部署），沒有「不在 CSP 放行清單」或「找不到」。

背景（implementer 需要知道的事實，主對話已在正式站實測）：
- Cloudflare 的 Google 代碼閘道在邊緣對瀏覽器 UA 的 HTML 請求注入兩段內聯 `<script>`（無 `src`、無 `type`），sha256 是 `w/pEWm8fZLUDl1f/X3pjnBU175davYrxw3I5bh7wUHQ=` 與 `n8EGvd+f0qUCWGy8Y7UVeKDrBiP6td4UjWKroJeastE=`。用 Node 預設 UA 抓不到這兩段，必須帶瀏覽器 UA。
- CSP 規格：`script-src` 只要含任何 hash 或 nonce，瀏覽器就忽略 `'unsafe-inline'`。所以兩者不能並存，hash 加進去 `'unsafe-inline'` 就得拿掉。
- hash 的 base64 大小寫敏感，但 `parseCsp` 會把所有來源轉小寫（為了 `'SELF'` 這類關鍵字），因此 `diffCsp` 看不出 hash 大小寫被改壞。這就是要另外有 `missingRawTokens` 的原因：凡是比對 hash 的地方都用原字串，不經過 `parseCsp`。

Step 1: `_headers` 的 enforcing CSP 換掉 `'unsafe-inline'`

`public/_headers` 中以 `  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com` 開頭的那一行，把 `script-src 'self' 'unsafe-inline' ` 改成：

```
script-src 'self' 'sha256-w/pEWm8fZLUDl1f/X3pjnBU175davYrxw3I5bh7wUHQ=' 'sha256-n8EGvd+f0qUCWGy8Y7UVeKDrBiP6td4UjWKroJeastE=' 
```

（結尾保留一個空白，接回原本的 `https://static.cloudflareinsights.com`），該行其餘內容不動。

Step 2: 刪掉 Report-Only 整段

刪除從 `  # 收緊版的觀測用副本（docs/specs/monetization.md R10）：script-src 沒有` 那行開始，到 `  Content-Security-Policy-Report-Only: default-src 'self'; ...` 那一行（含）為止的整段（中間是 Report-Only 的判讀說明、2026-08-04 首輪實測結論、順序說明、未掛 report-uri 的說明）。enforcing 已經是收緊版，觀測用副本沒有存在理由。

Step 3: 改寫 CSP 註解中已不成立的段落

(a) script-src 那則：從 `  #   - script-src 'self'：astro.config.mjs 已設 vite.build.assetsInlineLimit: 0，` 到 `  #     完整取捨見下面 AdSense 例外段落。` 為止，換成：

```
  #   - script-src 不含 'unsafe-inline'：astro.config.mjs 已設 vite.build.assetsInlineLimit: 0，
  #     Astro 不再把小體積 hoisted script 內聯，本站程式碼產出 0 個內聯 script。代價：不能寫
  #     is:inline 的 <script>，會被 CSP 擋掉。
  #     那兩個 sha256 放行的不是本站程式碼，是 Cloudflare Google 代碼閘道在邊緣注入的兩段
  #     內聯 script（見下面 GA4 那則）。
```

(b) style-src 那則的最後兩行：

```
  #     這是本站程式碼本身需要 unsafe-inline 的唯一原因；script-src 目前是否也帶
  #     'unsafe-inline'，見下面 AdSense 例外那一段——那是另一組取捨，不要合併著讀。
```

換成：

```
  #     這是本站程式碼本身需要 unsafe-inline 的唯一原因。
```

(c) AdSense 例外那則：從標題行 `  #   - AdSense 例外（docs/specs/monetization.md R10、D5）：這是本檔目前最大的一處` 開始（含它的下一行 `  #     讓步，要知道換到了什麼、付出了什麼。`），經過 `  #     付出的是 script-src 的 'unsafe-inline'——` 那段，到 `  #     這段就跳過不試。` 為止，換成下面這段（自帶標題行；其後從 `  #     下面這組來源最初是照文件寫的起始集合` 開始的段落保留不動）：

```
  #   - AdSense 例外（docs/specs/monetization.md R10、D5）：放寬的是下面這組具名來源，
  #     script-src 不帶 'unsafe-inline'。2026-12-06 在嚴格版 CSP 下實測兩篇文章頁，
  #     AdSense 沒有任何內聯 script 違規；更早看到的內聯違規來自 Cloudflare JS Detections
  #     （已在 zone 上關閉）與 Google 代碼閘道（以 sha256 放行）。
  #     日後若某種廣告素材被擋（console 出現 script-src 的 inline 違規，且來源是
  #     AdSense），加回 'unsafe-inline' 之前先看 docs/specs/monetization.md D5：nonce 與
  #     'strict-dynamic' 在靜態 HTML 上走不通，只對文章頁放寬只能在
  #     functions/_middleware.js 做。真要加回，兩個 sha256 也得一起拿掉：script-src 裡
  #     只要有 hash，瀏覽器就忽略 'unsafe-inline'。
```

(d) Cloudflare Web Analytics 那則底下的 JS Detections 註記：從 `  #     註：Bot Fight 模式的 JS Detections 另外會注入一段每次請求內容都不同的` 到 `  #     的判讀結論，別再重算一次。` 為止，換成：

```
  #     註：Cloudflare JS Detections 會注入一段每次請求內容都不同的 inline script，
  #     無法用 hash 放行。zone 上已用 API 關閉（PUT /zones/<id>/bot_management，body 帶
  #     完整設定、enable_js 改為 false；dashboard 在 Bot Fight 關閉後沒有這個開關）。
  #     若 console 又冒出內容每次都不同的 inline 違規，先查它是否又被開啟。
```

(e) GA4 那則：在 `  #     的稽核項（同 AdSense 那段的理由）。` 這一行之後（`  #     script-src 補 www.googletagmanager.com：…` 之前）插入：

```
  #     閘道另外會在 <head> 注入兩段內聯 script（只對瀏覽器 UA），由 script-src 的兩個
  #     sha256 放行；內容在不同頁面、請求與瀏覽器之間都相同，所以 hash 放得住。Google
  #     若改了這兩段，hash 對不上，GA4 可能停止收資料（網站本身不受影響）。
  #     scripts/verify-headers.mjs 每天以瀏覽器 UA 抓頁面重算 hash，對不上會紅燈，屆時把
  #     新 hash 同步到這裡與 scripts/lib/csp.mjs 的 INLINE_SCRIPT_HASHES。
```

Step 4: 期望值同步與 hash 工具

`scripts/lib/csp.mjs`：

(a) 檔頭 `import` 區（目前沒有 import）加：

```js
import { createHash } from 'node:crypto';
```

(b) 在 `export const EXPECTED_CSP_DIRECTIVES = [` 之前加：

```js
/**
 * script-src 以 hash 放行的內聯 script：Cloudflare Google 代碼閘道在邊緣注入的兩段
 * GA4 程式碼（只對瀏覽器 UA 注入，內容固定、全站相同）。理由與代價見 public/_headers
 * 的 GA4 那則註解。
 * 大小寫照原樣：base64 大小寫敏感，比對時不能經過 parseCsp（它會轉小寫），要用
 * missingRawTokens。
 */
export const INLINE_SCRIPT_HASHES = [
  "'sha256-w/pEWm8fZLUDl1f/X3pjnBU175davYrxw3I5bh7wUHQ='",
  "'sha256-n8EGvd+f0qUCWGy8Y7UVeKDrBiP6td4UjWKroJeastE='",
];
```

(c) `EXPECTED_CSP_DIRECTIVES` 裡 `"script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com ...` 那個字串改成 template literal，`'unsafe-inline'` 換成兩個 hash，其餘來源與順序不動：

```js
  `script-src 'self' ${INLINE_SCRIPT_HASHES.join(' ')} https://static.cloudflareinsights.com https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://partner.googleadservices.com https://adservice.google.com https://www.googletagservices.com https://fundingchoicesmessages.google.com https://ep2.adtrafficquality.google https://www.googletagmanager.com`,
```

(d) 上方註解的這兩行：
  ```js
    // AdSense 那一長串來源與 script-src 的 'unsafe-inline'：為什麼要讓步、付出了什麼、
    // 未來怎麼收回，全寫在 public/_headers 的 CSP 註解區（docs/specs/monetization.md D5），
  ```
  換成：
  ```js
    // AdSense 那一長串來源的理由寫在 public/_headers 的 CSP 註解區
    // （docs/specs/monetization.md R10），
  ```
  下一行起（`// 這裡不重述。但這支腳本的職責要分清楚：…`）不動。

(e) 檔尾（`readEnforcedCsp` 之後）加三個函式：

```js
// 會被 script-src 管到的 <script> type。其餘（application/ld+json 等資料區塊）瀏覽器
// 不執行，CSP 也不管。
const EXECUTABLE_SCRIPT_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module']);

/**
 * 算出 HTML 中每段可執行內聯 script 的 CSP hash 來源字串（`'sha256-<base64>'`），依出現順序。
 * 有 src 的、type 不可執行的（JSON-LD）略過。內容取 <script> 與 </script> 之間的原始文字，
 * 不做任何正規化——瀏覽器算 hash 用的就是這段原文。
 */
export function inlineScriptHashes(html) {
  const hashes = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1];
    if (/\ssrc\s*=/i.test(attrs)) continue;
    const type = (attrs.match(/\stype\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? '').toLowerCase();
    if (!EXECUTABLE_SCRIPT_TYPES.has(type)) continue;
    hashes.push(`'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/**
 * 比對頁面上實際的內聯 script hash 與 CSP 放行清單，回傳問題清單（空陣列＝一致）。
 * 雙向：頁面多出的會被瀏覽器擋下；清單多出的代表那段注入已經變了或不見了。
 * 一段都沒有也算問題：這項檢查靠瀏覽器 UA 才拿得到閘道注入的內容，抓到零段時
 * 比對會空洞地通過，必須明講。
 */
export function diffInlineScriptHashes(allowed, found) {
  const problems = [];
  if (found.length === 0) {
    problems.push('頁面上一段內聯 script 都沒有：Google 代碼閘道的注入不見了，或請求沒被當成瀏覽器');
  }
  const allowedSet = new Set(allowed);
  const foundSet = new Set(found);
  const blocked = [...foundSet].filter((h) => !allowedSet.has(h));
  const unused = [...allowedSet].filter((h) => !foundSet.has(h));
  if (blocked.length) problems.push(`有內聯 script 不在 CSP 放行清單（瀏覽器會擋下）：${blocked.join(' ')}`);
  if (unused.length) problems.push(`CSP 放行的 hash 在頁面上找不到：${unused.join(' ')}`);
  return problems;
}

/**
 * 回傳 tokens 中沒有逐字出現在 CSP 值裡的那些（大小寫敏感）。
 * 給 hash 這種大小寫敏感的來源用；parseCsp 會轉小寫，比不出 hash 被改壞。
 */
export function missingRawTokens(cspValue, tokens) {
  const present = new Set(cspValue.split(/[\s;]+/).filter(Boolean));
  return tokens.filter((t) => !present.has(t));
}
```

Step 5: 測試

`scripts/lib/csp.test.mjs`：import 那行改成

```js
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
```

檔尾加（`alert(1)` 的 sha256 base64 是 `bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI=`，已用 `printf 'alert(1)' | openssl dgst -sha256 -binary | base64` 驗過）：

```js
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
  assert.deepEqual(missingRawTokens(readEnforcedCsp(headers), INLINE_SCRIPT_HASHES), []);
});
```

Run: `npm test 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`

反向驗證（不 commit）：把 `public/_headers` 裡第一個 hash 的 `w/pE` 改成 `W/pE`，`npm test` 要紅在「逐字含 INLINE_SCRIPT_HASHES」那條（`EXPECTED_CSP_DIRECTIVES 一致` 那條會照樣綠，這正是要補的洞），還原後轉綠。

Step 6: verify-headers 加內聯 script hash 檢查；ETag 註解改寫

`scripts/verify-headers.mjs`：

(a) import 區加：

```js
import { INLINE_SCRIPT_HASHES, inlineScriptHashes, diffInlineScriptHashes, missingRawTokens } from './lib/csp.mjs';
```

若檔內已有 `import { … } from './lib/csp.mjs';`，把這四個名稱併進同一行，不要重複 import 同一模組。

(b) 在 `VALIDATOR_CHECK` 宣告之後加：

```js
/**
 * Google 代碼閘道只對瀏覽器的請求注入內聯 script，Node 預設 UA 拿到的 HTML 裡沒有。
 * 版本號不必跟著更新：Cloudflare 看的是「像不像瀏覽器」，不是版本。
 */
const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const INLINE_HASH_CHECK = {
  path: '/',
  name: '內聯 script 與 CSP 放行的 hash 一致',
};
```

(c) 在 `for (const check of checks) { … }` 迴圈之後、ETag 那個 `{ const { headers, error } = await head(VALIDATOR_CHECK.path); … }` 區塊之前加：

```js
{
  // 不走 head()：要用瀏覽器 UA 取 HTML 本文，head() 的快取是給標頭檢查共用的。
  let problems;
  try {
    const res = await fetch(ORIGIN + INLINE_HASH_CHECK.path, {
      redirect: 'follow',
      headers: { 'user-agent': BROWSER_UA, accept: 'text/html' },
    });
    if (!res.ok) {
      problems = [`請求回應 ${res.status}`];
    } else {
      const html = await res.text();
      const csp = res.headers.get('content-security-policy') ?? '';
      problems = [
        ...diffInlineScriptHashes(INLINE_SCRIPT_HASHES, inlineScriptHashes(html)),
        ...missingRawTokens(csp, INLINE_SCRIPT_HASHES).map(
          (t) => `回應標頭的 CSP 沒有逐字含 ${t}（hash 大小寫敏感）`,
        ),
      ];
    }
  } catch (err) {
    problems = [`請求失敗：${err.message}`];
  }
  if (problems.length) {
    failed++;
    console.log(`[FAIL] ${INLINE_HASH_CHECK.name}`);
    for (const p of problems) console.log(`       ${INLINE_HASH_CHECK.path} → ${p}`);
    console.log(
      '       hash 對不上時：確認新內容仍是 Google 代碼閘道注入的，再把新 hash 同步到 ' +
        'public/_headers 與 scripts/lib/csp.mjs 的 INLINE_SCRIPT_HASHES。',
    );
  } else {
    console.log(`[PASS] ${INLINE_HASH_CHECK.name}`);
  }
}
```

(d) `VALIDATOR_CHECK` 上方整段文件註解（從 `/**` 到 `*/`，開頭是「HTML 的快取驗證器（ETag / Last-Modified）——**已知例外，不計入失敗**。」）換成下面這段。ETag 仍是已知例外，執行區塊的判斷邏輯（含「刻意不 failed++」）不動：

```js
/**
 * HTML 的快取驗證器（ETag / Last-Modified）——**已知例外，不計入失敗**。
 *
 * 正式網域的 HTML 沒有 ETag，同一份部署在 *.pages.dev 有：Cloudflare 在邊緣改寫了
 * HTML，回應內容與來源不同，就把 Pages 送出的 ETag 丟掉。2026-07-23 量測時的改寫者是
 * JS Detections；2026-12-06 用 API 關掉它之後 ETag 仍沒有回來，那時與 pages.dev 的
 * 差異剩兩處邊緣注入：Google 代碼閘道的兩段內聯 script，與 /.webmcp/bridge.js 的
 * script 標籤。是哪一處造成的沒有拆開驗過。
 *
 * 為什麼接受而不修：效益很小——HTML 已有 max-age=600，10 分鐘內不會重新驗證；真的
 * 驗證時 304 相對於 brotli 壓縮後的 200 只省約 9.5 KB。crawl budget 也不是這個規模
 * 網站的瓶頸。
 *
 * 保留這項檢查而不刪除：日檢仍會印出目前狀態，狀況若改變看得出來。
 */
```

(e) 同一個 ETag 區塊 `else` 分支印的第二段訊息 `'Bot Fight 模式的 JS Detections 改寫 HTML 導致 ETag 被丟棄，已評估接受。'` 換成 `'Cloudflare 邊緣改寫 HTML 導致 ETag 被丟棄（見 VALIDATOR_CHECK 上方註解），已評估接受。'`。

Step 7: 建置與正式站確認

Run: `npm run build && npm run verify:seo && node scripts/verify-headers.mjs`
Expected: verify:seo 全過。verify-headers 在合併部署前預期有兩項 FAIL，其餘 PASS 或維持「已知例外」：
- CSP 那項：`script-src 缺少來源：'sha256-…' 'sha256-…'` 與 `script-src 多出未預期來源：'unsafe-inline'`（parseCsp 轉了小寫，訊息裡的 hash 是小寫，屬預期）
- 「內聯 script 與 CSP 放行的 hash 一致」：只有兩行「回應標頭的 CSP 沒有逐字含 …」。若出現「不在 CSP 放行清單」「找不到」或「一段內聯 script 都沒有」，停下回報，不要改 hash 去湊

Step 8: Commit

```bash
git add public/_headers scripts/lib/csp.mjs scripts/lib/csp.test.mjs scripts/verify-headers.mjs
git commit -m "fix(csp): script-src 以 hash 放行閘道注入的 GA4 內聯 script，收回 'unsafe-inline'（#70）"
```

---

### Task 8: spec 與 agent 指南同步 CSP 現況

Files:
- Modify: `docs/specs/monetization.md`（R10、D5）
- Modify: `docs/specs/seo-perfection.md`（R8、已知未解表格、Cloudflare 機器人設定第 2 點）
- Modify: `CLAUDE.md`（Build constraints 第一條、`npm test` 說明）
- Modify: `AGENTS.md`（`assetsInlineLimit` 那條）
- Modify: `docs/SEO_TODO.md`（C 區 ETag 條目）

Done when: `grep -n "unsafe-inline" CLAUDE.md AGENTS.md docs/specs/seo-perfection.md docs/specs/monetization.md` 的每一處都描述「script-src 已不帶」或屬 style-src；`grep -n "決定不處理" docs/specs/seo-perfection.md` 無 JS Detections 那一列。

Step 1: monetization.md R10

R10 的「首輪實測」清單最後兩條：

```markdown
  - 因此「`'unsafe-inline'` 收不回來」目前成立，但卡點不是 AdSense 而是 JSD。關掉 JS Detections（API `PATCH /zones/<id>/bot_management` 帶 `{"enable_js": false}`）即可立刻收回這條讓步
  - 這是三次抽查的第一次，尚未結案
```

換成：

```markdown
  - 卡點不是 AdSense 而是 JSD。2026-12-06 以 API（`PUT /zones/<id>/bot_management`，body 帶完整設定、`enable_js` 改為 false）關閉 JS Detections 後，在嚴格版 CSP（Report-Only）下抽查兩篇文章頁：AdSense 零 `script-src` 違規，唯一的內聯違規是 Cloudflare Google 代碼閘道注入的兩段 GA4 script。那兩段內容固定，改以 sha256 放行，enforcing CSP 收回 `'unsafe-inline'`、Report-Only 移除；`verify-headers` 每天以瀏覽器 UA 重算 hash 比對
  - 原訂的三次、間隔一週抽查（`docs/plans/2026-08-04-adsense-placement.md` 檔尾）沒有跑完就收回。風險：沒抽到的廣告素材若用內聯腳本，會被 CSP 擋下、版位空白，不會報錯。看到某版位長期空白、console 有來源為 AdSense 的 `script-src` inline 違規時，revert 收回的那個 commit 即可
```

同一節的 `- **Description**:` 那行，把「以 `Content-Security-Policy-Report-Only` 在正式站收集到的真實違規為準」改成「以正式站實際收集到的 CSP 違規為準」，該行其餘不動。

同檔「## 待正式站驗證的項目」清單第 1 條（開頭 `1. CSP 最小放行集（R10）：**第一次抽查已完成**`）整條換成：

```markdown
1. CSP 最小放行集（R10）：2026-12-06 關閉 JS Detections、以 sha256 放行閘道的兩段 GA4 script 後收回 `'unsafe-inline'`，原訂三次抽查未跑完，風險與回退方式見 R10
```

Step 2: monetization.md D5

`### D5: 接受 \`script-src\` 放寬` 換成 `### D5: \`script-src\` 不放寬`，其下 `- **Decision**:` 那行換成：

```markdown
- **Decision**: 實測 AdSense 不需要 `'unsafe-inline'`（見 R10），`script-src` 維持不含它；邊緣注入的固定內聯 script 以 sha256 個別放行。若日後某種素材證實非 `'unsafe-inline'` 不可，依下方理由選擇做法，並在 `_headers` 註解記錄
```

`- **Rationale**:` 那行保留不動。

Step 3: seo-perfection.md R8

R8 裡的 blockquote（三行，開頭 `> 此決策已於 2026-08-04 被`）換成：

```markdown
  > `script-src` 曾為 Google AdSense 加回 `'unsafe-inline'`（`docs/specs/monetization.md`
  > R10、D5），實測真正的內聯來源是 Cloudflare JS Detections 與 Google 代碼閘道。
  > 前者已關閉，後者的兩段固定內容以 sha256 放行，`'unsafe-inline'` 已收回，
  > 本站自己寫的內聯 script 會被 CSP 擋掉這件事再度成立。
```

Step 4: seo-perfection.md 已知未解表格

刪掉 `| Cloudflare JS Detections | **站主決定不處理（2026-07-23）** | ...` 整列（JS Detections 已關閉，不是未解；HTML 沒有 ETag 這件事改記在「Cloudflare 機器人設定」第 2 點與 `docs/SEO_TODO.md` C 區）。

Step 5: seo-perfection.md 機器人設定第 2 點

從 `**2. JavaScript Detections 仍開啟且關不掉。**` 到 `這是唯一的路。` 為止，換成：

```markdown
**2. JavaScript Detections 已以 API 關閉（2026-12-06）。** Bot Fight 關閉後，
`安全性 → 設定 → 機器人流量` 只顯示「JS 偵測: 開啟」而沒有可操作的控制項，舊的
`/security/bots` 網址也會導回同一頁，唯一的開關是 API：先 `GET /zones/{zone_id}/bot_management`，
把回來的 `result` 去掉唯讀的 `using_latest_model`、`enable_js` 改成 false，整份 `PUT` 回去，
再 GET 一次逐欄比對（token 權限 `Zone → Bot Management → Edit`；`PATCH` 對 API token 一律回
10405）。它開著時的代價：注入的 inline script 每次請求內容都不同、無法用 CSP hash 放行，
逼得 `script-src` 帶 `'unsafe-inline'`；Lighthouse Best Practices 92。
**HTML 仍然沒有 ETag。** 2026-07-23 與 `astro-blog-6fk.pages.dev` 對照時，拿掉 ETag 的是
JS Detections 的 HTML 改寫；關掉它之後 ETag 沒有回來，與 pages.dev 的差異剩兩處邊緣注入：
Google 代碼閘道的兩段內聯 script，與 `/.webmcp/bridge.js` 的 script 標籤，哪一處造成的
沒有拆開驗過。效益小（見 `docs/SEO_TODO.md` C 區），`verify-headers` 維持「已知例外」。
```

同檔「## 非目標」裡的這三行：

```markdown
- 不主動引入第三方 JS（自建分析、RUM、字型 CDN 一律不做）。唯一的例外不是我們
  加的：Cloudflare 在邊緣注入 Web Analytics 的 beacon 與 Bot Fight 模式的 JS
  Detections，前者已在 CSP 列為具名來源（見 R8）
```

換成：

```markdown
- 不主動引入第三方 JS（自建分析、RUM、字型 CDN 一律不做）。例外都不是我們加的：
  Cloudflare 在邊緣注入的 Web Analytics beacon（CSP 具名來源，見 R8）與 Google 代碼閘道的
  兩段內聯 script（CSP 以 sha256 放行）。JS Detections 也曾由邊緣注入，已關閉（見
  「Cloudflare 機器人設定」第 2 點）
```

Step 5b: SEO_TODO.md 的 ETag 條目

`docs/SEO_TODO.md`「## C. 已評估後決定不做／接受現況」裡 `- [x] **HTML 沒有 ETag / Last-Modified**（正式站，2026-07-23）。已評估，接受現況。` 這一整條（到「不計入失敗，狀況若改變仍看得出來。」為止，含中間的量測表格）換成：

```markdown
- [x] **HTML 沒有 ETag / Last-Modified**（正式站）。已評估，接受現況。
      根因不是快取設定，是**邊緣改寫 HTML**：回應內容與來源不同，Cloudflare 就丟棄
      Pages 送出的 ETag，與 `*.pages.dev` 對照可確診（同一份部署，正式網域無 ETag、
      pages.dev 有）。2026-07-23 量測時的改寫者是 JS Detections（注入 `__CF$cv$params`）；
      2026-12-06 以 API 關掉它之後 ETag 仍沒有回來，與 pages.dev 的差異剩 Google 代碼閘道
      的兩段內聯 script 與 `/.webmcp/bridge.js` 的 script 標籤，哪一處造成的沒有拆開驗過。
      效益很小，所以不追：HTML 已有 `max-age=600`，10 分鐘內不會重新驗證；真的驗證時
      304 相對於 brotli 壓縮後的 200 只省約 9.5 KB（實測：wire 9484 B、304 為 0 B）。
      `verify-headers.mjs` 保留這項檢查但標記為「已知例外」、不計入失敗。
```

這一步讓 Task 8 動到第 5 個檔案，Files 清單已列入。

Step 6: CLAUDE.md Build constraints

`- \`vite.build.assetsInlineLimit: 0\` keeps every script external.` 開頭那一條（到 `whatever crept in.` 為止）換成：

```markdown
- `vite.build.assetsInlineLimit: 0` keeps every script external, which is what lets `script-src` in
  `public/_headers` stay free of `'unsafe-inline'`. Raising the limit inlines small scripts like
  `Nav.astro`'s and CSP will block them in production — not in CI, since `astro preview` doesn't apply
  `_headers`. AdSense does not need `'unsafe-inline'`; the inline script that once forced it was
  Cloudflare JS Detections, now disabled at the zone via API (see `docs/specs/monetization.md` R10/D5).
  The two `sha256-…` sources in `script-src` allow the two inline snippets Cloudflare's Google tag
  gateway injects at the edge (browser UAs only). They live in `INLINE_SCRIPT_HASHES`
  (`scripts/lib/csp.mjs`); `verify:headers` re-hashes them daily with a browser UA and fails when
  Google changes the snippet — update both `_headers` and that constant then.
```

Step 7: CLAUDE.md 的 npm test 說明

先跑 `npm test 2>&1 | grep "^# tests"` 取得測試總數 N。把 `npm test           # 283 unit tests covering scripts/lib/ (` 的 `283` 換成 N，並在同一個括號清單的最後一項 `rehype-article-blocks.mjs 風琴與框的 HTML 改寫)` 之前插入四行（縮排與前後行一致）：

```
                    # post-frontmatter.mjs pre-commit 的分類／封面檢查 +
                    # llms-article.mjs 線上驗證取受測文章 +
                    # csp.mjs CSP 期望值與 _headers 一致性、內聯 script hash +
                    # robots-cache.mjs robots.txt 快取未過期與漂移的分類 +
```

Step 8: AGENTS.md

`- \`astro.config.mjs\` 的 \`vite.build.assetsInlineLimit: 0\` 與 \`cssCodeSplit: false\`` 那一條（到「的內聯 script。」為止）換成：

```markdown
- `astro.config.mjs` 的 `vite.build.assetsInlineLimit: 0` 與 `cssCodeSplit: false`
  是 load-bearing 的，不要當成待最佳化的設定。前者讓所有 script 保持外部化，
  `public/_headers` 的 `script-src` 才能不帶 `'unsafe-inline'`；調高這個值會讓
  `Nav.astro` 這類 script 被內聯，在正式站被 CSP 擋下（CI 的 `astro preview` 不套用
  `_headers`，看不出來）。
```

Step 9: 檢查

Run: `grep -n "unsafe-inline" CLAUDE.md AGENTS.md docs/specs/seo-perfection.md docs/specs/monetization.md`
Expected: 每一處都是「已收回／不帶」的敘述、style-src 的說明，或 R10 的歷史實測紀錄，沒有「目前帶著」的說法。

Step 10: Commit

```bash
git add docs/specs/monetization.md docs/specs/seo-perfection.md CLAUDE.md AGENTS.md docs/SEO_TODO.md
git commit -m "docs: CSP 與 JS Detections 現況同步到 spec 與 agent 指南（#70）"
```

---

## 收尾（主對話，不屬於任何 task）

- 開 PR，body 以 `Closes #72`、`Closes #37` 關掉完整修完的兩張；#64、#47、#70、#74 只修了部分，PR body 列出修了哪幾條，合併後在各 issue 勾掉對應項並留言。
- 合併部署後跑 `npm run verify:headers` 與 `npm run verify:robots`，確認 CSP 與「內聯 script 與 CSP 放行的 hash 一致」兩項轉 PASS；再用 Chrome 開一篇文章頁，確認 console 沒有 `script-src` 違規、`window.google_tag_manager` 存在且有 GA4 collect 請求送出。
- 在 #75 留言：zone 上 `/.webmcp/bridge.js` 已由 Cloudflare 預設注入（`data-packs="c2pa,mcp-server-client"`），站主沒有主動開；它預設會帶 session credentials 探測同源 `/mcp`。
