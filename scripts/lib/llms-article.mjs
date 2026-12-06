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
