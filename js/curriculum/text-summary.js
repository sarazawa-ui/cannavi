// ===== シラバス本文の要約 =====
//
// 成績評価の要約（grading-summary.js）と同じ考え方で、規則だけで短くする。
// 文章を生成しない。原文から切り出すだけで、言い換えも補足もしない。
// 要約で落ちた分は画面の「原文を見る」で必ず読めるようにすること。

/** 文の区切り。日本語の句点と改行で切る */
const SENTENCE_END = /(?<=[。．！？])/;

/**
 * 先頭の数文だけを返す。
 * 箇条書き（①・◆・1. など）で始まる本文は、文ではなく項目の単位で切る。
 *
 * @returns {{ text: string, omitted: boolean }} omitted は省いた部分があるか
 */
export function leadSentences(raw, limit = 2) {
  if (!raw) return { text: '', omitted: false };
  const body = String(raw).trim();
  if (!body) return { text: '', omitted: false };

  // 箇条書きなら項目単位
  const bullets = body.split('\n').map(s => s.trim()).filter(Boolean);
  const isBulleted = bullets.length > 1 && bullets.filter(b => /^[①-⑳◆◇・\-*＊]|^\d+[.．)）]/.test(b)).length >= 2;
  const parts = isBulleted
    ? bullets
    : body.split(SENTENCE_END).map(s => s.trim()).filter(Boolean);

  if (parts.length <= limit) return { text: body, omitted: false };
  return { text: parts.slice(0, limit).join(isBulleted ? '\n' : ''), omitted: true };
}

/**
 * 授業計画から「第N回」の見出しだけを取り出す。
 * 回ごとの本文は落とし、1行目（見出し）だけを残す。
 * 「第N回」が無い本文では null を返す（そのときは leadSentences を使う）。
 *
 * @returns {{ count: number, items: string[] }|null}
 */
export function classPlanOutline(raw) {
  if (!raw) return null;
  const lines = String(raw).split('\n').map(s => s.trim()).filter(Boolean);

  const items = [];
  for (const line of lines) {
    // 行頭に付く記号は科目ごとにまちまち（◆ ◎ ○ ■ ・ 【 など）。まとめて読み飛ばす。
    const m = /^[◆◇◎○●■□▲△▼▽★☆・\-*＊\s【】]*第\s*([0-9０-９]{1,2})\s*回[\s　:：.．、]*(.*)$/.exec(line);
    if (!m) continue;
    const no = Number(String(m[1]).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
    const title = m[2].trim();
    items.push({ no, title });
  }
  if (items.length < 3) return null;   // 回ごとの計画になっていない本文は対象外

  return { count: items.length, items: items.map(x => `第${x.no}回　${x.title}`.trim()) };
}
