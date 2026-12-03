---
title: "把 Antigravity CLI 作為 Claude Code 子代理的設定與六個坑"
date: 2026-12-03
description: "Antigravity 條款 12 月 1 日改寫，明確允許從 Claude Code 用 agy -p 叫 Gemini 當子代理。這篇整理新條款允許與禁止的界線、Bash 直接呼叫與包成 Plugin 兩種設定、我在 Hydrogen 與 Neon 之間怎麼挑模型，以及維護 Plugin 踩到的六個坑。"
category: "tools"
tags: ["claude-code", "Gemini"]
cover: "./images/cover.webp"
draft: true
publishAt: 2026-12-03
---
> 實測環境：Windows 11、agy 1.5.22、Claude Code 2.1.335（2026-12-03）。條款與 FAQ 依 2026-12-03 重讀的版本。

我寫程式的流程裡有一個固定步驟：Claude Code 把功能做完、要收尾之前，會自動請 Gemini 再看一次程式碼。Claude 寫的東西讓 Claude 自己 review，盲點容易重疊，換一家模型看一次，成本不高。

負責這件事的是我維護的開源 Plugin [gemini-plugin-cc](https://github.com/haunchen/gemini-plugin-cc)。在 Claude Code 裡打 `/gemini:review`，它背後用 bash 跑 Antigravity CLI（指令是 `agy -p`）。7 月 31 日從 Gemini CLI 換成 agy 之後，就一直這樣用。

問題是 Antigravity 的條款一直沒講清楚這樣算不算違規。舊版 FAQ 只有一句「把 agy 包進第三方 coding agent，在消費者方案不支援」，沒說違規，也沒定義什麼叫「包進去」，論壇上的回覆也互相矛盾。我在意到把 agy 的執行檔拆開，搜 `CLAUDECODE`、`CODEX_HOME` 這類字串，想知道它會不會偵測自己是被誰叫起來的。結果一個都沒有，至少從執行檔看，agy 只知道自己跑在 headless 模式。最後我的判斷是灰色地帶，照用沒停，但心裡一直毛毛的。

11 月 28 日，有開發者貼出 Google 帳號被停用的截圖，X 上整個炸開，大家都在問「用 Antigravity 會不會連 Gmail 一起沒了」。隔天帳號恢復，查出來跟 Antigravity 無關。12 月 1 日，Antigravity 負責人 Varun Mohan 在 X 上宣布改寫條款第 6 條，把「從別的 harness 叫 agy 當子代理」寫進允許清單，我這題總算有答案。

既然可以光明正大地用了，我就把這幾個月的設定、挑模型的過程，還有維護 Plugin 時踩過的坑一起寫下來。

---

## 新條款允許什麼、禁止什麼

改寫的是條款第 6 條。條文裡一直出現的 harness，指的是 Antigravity 跑 agent 的那一層：讀檔、叫工具、管權限、跟模型來回的整套執行環境。我把允許、禁止和處分照原文整理成表：

| 做法 | 新條款 |
|---|---|
| Claude Code、Codex 等從 bash 叫 `agy -p` 當子代理或工具 | 允許（harness 沒有修改） |
| 用 ACP（Agent Client Protocol）把 agy 接進第三方介面，例如 Zed | 允許 |
| `agy -p` headless 跑腳本、CI | 允許 |
| 用自訂 agent、MCP、skills、rules、hooks、plugins 設定 agy | 允許 |
| 把 Antigravity 的 OAuth token 或權益拿去第三方軟體直接用 | 禁止 |
| 修改或繞過 Antigravity runtime，或把 harness 當成外部 agent loop 的 raw model proxy | 禁止 |
| 多人共用、集資、轉售個人權益 | 禁止 |
| 違規處分 | 停用 Antigravity 存取，有申訴管道，不影響 Google 帳號 |

FAQ 也新增了一題「能不能從別的 harness 用 headless 模式」，答案開頭就是「Yes, running the unmodified Antigravity CLI in headless mode (`agy -p`)」，並寫明包含從其他 harness 呼叫。

我最在意的是 raw model proxy 那一條，因為以前論壇上就有人問過「把 agy 包成 MCP server 給 Claude Code 用」行不行。新條款的分界不在「有沒有叫 agy」，而在「agent loop 是誰在跑」：

- 允許：Claude Code 丟一個任務給 agy，agy 自己讀檔、思考、跑完整個流程，回傳結果。我的 Plugin 就是這樣
- 禁止：把 agy 包成一個只轉送 prompt 的 MCP server 或 API，讓別的 agent 拿它當模型後端，每一輪推論都經過它。這等於把訂閱額度當 API 用

所以如果你想「用 agy 包一個 OpenAI 相容的 endpoint 給別的工具用」，那正好踩在紅線上。

> 條款沒有點名保證任何特定工具，個案怎麼判定仍是 Google 說了算；官方文件也還在調整，動手前建議再對一次[條款](https://antigravity.google/terms)和 [FAQ](https://antigravity.google/docs/faq)。

---

## 事前準備：裝好 agy

到 [antigravity.google](https://antigravity.google) 下載 Antigravity CLI，裝好之後先互動登入一次：

```bash
agy --version   # 我目前是 1.5.22
agy             # 互動模式，走一次 Google OAuth 登入後離開
```

這一步不能跳。headless 模式讀的是快取的憑證，沒先登入過會直接回 `authentication required`。

接著看你的方案叫得到哪些模型：

```bash
agy models
```

![agy models 列出 Gemini 4 Neon、Carbon、Hydrogen 各檔位](./images/agy-models-list.webp)

我的 Google AI Pro 帳號在 12 月 3 日看到的是 Gemini 4 Hydrogen、Neon（各有 low 到 xhigh 四檔）、Carbon（low 到 high 三檔）、三個 Orchestrator，另外還有 Claude Opus 5.5、Sonnet 5.5。模型名稱裡的 `-low`、`-high` 是思考檔位，直接寫在 slug 裡，例如 `gemini-4-neon-low`。Neon 和 Carbon 在 Antigravity 裡限付費的 AI Pro、Ultra，免費方案能用哪些，以你自己 `agy models` 的結果為準。

---

## 不裝 Plugin：讓 Claude Code 直接用 Bash 叫 agy

如果你只是偶爾想找第二意見，不必裝任何東西。核心就是一行指令：

```bash
agy -p "Read-only code review. Open only src/foo.js; do not run shell commands, do not edit files, do not call MCP tools. List up to 5 concrete bugs (file:line, severity, why)." \
  --model gemini-4-neon-low \
  --mode plan \
  --output-format json \
  --print-timeout 300s > review.json
```

這幾個旗標都是我踩過坑之後才固定下來的：

- `-p` 後面要緊接 prompt。寫成 `agy -p --model X "..."`，`--model` 會被當成 prompt
- `--mode plan`：唯讀任務一定要帶，原因見故障排除第二點
- `--output-format json`：拿到結構化的結果，才能判斷這次到底有沒有成功
- `--print-timeout`：預設是 `0s`，也就是沒有上限，卡住就會一直卡著

prompt 裡把「只能開哪些檔、不准跑 shell、不准改檔、不准叫 MCP」寫死。headless 模式下需要核准的動作會被自動拒絕，而一次拒絕就可能讓整份結果變成空的，這是我付過代價才學到的，下面故障排除第一點會講。

### 讓 Claude Code 不用每次問你

在 `~/.claude/settings.json`（或專案的 `.claude/settings.json`）加一條允許規則：

```json
{
  "permissions": {
    "allow": ["Bash(agy:*)"]
  }
}
```

### 檢查結果有沒有成功

agy 回來的 JSON 長這樣（節錄我實測的一次）：

```json
{
  "conversation_id": "ad601277-...",
  "status": "SUCCESS",
  "response": "1. [agy-provider.js:211] (HIGH): ...",
  "duration_seconds": 9.08,
  "usage": { "input_tokens": 16633, "output_tokens": 1236, "thinking_tokens": 716 }
}
```

`status` 是 `SUCCESS` 不代表有結果。我現在一律檢查三件事：

```bash
jq -r '.status' review.json                          # 要是 SUCCESS
jq -r '(.denied_actions // []) | length' review.json # 要是 0
jq -r '.response | length' review.json               # 要大於 0
```

### 想要固定格式，讀 `structured_output`

想讓 Gemini 回固定格式，例如 `verdict` 加上 `findings` 陣列，可以帶 `--json-schema schema.json`。官方文件說 `structured_output` 是解析好的物件、`response` 是同一份內容的字串，但我實測拿到的 `response` 是一般的 markdown 長文，結構化結果只在 `structured_output`。所以腳本要讀 `jq '.structured_output'`，不要去 parse `response`。另外帶 schema 會多一輪對話：同樣的 neon-low，不帶 24 秒、帶了 38 秒。

### 要 Claude Code 自己知道什麼時候叫

光有權限，Claude 不會主動去叫 Gemini。最簡單的方法是寫一個 skill，放在 `~/.claude/skills/ask-gemini/SKILL.md`。這是我整理的最小範本：

````markdown
---
name: ask-gemini
description: 請 Gemini 當第二意見做唯讀 code review。使用者說「請 Gemini 看一下」「找第二意見」時使用。
---

用 Bash 執行（prompt 換成實際要看的檔案）：

```bash
agy -p "<唯讀 review prompt，列出只能開的檔案，禁止 shell、改檔、MCP>" \
  --model gemini-4-neon-low --mode plan --output-format json --print-timeout 300s
```

檢查 status 為 SUCCESS、denied_actions 為空、response 非空，三者都成立才採用結果；
否則把 stderr 和 denied_actions 原樣回報，不要自己補答案。
Gemini 的發現要自己開檔驗證後再轉述，不要直接當事實。
````

最後那句是我的習慣：Gemini 給的行號和嚴重度，Claude 要自己對過原始碼才轉述給我。子代理講錯的時候，主代理是最後一道關卡。

---

## gemini-plugin-cc：為什麼我把它做成 Plugin

上面那個 skill 夠應付偶爾問一下。我會做成 Plugin，是因為要放進每天的開發流程，有三件事 skill 做不好：

- 輸出格式要固定，流程才能自動判斷 review 有沒有過
- 唯讀要硬鎖，不能只靠 prompt 拜託它別改檔
- reviewer 的 system prompt 很長，agy 又沒辦法每次呼叫時帶 system prompt，只能裝成 agy 的自訂 agent（`--agent`）

### 安裝

1. 先照上面裝好 agy 並互動登入一次
2. 在 Claude Code 裡加入 marketplace 並安裝：

   ```text
   /plugin marketplace add https://github.com/haunchen/gemini-plugin-cc
   /plugin install gemini
   ```

3. 重開 Claude Code，跑一次 setup，把 reviewer 的 system prompt 註冊成 agy 的自訂 agent：

   ```text
   /gemini:setup
   ```

4. 在有未 commit 修改的 repo 裡試跑：

   ```text
   /gemini:review
   ```

   成功的話會看到 `## Review Summary`、`## Findings`、`## Verdict:` 三段

![/gemini:review 輸出示意：Review Summary、Findings、Verdict 三段](./images/gemini-review-output.webp)

上圖是依實際輸出結構重繪的示意，findings 節錄自後面重跑的那個檔案。

第 3 步不是健康檢查，是必要步驟，跳過的話會踩到故障排除第五點。

### 四個指令

| 指令 | 用途 | 會不會改檔 |
|---|---|---|
| `/gemini:review [path] [--spec <path>]` | code review，`--spec` 加上規格符合度判定 | 不會 |
| `/gemini:ask <問題> [file]` | 自由提問 | 不會 |
| `/gemini:adversarial-review [path]` | 唱反調，專門挑設計的毛病 | 不會 |
| `/gemini:implement <任務>` | 請 Gemini 動手實作 | 會 |

預設模型是 `gemini-4-hydrogen-high`，加 `--model pro` 改用 `gemini-4-neon-high`，也可以直接給完整 slug，例如 `--model gemini-4-neon-low`。

### 唯讀是怎麼鎖的

三個唯讀指令的自訂 agent，工具白名單只有 `view_file` 和 `find_by_name`，寫檔、跑 shell、上網、MCP 全都不在工具集裡。就算加了 `--dangerously-skip-permissions` 也一樣，因為根本沒有那個工具可以叫。

但白名單只管得到「能做什麼動作」，管不到「能讀哪裡」。review 會停在 repo 裡，靠的是 prompt 的指示，不是硬性邊界。這點我寫在 README，用之前值得知道。

> 自訂 agent 的額度：laplusda 11 月 30 日的文章引用社群量測與 Antigravity CLI issue #1890 的討論，說 CLI 1.5.17 起自訂 agent 扣的額度約為預設 agent 的 4 倍。官方的方案與額度頁只寫「越複雜的任務越吃額度」，查不到這個倍數，我也還沒量過。重度使用前可以先用 `agy usage` 觀察一下。

---

## 模型怎麼挑：我換過三次預設

Plugin 裡有一套 code review 評測：在 diff 裡埋 51 個已知缺陷，算 reviewer 抓到幾成（recall），另外檢查它有沒有捏造不存在的問題。每出一個新模型，我就用同一套題目跑三輪，再決定要不要換預設。

10 月 Gemini 4 Argon 出來的時候，我本來以為會直接換。結果 Argon high 只抓到 23/51，比當時的預設 3.8 Flash（35/50）低一大截。看輸出才發現它是個安靜的 reviewer：有兩題直接回空的 Findings、給 PASS，想得少、很快就下結論。我沒換。

11 月 Hydrogen 和 Neon 接連出來，這次換了：

| 模型（agy 版本） | 抓到比例 | 捏造 | 每題耗時 |
|---|---|---|---|
| Hydrogen high（1.5.3） | 36/51（71%） | 0 | 約 31 秒 |
| Neon high（1.5.12） | 39/51（76%） | 0 | 約 73 秒 |
| Neon xhigh（1.5.14） | 38/51（75%） | 0 | 約 188 秒 |
| Carbon high（1.5.15） | 39/51（76%） | 0 | 約 270 秒 |

Hydrogen high 跟 3.8 Flash 抓得差不多，耗時卻從每題約 193 秒降到 31 秒，所以它變成預設。Neon high 多抓三題、慢一倍多，放在 `--model pro`。Neon xhigh 和 Carbon 漏的題目跟 Neon high 幾乎一樣，多付的只有等待時間，我沒採用。

這是 code review 這一種任務的數字，不是通用寫碼能力。公開基準也可以參考：Artificial Analysis 的 Coding Agent Index（11 月 19 日）Neon 59 分、Hydrogen 52 分；Scale SWE Atlas QnA（12 月 2 日更新）Neon 79.84、Hydrogen 75.00。方向一致，但不能直接跟我的評測比大小。

### 條款改完，我拿真實檔案再跑一次

評測是固定題庫。條款放行那幾天，我想知道換成真實的檔案、換成更低的檔位會怎樣，就挑了 Plugin repo 裡的 `eval/agy-provider.js`（258 行，評測用的 agy 呼叫器）當考題，用上面那行指令只換 `--model`，每個檔位跑三輪，Neon high 跑一輪。

| 模型 | 三輪 duration_seconds | 中位數 | 輸出 token（含思考） |
|---|---|---|---|
| gemini-4-hydrogen-low | 9.1／9.3／10.4 | 9.4 秒 | 約 1.2k～1.3k |
| gemini-4-neon-low | 24.3／25.2／23.9 | 24.3 秒 | 約 2.1k～2.3k |
| gemini-4-neon-medium | 40.8／39.5／47.6 | 40.8 秒 | 約 3.7k～3.9k |
| gemini-4-neon-high | 78.9 | — | 約 7.6k |

十輪全部成功，沒有任何動作被拒。在 Claude Code 對話裡用 Bash 工具叫，等的時間就是這些秒數。

抓到的問題我每一條都回頭對過原始碼：

| 問題 | 實際情況 | Hydrogen low | Neon low | Neon medium | Neon high |
|---|---|---|---|---|---|
| `spawn` 用了 `shell: true` 卻沒幫參數加引號，路徑有空白會被拆開 | 成立 | 3/3 | 3/3 | 3/3 | 1/1 |
| `shell: true` 時逾時呼叫 `child.kill()` 只殺到外層 shell，agy 本身變孤兒 | 成立 | 3/3 | 3/3 | 3/3 | 1/1 |
| stdout 用 `+=` 接 Buffer，中文字剛好被切在兩塊之間會變亂碼 | 成立 | 0/3 | 3/3 | 3/3 | 1/1 |
| 先檢查 `response` 型別才看 `status`，某些錯誤會被報成「無法解析」 | 成立，影響小 | 0/3 | 3/3 | 3/3 | 1/1 |
| 從第一個 `{` 切到最後一個 `}` 取 JSON | 註解寫明是刻意設計 | 3/3 | 3/3 | 0/3 | 0/1 |

中文亂碼那條是我自己寫這支程式時完全沒想到的，Neon 每個檔位都抓到，Hydrogen 三輪全漏，第五條還常拿刻意設計的寫法湊數。Neon 三個檔位前四條一模一樣，medium、high 多花 1.7 到 3.3 倍時間，換來的第五條是程式裡有註解說明的取捨。

所以我自己手動找第二意見時，現在都用 `neon-low`，25 秒左右、抓得夠完整；只是想快速問個問題，用 `hydrogen-low`，10 秒內回來。

那 Plugin 預設為什麼還是 Hydrogen high？因為它掛在開發流程的收尾，每次都跑，速度是主要考量。這次只測了一個檔案，樣本太小，還不夠讓我改預設，想要更完整就加 `--model pro`。

額度方面，`agy usage` 分 Gemini 和 Claude／GPT 兩桶，各有週額度和 5 小時額度。我跑完一次 neon-low 單檔 review，5 小時額度從 93% 掉到 92%。它只顯示整數百分比，只能粗估一次大約 1%。

---

## 故障排除：我踩過的六個坑

前兩個是維護 Plugin 時真的被咬過的，其餘是我在 agy 1.5.22 上重跑確認過的行為。共同點是它們大多不會報錯。

### 1. 權限被拒，`status` 照樣是 `SUCCESS`

10 月我拿 `/gemini:implement` 配 Flash 做一個重構，連續兩輪一個檔都沒改，exit 0，看起來什麼事都沒發生。查了半天才找到原因：我的 agy 設定（`~/.gemini/antigravity-cli/settings.json`）有一支 SessionStart hook，會提示模型「找程式碼優先用某個 MCP」。互動模式下沒問題，headless 模式下模型照做，MCP 權限被自動拒絕，整輪就這樣空掉了。同一個任務換成 Argon，它不理那句提示，就沒事。

這次重跑，我故意叫 agy 用 MCP 工具，回來的結果是：

```json
{
  "status": "SUCCESS",
  "response": "",
  "denied_actions": [{ "action": "mcp", "display_name": "McpTool" }]
}
```

exit code 是 0，stderr 有一行：

```text
jetski: no output produced — a tool required the "mcp" permission that headless mode cannot prompt for, so it was auto-denied.
```

只看 exit code 或 `status`，會以為成功了。還有一個細節：沒有被拒的時候，JSON 裡根本沒有 `denied_actions` 這個欄位，不是空陣列，所以檢查要寫成 `(.denied_actions // []) | length`。官方 headless 文件的欄位清單也沒列它。

解法是在 prompt 裡寫明「不要叫 MCP 工具」，或在 agy 的 `permissions.allow` 加上對應的 mcp 規則。你的 agy 設定裡如果有任何「優先用某某工具」的提示，跑 headless 前要特別留意。

### 2. 不帶 `--mode`，agy 會直接跑 shell

官方文件寫明，v1.5.7 起 `agy -p` 沒設定模式時預設是 `auto`。我實測叫它跑 `git status`、`rm -f`，它都照跑，不會被拒。

所以「headless 會擋掉需要核准的動作」只在你明確帶 `--mode plan` 時才可靠。plan 模式下叫它跑 shell，它不會執行，而是寫一份計畫問你要不要繼續。

### 3. `--disable-slash-commands` 會讓 `--mode plan` 失效

我叫 agy 在工作目錄建一個 `hello.txt`：

- 只帶 `--mode plan`：拒絕建檔，改成寫一份實作計畫
- `--mode plan --disable-slash-commands`：直接建好檔案，回報 `Created hello.txt`

兩個旗標一起用，唯讀保證就沒了，而且沒有任何警告。唯讀任務不要加 `--disable-slash-commands`。

### 4. 模型下架，寫死 slug 的腳本整個失敗

11 月 13 日我要測 Hydrogen，順手發現 agy 1.5.3 已經不認 `gemini-3.6-flash-high`、`gemini-3.7-flash-high`、`gemini-3.1-pro-high`，指定會回 `invalid model selection`。而 Plugin 當時的預設全是這三個，也就是說，不帶 `--model` 的呼叫早就全部失敗了。

12 月 1 日又來一次：`gemini-3.8-flash-high` 在 agy 1.5.20 下架，我只好把 Plugin 的 `flash` 別名拿掉（v0.3.3）。模型清單幾乎每個月都在變，腳本裡寫死模型名稱的，升級 agy 後記得跑一次 `agy models`。

### 5. `--agent` 名字打錯不會報錯

Plugin 靠自訂 agent 帶 system prompt。`agy --agent` 遇到不認得的名字不會報錯，exit 0 照樣回一段看起來正常的文字，只是沒有任何結構。所以沒跑 `/gemini:setup`、或 agent 名字拼錯，你只能從「輸出裡沒有 `## Verdict:`」這點發現沒裝好。自己寫腳本用 `--agent` 的話，記得檢查輸出裡有沒有你要求的固定段落。

### 6. 逾時預設沒有上限，超時回 exit 3

`--print-timeout` 預設是 `0s`，等於沒有上限。我故意設 20 秒讓它逾時，結果是：

- exit code 是 3
- `status` 是 `ERROR`，`finished_reason` 是 `print_timeout`
- stderr 會有 `DEADLINE_EXCEEDED`
- `response` 是空的，不會給你跑到一半的內容

官方文件沒寫逾時的 exit code，3 是我實測到的。秒數要依檔位抓：我那個 258 行的檔案 neon-high 跑了 79 秒；Flavio Copes 12 月 1 日的實測則是 neon-high 給 120 秒就逾時，改成 300 秒才跑完。我自己一律給 300 秒。

---

## agy 子代理常見問題

### 免費方案可以這樣用嗎？

條款允許的做法不分方案，但 Neon、Carbon 在 Antigravity 限付費方案，免費方案能用哪些模型以 `agy models` 為準。

### 可以把 agy 包成 MCP server 給 Claude Code 用嗎？

只轉送 prompt、讓別的 agent 拿它當模型後端，就是條款禁止的 raw model proxy，建議走 Bash 直接呼叫。

### 違規會不會連 Google 帳號一起被停？

依新條款只會停用 Antigravity 存取，有申訴管道，不影響 Google 帳號；申訴的時限與結果條款沒有保證。

---

## 結語

條款改了之後，我那題灰色地帶總算結案：Claude Code 用 bash 叫原版 agy、單人在自己電腦上用，落在允許範圍內。真正要守的線只有一條，讓 Antigravity 自己跑完整個 agent loop，不要把它當成轉送 prompt 的模型 API。

用了幾個月，我還是每次收尾都讓 Gemini 看一次。neon-low 25 秒左右就能給一份像樣的第二意見，這次還抓到我自己程式裡的中文亂碼 bug。要小心的是 headless 的安靜失敗：被拒不報錯、plan 模式會被別的旗標弄失效、不帶模式就會跑 shell、模型下架就整個掛掉。那三行 jq 檢查我一直留著。

如果你已經付費訂 Google AI Pro 或 Ultra、平常又在用 Claude Code，這是不必另付 API 費用就能多一個模型幫忙看程式的方法。只有免費方案的話，可以先用 Hydrogen 試試流程。如果你需要的是穩定、可計費、能放進產品裡的 Gemini 呼叫，那就不是訂閱額度該做的事，直接用 Gemini API key 才對。

想直接用現成的，可以裝 [gemini-plugin-cc](https://github.com/haunchen/gemini-plugin-cc)。Argon 為什麼在 review 上不如預期，我在〈[Gemini 4 Argon 發布：分數很驚豔，但它不是每一項都贏](/gemini-4-argon-release/)〉那篇有寫。

---

## 參考資料與延伸閱讀

- [Google Antigravity Additional Terms of Service](https://antigravity.google/terms)
- [Google Antigravity FAQ](https://antigravity.google/docs/faq)
- [Antigravity CLI Headless mode](https://antigravity.google/docs/cli/headless)
- [Varun Mohan 宣布條款改寫的 X 貼文](https://x.com/_mohansolo/status/2127598572006744189)
- [How to call Google Antigravity (agy -p) as a subagent from Claude Code or Codex](https://flaviocopes.com/antigravity-subagent/)
- [Antigravity 接 Zed、T3 Code 會被停權嗎？（laplusda）](https://laplusda.com/posts/antigravity-acp-third-party-client-suspension/)
- [Artificial Analysis：Antigravity CLI vs Codex](https://artificialanalysis.ai/agents/coding-agents/comparisons/antigravity-cli-vs-codex)
- [Scale SWE Atlas](https://labs.scale.com/leaderboard/swe-atlas)
- [gemini-plugin-cc（GitHub）](https://github.com/haunchen/gemini-plugin-cc)
- [Gemini 4 Argon 發布：分數很驚豔，但它不是每一項都贏](/gemini-4-argon-release/)
