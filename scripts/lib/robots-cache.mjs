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
  // 以 max-age 近似邊緣快取的 TTL，前提是 public/_headers 對 robots.txt 只設 max-age。
  // 若日後加了較短的 s-maxage，邊緣實際的 TTL 就是 s-maxage，這裡要改成看 s-maxage，
  // 否則會把該 FAIL 的副本降成 WARN。
  if (maxAge === null || age > maxAge) return 'stale-overdue';
  return 'edge-stale';
}
