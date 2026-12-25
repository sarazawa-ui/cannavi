// シラバス「到達目標」の原文を読み出す共通処理。
//
// 授業の判定は到達目標の原文だけで行うという方針のため、
// 複数の画面（将来像・ミライ履修）から同じ読み出しが必要になる。
// 学科ごとの detail モジュールは大きいので、必要な学科だけ遅延 import する。

const LOADERS = {
  mukogawa: () => import('./mukogawa/loader.js'),
  kansai: () => import('./kansai/loader.js'),
  kyotoSangyo: () => import('./kyotoSangyo/loader.js')
};

/**
 * シラバス原文には、表示の都合で文の途中に入った改行がある。
 * （例: 「アルゴリ\nズム」「経済学的な知識\nと教養」）
 * そのままだと語が分断されて一致しなかったり、引用文が途中で切れて読めないので、
 * 文末（。．！？）で終わっていない改行だけを詰める。文そのものは書き換えない。
 */
export function unwrapSoftBreaks(text) {
  if (!text) return null;
  return text.replace(/([^。．！？\n])\n(?![\n・＊*①-⑳])/g, '$1');
}

/**
 * 授業の一覧を受け取り、courseId → 到達目標の原文 の Map を返す。
 * 到達目標が公開されていない授業は Map に入らない（推測で埋めない）。
 *
 * @param {Array} courses  universityId と departmentId を持つ授業の配列
 * @returns {Promise<Map<string, string>>}
 */
export async function loadLearningGoals(courses) {
  return (await loadDetails(courses)).goals;
}

/**
 * 授業の一覧を受け取り、detail から必要な欄を取り出して返す。
 *   goals        … courseId → 到達目標の原文
 *   teachingType … courseId → 授業方法の原文（関西大学のみ公開）
 * 公開されていない欄は Map に入らない（推測で埋めない）。
 */
export async function loadDetails(courses) {
  const goalsByCourseId = new Map();
  const teachingTypeByCourseId = new Map();

  const byUniversity = new Map();
  for (const c of courses) {
    if (!c.universityId || !c.departmentId) continue;
    if (!byUniversity.has(c.universityId)) byUniversity.set(c.universityId, new Set());
    byUniversity.get(c.universityId).add(c.departmentId);
  }

  for (const [universityId, departmentIds] of byUniversity) {
    const loaderFor = LOADERS[universityId];
    if (!loaderFor) continue;
    const mod = await loaderFor();
    if (typeof mod.loadDetailMap !== 'function') continue;
    for (const departmentId of departmentIds) {
      const map = await mod.loadDetailMap(departmentId);
      for (const [courseId, detail] of Object.entries(map || {})) {
        if (!detail) continue;
        if (detail.learning_goals_raw) goalsByCourseId.set(courseId, detail.learning_goals_raw);
        if (detail.teachingType) teachingTypeByCourseId.set(courseId, detail.teachingType);
      }
    }
  }

  return { goals: goalsByCourseId, teachingType: teachingTypeByCourseId };
}

/**
 * 授業の配列に到達目標の原文を付けて返す。
 * 同じシラバス（courseId）がクラス違いで複数行に分かれている場合は1件にまとめる。
 */
export async function attachLearningGoals(courses) {
  const { goals, teachingType } = await loadDetails(courses);
  const unique = Array.from(new Map(courses.map(c => [c.courseId, c])).values());
  return unique.map(c => ({
    ...c,
    learning_goals_raw: unwrapSoftBreaks(goals.get(c.courseId)),
    teaching_type_raw: teachingType.get(c.courseId) || null
  }));
}
