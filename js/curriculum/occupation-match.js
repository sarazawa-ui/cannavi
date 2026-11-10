// 将来の職業 → おすすめ科目（シラバスの「到達目標」から判定）
// AIの推測は使わない。職業ごとのキーワード表と、シラバス「到達目標」の原文との照合だけで決める。
// 照合に使う文章は「到達目標」のみ（科目名・単位数・担当教員などでは判定しない）。
//
// ----------------------------------------------------------------
// キーワード表の扱いについて
// ----------------------------------------------------------------
// このファイルに置く表は「人が確認・承認したもの」だけ。
// 承認済みの表がある職業だけ、おすすめを計算して表示する。
// 表が無い職業は、こちらで語を作って埋めたりせず、
// 画面に「キーワード表が未承認のため判定できません」と出す。
//
// 表を追加するときは OCCUPATIONS に 1件足すだけでよい。
//   id        … js/data.js の careers[].id と同じ値にする（画面の職業カードと対応づけるため）
//   source    … その表の根拠にした公的資料等（URLまたは資料名）
//   approvedBy / approvedOn … 確認した人と日付
// ----------------------------------------------------------------

export const OCCUPATIONS = [
  {
    id: "engineer",
    name: "エンジニア",
    // 出典・承認: 利用者から提供されたキーワード表（サンプルとして提示されたもの）
    source: "利用者提供",
    approvedBy: "利用者",
    approvedOn: null,
    // 各グループ：terms のどれか1つが到達目標に含まれていれば、そのグループは「一致」。
    // 同じグループの語が何回出ても加点は1回だけ。
    keywordGroups: [
      { label: "プログラミング", weight: 2, terms: ["プログラミング", "プログラム", "コーディング", "ソフトウェア開発", "Python", "Java", "C言語", "アルゴリズム"] },
      { label: "データベース・ネットワーク", weight: 2, terms: ["データベース", "ネットワーク", "データ構造", "情報システム", "情報セキュリティ"] },
      { label: "データ分析・AI", weight: 1, terms: ["データ分析", "機械学習", "人工知能", "AI", "統計解析"] },
      { label: "システム設計・開発手法", weight: 1, terms: ["システム設計", "要件定義", "ソフトウェア工学", "システム開発"] },
    ],
    minScore: 2, // この点数以上の科目だけをおすすめに出す
  },
];

const normalize = (s) =>
  s
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, " ")
    .toLowerCase();

// 到達目標の中から、一致した語を含む1文を取り出す（画面に「理由」として出す原文の一部）
function snippetAround(raw, term) {
  const sentences = raw.split(/(?<=[。．\n])/);
  const t = normalize(term);
  return (sentences.find((s) => normalize(s).includes(t)) ?? "").trim();
}

export function scoreCourse(learningGoalsRaw, occupation) {
  if (!learningGoalsRaw || !learningGoalsRaw.trim()) return null; // 到達目標が取得できていない科目は判定しない
  const text = normalize(learningGoalsRaw);
  let score = 0;
  const reasons = [];
  for (const g of occupation.keywordGroups) {
    const hit = g.terms.find((t) => text.includes(normalize(t)));
    if (hit) {
      score += g.weight;
      reasons.push({ group: g.label, term: hit, snippet: snippetAround(learningGoalsRaw, hit) });
    }
  }
  return { score, reasons };
}

// 利用者が選んだ職業（複数可）から、おすすめ科目を作る
export function recommendCourses(courses, selectedOccupationIds, { limit = 20 } = {}) {
  const selected = OCCUPATIONS.filter((o) => selectedOccupationIds.includes(o.id));
  const results = [];
  for (const c of courses) {
    let best = null;
    for (const occ of selected) {
      const r = scoreCourse(c.learning_goals_raw, occ);
      if (r && r.score >= occ.minScore && (!best || r.score > best.score)) best = { ...r, occupation: occ.name };
    }
    if (best) results.push({ course: c, ...best });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ----- 画面から使うヘルパー -----

/** 承認済みキーワード表を持つ職業。無ければ null（＝判定できない） */
export function getOccupation(occupationId) {
  return OCCUPATIONS.find(o => o.id === occupationId) || null;
}

/** 承認済みキーワード表を持つ職業IDの一覧 */
export function approvedOccupationIds() {
  return OCCUPATIONS.map(o => o.id);
}
