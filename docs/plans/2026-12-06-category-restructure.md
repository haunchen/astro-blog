# 文章分類重整 Implementation Plan

Goal: 把 7 個分類重整成 6 個：新增 `ai`（AI 實戰），`raspberry-pi` 併入 `hardware`、`tech-news` 併入 `ai`，並同步 repo 與 vault 兩端的分類定義。

Done when: `npm test`、`npm run check:posts`、`npm run build`、`npm run verify:seo` 全綠；`dist/category/` 底下恰好有 `ai/ devops/ flutter/ hardware/ n8n/ tools/` 六個目錄（加上 `index.html` 與對應 `.md`），沒有 `raspberry-pi/`、`tech-news/`；`public/_redirects` 有 4 條分類轉址；`rg -n "raspberry-pi|tech-news" src scripts/lib/vault-post.mjs scripts/subset-fonts.mjs` 只剩 tag 相關的命中；vault 的 tutorial 筆記 `category` 值全部落在新的 6 個名稱內。

Architecture: 分類是 `src/content.config.ts` 的 Zod enum，顯示名稱集中在 `src/utils/site-meta.ts`（`CATEGORIES` 口語名稱、`CATEGORY_BADGE_LABEL` 短標籤），OG 圖字型子集靠 `scripts/subset-fonts.mjs` 的 `CATEGORY_LABELS` 撐字；vault 端分類名稱經 `scripts/lib/vault-post.mjs` 的 `CATEGORY_MAP` 轉成 slug。文章網址不含分類，所以只有分類頁需要 301。

Tech Stack: Astro v5 content collections、Zod、node:test、Cloudflare Pages `_redirects`。

Spec: `docs/specs/site-pages.md`

Context: `CONTEXT.md`

範圍說明：
- 使用者說的「vault 的 tag list」，在 vault 裡實際對應的是 frontmatter skill 規格與模板中的分類選項清單（`99-Template/tag-whitelist.md` 是主題 tag 白名單，不含分類，本計畫不動它）。
- `scripts/lib/frontmatter.mjs` 的 `mapCategory` 屬於一次性的 WordPress WXR 匯入器，吃的是 WP nicename，不在本次範圍。
- `style-preview.html`、`src/pages/404.astro`、`src/pages/articles.astro`、首頁 `HOME` 的 title／description 裡的主題敘述（「架站部署」「樹莓派」）是概括說法，不是分類清單，不改：它們描述的主題仍然成立，改首頁 title 牽動 SEO，不在這次範圍。
- `docs/specs/content-migration.md` 的分類列舉屬於 WP 遷移當時的紀錄，不改。
- 改短標籤會讓移動分類的文章 OG 圖內容改變、檔名雜湊跟著換，這是預期行為。

## Global Constraints

- 新分類定義（slug｜口語名稱 `CATEGORIES`｜短標籤 `CATEGORY_BADGE_LABEL`｜vault 名稱），`CATEGORIES` 依此順序排列：
  - `n8n`｜n8n 自動化｜n8n｜n8n
  - `ai`｜AI 實戰｜AI｜AI 實戰
  - `devops`｜架站與伺服器｜DevOps｜架站與伺服器
  - `flutter`｜Flutter｜Flutter｜Flutter 開發
  - `hardware`｜硬體與嵌入式｜硬體｜硬體與嵌入式
  - `tools`｜效率工具｜工具｜效率工具
- Zod enum 順序：`['n8n', 'ai', 'devops', 'flutter', 'hardware', 'tools']`
- 移除的 slug：`raspberry-pi`、`tech-news`。
- 文章網址不變；改 `category` 不算內容變動，不加 `changelog`、不動 `updated`。
- 改檔一律用 Edit／Write，不用 sed -i 或腳本改寫（vault 有 pre-* hook）。
- 短標籤與口語名稱是兩套，刻意分開，不合併（短標籤的字元集由 `subset-fonts.mjs` 撐 OG 圖字型）。
- 不寫沿革註記（「本次新增」「原為 X」「YYYY-MM-DD 改」這類）到程式碼註解、文件或 vault 筆記。
- Canonical host 是 non-www，轉址目的地一律用相對路徑。

---

### Task 1: vault 分類名稱對應表

Review: deep

Files:
- Modify: `scripts/lib/vault-post.mjs`（`CATEGORY_MAP` 與其上方註解）
- Test: `scripts/lib/vault-post.test.mjs`

Interfaces:
- Consumes: 無
- Produces: `mapCategory(raw: unknown): string | null`，簽名不變；只認 Global Constraints 列出的 6 個 vault 名稱與 6 個 slug，其餘回 `null`

Done when: `node --test scripts/lib/vault-post.test.mjs` 全綠，且 `mapCategory('工具與應用')`、`mapCategory('Raspberry Pi')`、`mapCategory('科技新聞')` 回 `null`。

Step 1: 寫失敗的測試

把 `scripts/lib/vault-post.test.mjs` 開頭四個 `mapCategory` 測試（標題分別是「同一概念的中英文寫法映射到同一個 slug」「大小寫與前後空白不影響比對」「硬體維護對應到 hardware」「科技新聞與 tech-news 都對應到 tech-news」）整段換成下面三個；「認不得的值與非字串一律回 null」那個測試保留：

```js
test('mapCategory：vault 名稱與 slug 都映射到同一個 slug', () => {
  assert.equal(mapCategory('n8n'), 'n8n');
  assert.equal(mapCategory('AI 實戰'), 'ai');
  assert.equal(mapCategory('ai'), 'ai');
  assert.equal(mapCategory('架站與伺服器'), 'devops');
  assert.equal(mapCategory('devops'), 'devops');
  assert.equal(mapCategory('Flutter 開發'), 'flutter');
  assert.equal(mapCategory('flutter'), 'flutter');
  assert.equal(mapCategory('硬體與嵌入式'), 'hardware');
  assert.equal(mapCategory('hardware'), 'hardware');
  assert.equal(mapCategory('效率工具'), 'tools');
  assert.equal(mapCategory('tools'), 'tools');
});

test('mapCategory：大小寫與前後空白不影響比對', () => {
  assert.equal(mapCategory('  DevOps  '), 'devops');
  assert.equal(mapCategory('ai 實戰'), 'ai');
});

test('mapCategory：已退場的分類名稱回 null，逼落地前重新歸類', () => {
  assert.equal(mapCategory('工具與應用'), null);
  assert.equal(mapCategory('架站與部署'), null);
  assert.equal(mapCategory('Raspberry Pi'), null);
  assert.equal(mapCategory('raspberry-pi'), null);
  assert.equal(mapCategory('硬體維護'), null);
  assert.equal(mapCategory('科技新聞'), null);
  assert.equal(mapCategory('tech-news'), null);
});
```

同檔 `validData()` 裡的 fixture 改成新名稱（`transformPost` 期望的 `category: 'hardware'` 不變）：

```js
    category: '硬體與嵌入式',
```

（取代原本的 `    category: '硬體維護',`）

Step 2: 跑測試確認失敗

Run: `node --test scripts/lib/vault-post.test.mjs`
Expected: FAIL（`mapCategory('AI 實戰')` 回 null、`mapCategory('工具與應用')` 回 'tools' 等）

Step 3: 寫最小實作

`scripts/lib/vault-post.mjs` 中，把從 `/**\n * vault 分類 → repo 分類 slug。` 起到 `CATEGORY_MAP` 的 `]);` 為止整段換成：

```js
/**
 * vault 分類 → repo 分類 slug。
 *
 * key 一律是正規化後（trim + 小寫）的值。vault 名稱與 slug 兩種寫法都認，
 * 其他一律不認：舊分類名（工具與應用、Raspberry Pi、科技新聞……）對到新分類不是一對一，
 * 回 null 讓 sync-from-vault 擋下，比默默塞進某個分類安全。
 *
 * 加分類時，content.config.ts、site-meta.ts 兩處與 subset-fonts.mjs 要一起改，
 * vault 端的分類選項（frontmatter skill 規格）也要同步。
 */
const CATEGORY_MAP = new Map([
  ['n8n', 'n8n'],
  ['ai 實戰', 'ai'],
  ['ai', 'ai'],
  ['架站與伺服器', 'devops'],
  ['devops', 'devops'],
  ['flutter 開發', 'flutter'],
  ['flutter', 'flutter'],
  ['硬體與嵌入式', 'hardware'],
  ['hardware', 'hardware'],
  ['效率工具', 'tools'],
  ['tools', 'tools'],
]);
```

Step 4: 跑測試確認通過

Run: `node --test scripts/lib/vault-post.test.mjs`
Expected: PASS

Step 5: Commit

```bash
git add scripts/lib/vault-post.mjs scripts/lib/vault-post.test.mjs
git commit -m "refactor(vault-post): 分類對應表改為新的六個分類"
```

---

### Task 2: schema enum 與文章歸類

Review: deep

Files:
- Modify: `src/content.config.ts`（`category: z.enum(...)`）
- 另改 14 篇文章 index.md 的 category 行（完整路徑清單見 Step 2；同一種一行機械改動，不受 5 檔門檻限制，因為 enum 與資料必須在同一個 commit 一起改，否則 build 會壞）

Interfaces:
- Consumes: 無
- Produces: `category` enum 值 `'n8n' | 'ai' | 'devops' | 'flutter' | 'hardware' | 'tools'`

Done when: `npm run check:posts` 綠、`npx astro sync` 無錯，且 `rg -n '^category: "(raspberry-pi|tech-news)"' src/content/posts` 無輸出。

Step 1: 改 enum

`src/content.config.ts` 的 posts schema 中：

```ts
        category: z.enum(['n8n', 'flutter', 'devops', 'raspberry-pi', 'tools', 'hardware', 'tech-news']),
```

換成：

```ts
        category: z.enum(['n8n', 'ai', 'devops', 'flutter', 'hardware', 'tools']),
```

Step 2: 改文章 frontmatter

每篇只改 `category:` 那一行，其他欄位（含 `updated`、`changelog`）不動。

改成 `category: "ai"`（11 篇）：
- `src/content/posts/claude-code-cross-session-messaging/index.md`（原 `"tools"`）
- `src/content/posts/claude-code-antigravity-cli-subagent/index.md`（原 `"tools"`）
- `src/content/posts/embeddinggemma-2-chinese-retrieval-mac/index.md`（原 `"tools"`）
- `src/content/posts/edge-ai-accelerator-sizing/index.md`（原 `"raspberry-pi"`）
- `src/content/posts/google-new-opensource-too-gemini-cli-providing-a-large-amount-of-free-quota/index.md`（原 `"tools"`）
- `src/content/posts/meta-muse-gemini-remote-signup/index.md`（原 `"tools"`）
- `src/content/posts/kicad-mcp-autoroute/index.md`（原 `"tools"`）
- `src/content/posts/n8n-skills-claude-ai-skill-pack-tutorial/index.md`（原 `"tools"`）
- `src/content/posts/gemini-4-argon-release/index.md`（原 `"tech-news"`）
- `src/content/posts/qwen-image-mac-ssd-streaming/index.md`（原 `"tools"`）
- `src/content/posts/mcp-server-skills-claude-code/index.md`（原 `"tools"`）

改成 `category: "hardware"`（2 篇，原 `"raspberry-pi"`）：
- `src/content/posts/raspberry-pi-gpio-high-frequency-noise/index.md`
- `src/content/posts/raspberry-pi-gpio-software-debounce-guide/index.md`

改成 `category: "devops"`（1 篇，原 `"raspberry-pi"`）：
- `src/content/posts/nfs-version-nfs4-nfs3-io-blocking/index.md`

維持 `"tools"` 不動：`hinet-github-slow-cloudflare-warp`、`obs-recording-file-too-large`、`samsung-wallet-nfc-access-card-function-unlocked-supported-devices-and-complete-setup-guide`、`threads-data-export-tutorial`、`test-markdown-rendering`。

這 14 篇的原值都是雙引號寫法（`category: "tools"` 這種），新值照樣用雙引號。

Step 3: 驗證

Run: `npm run check:posts && npx astro sync && rg -n '^category: "?(raspberry-pi|tech-news)' src/content/posts`
Expected: 前兩個指令成功；`rg` 無輸出（exit 1）

Run: `rg -c '^category: "?ai"?$' src/content/posts`
Expected: 共 11 個檔各 1

Step 4: Commit

```bash
git add src/content.config.ts src/content/posts
git commit -m "refactor(content): 分類 enum 改為六個，文章重新歸類"
```

---

### Task 3: 顯示名稱、導覽與 OG 字型

Files:
- Modify: `src/utils/site-meta.ts`（`CATEGORY_BADGE_LABEL`、`categoryBadgeLabel()` 註解、`CATEGORIES`、`HEADER_NAV`、`FOOTER_COLS`）
- Modify: `scripts/subset-fonts.mjs`（`CATEGORY_LABELS`）
- Modify: `docs/specs/site-pages.md`（R14、R15 的分類連結敘述）

Interfaces:
- Consumes: Task 2 的 enum 值
- Produces: `CATEGORIES`（6 項，順序見 Global Constraints）、`categoryLabel()`、`categoryBadgeLabel()`，簽名不變

Done when: `npm run build` 成功，`ls dist/category` 顯示 `ai ai.md devops devops.md flutter flutter.md hardware hardware.md index.html n8n n8n.md tools tools.md`（另有 `index.md` 亦可），且 `dist/index.html` 含 `href="/category/ai/"`、不含 `/category/raspberry-pi/` 與 `/category/tech-news/`。

Step 1: 改短標籤

`src/utils/site-meta.ts` 的 `CATEGORY_BADGE_LABEL` 整個物件換成：

```ts
const CATEGORY_BADGE_LABEL: Record<string, string> = {
  'n8n': 'n8n',
  'ai': 'AI',
  'devops': 'DevOps',
  'flutter': 'Flutter',
  'hardware': '硬體',
  'tools': '工具',
};
```

同檔 `categoryBadgeLabel()` 上方註解的第一段：

```ts
 * 短標籤（'DevOps'、'Raspberry Pi'）。
 *
 * 與下方的 categoryLabel()（口語名稱，'架站部署'、'樹莓派'）是兩套不同的顯示名稱，
```

換成：

```ts
 * 短標籤（'DevOps'、'AI'）。
 *
 * 與下方的 categoryLabel()（口語名稱，'架站與伺服器'、'AI 實戰'）是兩套不同的顯示名稱，
```

Step 2: 改口語名稱與順序

`CATEGORIES` 整段換成：

```ts
export const CATEGORIES = [
  { slug: 'n8n', label: 'n8n 自動化' },
  { slug: 'ai', label: 'AI 實戰' },
  { slug: 'devops', label: '架站與伺服器' },
  { slug: 'flutter', label: 'Flutter' },
  { slug: 'hardware', label: '硬體與嵌入式' },
  { slug: 'tools', label: '效率工具' },
] as const;
```

Step 3: 改導覽

`HEADER_NAV` 的文章下拉中：

```ts
      { href: '/category/raspberry-pi/', label: 'Raspberry Pi' },
```

換成：

```ts
      { href: '/category/ai/', label: 'AI 實戰' },
```

`FOOTER_COLS` 第一欄中：

```ts
    { href: '/category/tech-news/', label: '科技新聞' },
```

換成：

```ts
    { href: '/category/ai/', label: 'AI 實戰' },
```

Step 4: 改 OG 字型字元集

`scripts/subset-fonts.mjs`：

```js
const CATEGORY_LABELS = 'n8nFlutterDevOpsRaspberry Pi工具硬體科技新聞';
```

換成：

```js
const CATEGORY_LABELS = 'n8nAIFlutterDevOps工具硬體';
```

Step 5: 改 spec

`docs/specs/site-pages.md` R14 Description 中：

```
Raspberry Pi→`/category/raspberry-pi/`
```

換成：

```
AI 實戰→`/category/ai/`
```

（R15 只寫「兩欄策展連結」、沒有逐條列出，不需改。）frontmatter 的 `last_modified: 2026-07-02` 改為 `last_modified: 2026-12-06`。

Step 6: 驗證

Run: `npm run build && ls dist/category && grep -c 'href="/category/ai/"' dist/index.html && ! grep -q 'category/raspberry-pi/\|category/tech-news/' dist/index.html && echo CLEAN`
Expected: build 成功；`ls` 列出 6 個分類目錄與其 `.md`；grep 計數 ≥ 1；最後印出 `CLEAN`

Step 7: Commit

```bash
git add src/utils/site-meta.ts scripts/subset-fonts.mjs docs/specs/site-pages.md
git commit -m "refactor(site-meta): 新分類的顯示名稱、導覽連結與 OG 字型字元"
```

---

### Task 4: 舊分類頁轉址與列舉分類的文案

Files:
- Modify: `public/_redirects`
- Modify: `src/pages/category/index.astro`（`pageName`、`description`）
- Modify: `src/pages/llms.txt.ts`（Answer Capsule 的主題句）
- Modify: `public/AGENTS.md`（主題行）
- Modify: `AGENTS.md`、`README.md`、`CLAUDE.md`（category enum 列舉）

Interfaces:
- Consumes: Task 2 的 enum 值、Task 3 的 `CATEGORIES`
- Produces: 無

Done when: `npm run build && npm run verify:seo` 綠；`rg -n "raspberry-pi|tech-news" AGENTS.md README.md CLAUDE.md` 無輸出；`public/_redirects` 含 4 條 `/category/` 轉址。

Step 1: 加轉址

`public/_redirects` 檔尾追加：

```
# 分類合併：raspberry-pi 併入 hardware、tech-news 併入 ai。分類頁的 .md 變體一起轉。
/category/raspberry-pi/    /category/hardware/    301
/category/raspberry-pi.md  /category/hardware.md  301
/category/tech-news/       /category/ai/          301
/category/tech-news.md     /category/ai.md        301
```

Step 2: 分類總覽頁文案

`src/pages/category/index.astro`：

```ts
const pageName = '文章分類｜依主題瀏覽 n8n、架站、Flutter 與樹莓派';
```

換成：

```ts
const pageName = '文章分類｜依主題瀏覽 n8n、AI、架站與 Flutter';
```

`description` 中的 `n8n 自動化、架站部署、Flutter、開發工具、樹莓派、硬體維護與科技新聞` 換成 `n8n 自動化、AI 實戰、架站與伺服器、Flutter、硬體與嵌入式、效率工具`（替換後全長 136 字元，落在 verify-seo 的 120–160）。

Step 3: llms.txt Answer Capsule

`src/pages/llms.txt.ts`：

```ts
    `> ${SITE.name}是${SITE.author}經營的技術部落格，主題涵蓋 n8n 自動化、Flutter 跨平台開發、`,
    '> DevOps／架站部署、樹莓派應用與開發工具。作者本職為系統整合工程師，文章皆為本人實際操作、',
```

換成：

```ts
    `> ${SITE.name}是${SITE.author}經營的技術部落格，主題涵蓋 n8n 自動化、AI 工具與本機模型實測、`,
    '> 架站與伺服器、Flutter 跨平台開發、硬體與嵌入式。作者本職為系統整合工程師，文章皆為本人實際操作、',
```

其後兩行（適合讀者）不動。

Step 4: public/AGENTS.md

```
主題：n8n 自動化、Flutter 跨平台開發、DevOps／架站部署、樹莓派、開發工具
```

換成：

```
主題：n8n 自動化、AI 實戰、架站與伺服器、Flutter 跨平台開發、硬體與嵌入式、效率工具
```

Step 5: 開發文件的 enum 列舉

`AGENTS.md`：

```
category: enum        # 必填，n8n | flutter | devops | raspberry-pi | tools | hardware | tech-news
```

換成：

```
category: enum        # 必填，n8n | ai | devops | flutter | hardware | tools
```

`README.md`：`n8n / flutter / devops / raspberry-pi / tools / hardware / tech-news` 換成 `n8n / ai / devops / flutter / hardware / tools`。

`CLAUDE.md` 的：

```
`title` ≤ 60 chars, `description` ≤ 160 chars, `category` enum (n8n, flutter, devops, raspberry-pi, tools,
hardware, tech-news), `cover` is a required `image()`.
```

換成：

```
`title` ≤ 60 chars, `description` ≤ 160 chars, `category` enum (n8n, ai, devops, flutter, hardware,
tools), `cover` is a required `image()`.
```

（只改這兩行的 enum 部分，行尾接續的 `Optional: ...` 文字保留原樣。）

同檔 Commands 區的 `npm test           # 283 unit tests covering scripts/lib/ ...`：Task 1 把四個 `mapCategory` 測試換成三個，總數變成 282。先跑 `npm test 2>&1 | grep '^# tests'` 取得實際數字，把 `283` 改成該數字。

Step 6: 驗證

Run: `npm test && npm run build && npm run verify:seo`
Expected: 全綠

Run: `grep -c '^/category/' public/_redirects`
Expected: `4`

Step 7: Commit

```bash
git add public/_redirects src/pages/category/index.astro src/pages/llms.txt.ts public/AGENTS.md AGENTS.md README.md CLAUDE.md
git commit -m "refactor(category): 舊分類頁 301 轉址並更新列舉分類的文案"
```

---

### Task 5: vault 的分類選項清單

vault 路徑：`~/obsidian-vault/`（symlink，實體為 `/Volumes/Data_1T/Obsidian/frank-second-brain`）。vault 由自動備份 commit，本 task 不在 vault 做 git 操作。

Files:
- Modify: `/Volumes/Data_1T/Obsidian/frank-second-brain/.claude/skills/frontmatter/references/full-spec.md`（tutorial 欄位說明中的 `category` 條目）
- Modify: `/Volumes/Data_1T/Obsidian/frank-second-brain/.claude/skills/frontmatter/SKILL.md`（tutorial 範例的 category 行）
- Modify: `/Volumes/Data_1T/Obsidian/frank-second-brain/.claude/commands/update-tutorial-frontmatter.md`（「欄位對應規則」的 category 判斷）
- Modify: `/Volumes/Data_1T/Obsidian/frank-second-brain/30-Areas/社群經營/多平台發布策略.md`（frontmatter 範例的 category 註解）

Interfaces:
- Consumes: Global Constraints 的 vault 名稱
- Produces: 無

Done when: `rg -n "工具與應用|架站與部署|硬體維護|科技新聞|Raspberry Pi /" ~/obsidian-vault/.claude/skills/frontmatter ~/obsidian-vault/.claude/commands/update-tutorial-frontmatter.md ~/obsidian-vault/30-Areas/社群經營/多平台發布策略.md` 無輸出。

Step 1: full-spec.md

```
- `category`：選填，可選值：`n8n`, `Flutter 開發`, `Raspberry Pi`, `工具與應用`, `架站與部署`, `硬體維護`, `科技新聞`（對應 astro-blog repo 的 enum，映射表在 repo `scripts/lib/vault-post.mjs`；新增分類要兩邊一起改）
```

換成：

```
- `category`：選填，可選值：`n8n`, `AI 實戰`, `架站與伺服器`, `Flutter 開發`, `硬體與嵌入式`, `效率工具`（對應 astro-blog repo 的 enum，映射表在 repo `scripts/lib/vault-post.mjs`；新增分類要兩邊一起改）。歸類看讀者從哪個主題找進來：AI 工具、代理與本機模型歸 AI 實戰；伺服器、部署、NAS、網路服務歸架站與伺服器；樹莓派、電路、UPS 這類實體硬體歸硬體與嵌入式；其餘桌面軟體與生活工具歸效率工具
```

Step 2: SKILL.md

```
category: n8n/Flutter 開發/Raspberry Pi/工具與應用/架站與部署
```

換成：

```
category: n8n/AI 實戰/架站與伺服器/Flutter 開發/硬體與嵌入式/效率工具
```

Step 3: update-tutorial-frontmatter.md

```
- `category` 根據內容判斷：n8n / Flutter 開發 / Raspberry Pi / 工具與應用 / 架站與部署
```

換成：

```
- `category` 根據內容判斷：n8n / AI 實戰 / 架站與伺服器 / Flutter 開發 / 硬體與嵌入式 / 效率工具
```

Step 4: 多平台發布策略.md

```
category:                    # n8n / Flutter 開發 / Raspberry Pi / 工具與應用 / 架站與部署
```

換成：

```
category:                    # n8n / AI 實戰 / 架站與伺服器 / Flutter 開發 / 硬體與嵌入式 / 效率工具
```

Step 5: 驗證

Run: 上方 Done when 的 `rg` 指令
Expected: 無輸出

---

### Task 6: vault 教學筆記的分類值

Review: deep

每個檔只改 frontmatter 的 `category:` 那一行，值不加引號（照 vault 慣例），其他欄位（含 `updated`）不動。路徑皆相對於 `~/obsidian-vault/`。`n8n` 分類的筆記不動。

Files:
- Modify: 39 個 vault 教學筆記的 category 行，完整清單見 Step 1–4（路徑相對於 /Volumes/Data_1T/Obsidian/frank-second-brain/；同一種一行機械改動，不受 5 檔門檻限制）

Interfaces:
- Consumes: Task 1 的 `mapCategory`（驗證用）
- Produces: 無

Done when: `node scripts/sync-from-vault.mjs` 的 dry-run 報告中沒有任何一筆 `category 無對應`。

Step 1: 改成 `AI 實戰`

- `30-Areas/內容創作/02-已發布/n8n-skills技術解密系列/AI技能包開源實戰/n8n-skills-claude-ai-skill-pack-tutorial.md`（原 tools）
- `30-Areas/內容創作/02-已發布/Antigravity-agy子代理實測/claude-code-antigravity-cli-subagent.md`
- `30-Areas/內容創作/02-已發布/Claude-Code-跨session訊息/Claude-Code-跨session訊息-實際使用筆記.md`
- `30-Areas/內容創作/02-已發布/EmbeddingGemma2中文檢索實測/embeddinggemma-2-chinese-retrieval-mac.md`
- `30-Areas/內容創作/02-已發布/Meta-Muse-Gemini遠端註冊/meta-muse-gemini-remote-signup.md`
- `30-Areas/內容創作/02-已發布/Skills-over-MCP/mcp-server-skills-claude-code.md`
- `30-Areas/內容創作/02-已發布/邊緣AI加速器選型/edge-ai-accelerator-sizing.md`（原 Raspberry Pi）
- `30-Areas/內容創作/02-已發布/Gemini-4-Argon發布/gemini-4-argon-release.md`（原 科技新聞）
- `30-Areas/內容創作/01-撰寫中/KiCad-MCP-Claude-Code/Claude-Code接KiCad10畫PCB.md`
- `30-Areas/內容創作/01-撰寫中/Qwen-Image-Mac-SSD串流/qwen-image-mac-ssd-streaming.md`
- `30-Areas/內容創作/01-撰寫中/MyMoneyBook-AI滲透測試/叫AI替記帳App做滲透測試.md`（原 AI 應用）
- `30-Areas/內容創作/01-撰寫中/數位第二大腦養成記錄/先記錄再讓AI幫你-我的數位第二大腦長出來的過程.md`
- `30-Areas/內容創作/01-撰寫中/NSA後量子密碼與AI破解/nsa-post-quantum-ai-cryptanalysis.md`（原 科技新聞）

Step 2: 改成 `效率工具`

- `30-Areas/內容創作/02-已發布/Threads資料匯出教學/threads-data-export-tutorial.md`（原 tools）
- `20-Side/threads-wrapped/Threads資料匯出教學.md`
- `30-Areas/內容創作/02-已發布/HiNet-GitHub下載慢-WARP/hinet-github-slow-cloudflare-warp.md`
- `30-Areas/內容創作/02-已發布/OBS錄影編碼/obs-recording-file-too-large.md`
- `30-Areas/內容創作/01-撰寫中/markitdown-工具介紹/markitdown-WordPress文章.md`

Step 3: 改成 `架站與伺服器`

- `30-Areas/內容創作/02-已發布/Node.js記憶體優化-geoip-lite/nextjs-geoip-memory-optimization.md`（原 devops）
- `20-Side/short-link-tracker/Node.js 記憶體優化實戰.md`
- `30-Areas/內容創作/02-已發布/Zeabur資安事件借鏡/zeabur-incident-permission-blast-radius.md`
- `30-Areas/內容創作/02-已發布/Synology-Drive日誌中心循環/synology-drive-log-center-disk-thrashing.md`
- `30-Areas/內容創作/02-已發布/WordPress-Cache-優化系列/Cloudflare-Cache-Rules/cloudflare-cache-rules-wordpress.md`
- `30-Areas/內容創作/02-已發布/WordPress-Cache-優化系列/Nginx-Cache/nginx-cache-wordpress.md`
- `30-Areas/內容創作/02-已發布/Zeabur-Nginx反向代理/zeabur-nginx-subdomain-to-subdirectory.md`
- `30-Areas/內容創作/02-已發布/Zeabur停止營運搬家教學/zeabur-shutdown-migration-guide.md`
- `30-Areas/內容創作/02-已發布/資安事件應變-PHP-Node-Railway/security-incidents-php2shell-nodejs-railway.md`
- `30-Areas/內容創作/02-已發布/NFS4轉NFS3解決IO阻塞/nfs-version-nfs4-nfs3-io-blocking.md`（原 Raspberry Pi）
- `30-Areas/內容創作/01-撰寫中/Cloudflare-Tunnel教學/用-Cloudflare-Tunnel-讓外網連到你的-localhost.md`
- `30-Areas/內容創作/01-撰寫中/Cloudflare-Zero-Trust-One-Agent/cloudflare-zero-trust-one-agent-passwordless.md`
- `30-Areas/內容創作/01-撰寫中/Nginx-SSL憑證設定/Nginx-SSL-憑證設定完整教學.md`
- `30-Areas/內容創作/01-撰寫中/Telegram-Bot-Webhook-vs-Polling/Telegram-Bot-Webhook-vs-Polling-差異與設定.md`（原 工具與應用；Webhook 需要對外的伺服器端點，歸架站與伺服器）

Step 4: 改成 `硬體與嵌入式`

- `30-Areas/內容創作/02-已發布/UPS電池更換系列/APC-Back-UPS-650/APC-Back-UPS-650-電池更換教學.md`
- `30-Areas/內容創作/02-已發布/UPS電池更換系列/CyberPower-CP1000PFCLCDa/CyberPower-CP1000PFCLCDa-電池更換教學.md`
- `30-Areas/內容創作/02-已發布/UPS電池更換系列/UPS電池選購指南/UPS電池選購指南.md`
- `30-Areas/內容創作/02-已發布/UPS電池更換系列/科風-WAR-1000AP/科風-WAR-1000AP-電池更換教學.md`
- `30-Areas/內容創作/02-已發布/樹莓派GPIO雜訊系列/硬體篇-電路解決干擾/raspberry-pi-gpio-high-frequency-noise.md`
- `30-Areas/內容創作/02-已發布/樹莓派GPIO雜訊系列/軟體篇-Debounce演算法/raspberry-pi-gpio-software-debounce-guide.md`
- `30-Areas/內容創作/01-撰寫中/PiShrink樹莓派映像檔瘦身/PiShrink-樹莓派映像檔瘦身工具教學.md`

Step 5: 驗證

Run:

```bash
V=$(realpath ~/obsidian-vault); grep -rl --include='*.md' '^type: *tutorial' "$V" | grep -v '/\.\|99-Template' | while IFS= read -r f; do grep -m1 '^category:' "$f"; done | sort | uniq -c
```

Expected: 只出現 `category: n8n`、`category: AI 實戰`、`category: 架站與伺服器`、`category: 硬體與嵌入式`、`category: 效率工具`，以及沒有 category 的空行或空值（未填分類的既有筆記）。`多平台發布策略.md` 是 type: tutorial 的範例檔，會多出一行 `category:                    # n8n / AI 實戰 / ...`，屬正常。

Run: `node scripts/sync-from-vault.mjs 2>&1 | grep -c "category 無對應"`
Expected: `0`

---

### Task 7: 整體驗收

Files: 無

Done when: 下列指令全部成功。

Step 1: 全套檢查

Run: `npm test && npm run check:posts && npm run check:functions && npm run build && npm run verify:seo`
Expected: 全綠

Step 2: 分類頁與篇數

Run: `ls dist/category && grep -oE 'category-(name|count)[^>]*>[^<]+' dist/category/index.html`
Expected: 6 個分類目錄（ai、devops、flutter、hardware、n8n、tools）；篇數依序為 n8n 自動化 16、AI 實戰 11、架站與伺服器 13、Flutter 4、硬體與嵌入式 6、效率工具 4（`test-markdown-rendering` 是草稿，不計）

Step 3: 舊分類殘留

Run: `rg -n "raspberry-pi|tech-news" src scripts/lib/vault-post.mjs scripts/subset-fonts.mjs public/_redirects`
Expected: 只剩 `public/_redirects` 的轉址來源與 tag 相關的命中（`/tag/raspberry-pi/` 這類），沒有分類用途的命中
