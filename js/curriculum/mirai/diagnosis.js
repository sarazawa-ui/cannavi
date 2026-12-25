// ===== 学びの診断：判定 =====
//
// 選んだ将来像・関心・学び方から、おすすめの授業を並べる。
// 判定はシラバス「到達目標」の原文と、承認済みキーワード表（axes.js）との
// 照合だけで行う。科目名・担当教員・単位数では判定しない。
// 到達目標が公開されていない授業は判定できないものとして扱い、推測で埋めない。
//
// 配点は別ツール「ミライ履修」の score() と同じ考え方にそろえた。
//   関心    … 5点
//   将来像  … 3点（将来像に結びつく関心の軸）
//   学び方  … 2点
// 同じ軸が何度当たっても加点は1回だけ（scoreCourse の仕組みによる）。

import { scoreCourse } from '../occupation-match.js';
import { AXES } from './axes.js';
import { getGoal, teachingTypeOf } from './goals.js';

export const WEIGHTS = { interest: 5, goal: 3, learning: 2 };

const axisOf = (tag) => AXES.find(a => a.tag === tag) || null;

/**
 * 1科目を判定する。当たった軸と、その根拠になった到達目標の一文を返す。
 * 1つも当たらなければ null。
 */
export function judgeCourse(course, answers) {
  const raw = course.learning_goals_raw;
  if (!raw) return null;

  const goal = getGoal(answers.goal);
  const goalTags = goal ? goal.tags : [];

  // 将来像の軸は、関心として直接選ばれていれば関心として数える（二重に数えない）
  const interests = answers.interests || [];
  const learnings = answers.learnings || [];
  const goalOnly = goalTags.filter(t => !interests.includes(t));

  const picked = [
    ...interests.map(tag => ({ tag, kind: 'interest' })),
    ...goalOnly.map(tag => ({ tag, kind: 'goal' })),
    ...learnings.map(tag => ({ tag, kind: 'learning' }))
  ];

  let score = 0;
  const matched = [];
  for (const { tag, kind } of picked) {
    const axis = axisOf(tag);
    if (!axis) continue;
    const r = scoreCourse(raw, { keywordGroups: axis.keywordGroups });
    // axes.js はすべて中核グループを持つので、中核語に当たらなければ 0点になる
    if (!r || r.score < 3) continue;
    score += WEIGHTS[kind];
    const core = r.reasons.find(x => x.core) || r.reasons[0];
    matched.push({ tag, kind, axis: axis.axis, term: core ? core.term : '', snippet: core ? core.snippet : '' });
  }

  if (!matched.length) return null;
  return { score, matched };
}

/**
 * おすすめの一覧を作る。
 *
 * @param {Array}  courses  learning_goals_raw と teaching_type_raw を付けた授業
 * @param {object} answers  { goal, interests[], learnings[], formats[] }
 * @param {object} [opts]   { limit }
 */
export function recommend(courses, answers, { limit = 20 } = {}) {
  const formats = answers.formats || [];

  const results = [];
  for (const c of courses) {
    // 授業形式は点数ではなく絞り込み。公開されていない授業は除外しない。
    if (formats.length) {
      const t = teachingTypeOf(c.teaching_type_raw);
      if (t && !formats.includes(t)) continue;
    }
    const judged = judgeCourse(c, answers);
    if (judged) results.push({ course: c, ...judged });
  }

  results.sort((a, b) =>
    b.score - a.score ||
    b.matched.length - a.matched.length ||
    String(a.course.title).localeCompare(String(b.course.title), 'ja'));

  // 同じ科目名がクラス違いで何枚も並ぶと読みにくいので、科目名で1件にまとめる。
  // まとめるのは表示だけで、判定そのものは1科目ずつ行っている。
  const seen = new Set();
  const unique = results.filter(r => !seen.has(r.course.title) && seen.add(r.course.title));

  return { all: results, shown: unique.slice(0, limit), uniqueCount: unique.length };
}
