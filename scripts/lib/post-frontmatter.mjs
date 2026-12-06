import path from 'node:path';

/**
 * 文章分類的允許值。Astro 端的權威是 src/content.config.ts 的 category z.enum，
 * 這裡是給 pre-commit 用的同一份清單：content.config.ts 要經過 Astro 的
 * astro:content 才載入得了，秒級的 hook 讀不到它。兩份靠
 * post-frontmatter.test.mjs 的比對綁住，改一邊沒改另一邊，npm test 會紅。
 */
export const POST_CATEGORIES = ['n8n', 'ai', 'devops', 'flutter', 'hardware', 'tools'];

const REQUIRED_FIELDS = ['title', 'description', 'date', 'category', 'cover'];

const isPresent = (value) => value !== undefined && value !== null && value !== '';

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
    if (!isPresent(data[field])) reasons.push(`缺少 ${field}`);
  }
  if (typeof data.description === 'string' && data.description !== '') {
    const len = data.description.length;
    if (len < 120 || len > 160) reasons.push(`description 長度為 ${len} 字，須介於 120–160`);
  }
  if (isPresent(data.category) && typeof data.category !== 'string') {
    reasons.push('category 必須是字串');
  } else if (typeof data.category === 'string' && data.category !== '' && !POST_CATEGORIES.includes(data.category)) {
    reasons.push(`category「${data.category}」不在允許清單（${POST_CATEGORIES.join(', ')}）`);
  }
  if (isPresent(data.cover) && typeof data.cover !== 'string') {
    reasons.push('cover 必須是字串');
  } else if (typeof data.cover === 'string' && data.cover !== '') {
    const coverPath = path.posix.join(path.posix.dirname(postFile), data.cover);
    if (!fileExists(coverPath)) reasons.push(`cover 指向的檔案不存在：${coverPath}`);
  }
  return reasons;
}
