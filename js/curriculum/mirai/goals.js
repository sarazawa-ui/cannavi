// ===== 学びの診断：将来像 =====
//
// 内容は別ツール「ミライ履修」の app.js にあった goals をそのまま使う。
// こちらで将来像を足したり、tags の対応を変えたりしていない。
// tags は axes.js の関心の軸（I01〜I20）と対応する。

export const GOALS_SOURCE = {
  source: '別ツール「ミライ履修」app.js の goals',
  approvedBy: '利用者',
  approvedOn: '2026-11-20'
};

export const GOALS = [
  {
    id: 'data',
    title: 'データで、課題を解決したい',
    sub: 'IT・データ分析 / 企画・リサーチ',
    tags: ['I11', 'I12'],
    skills: 'データを読み解く力・論理的思考',
    future: '根拠をもとに改善を提案する仕事'
  },
  {
    id: 'society',
    title: '人や社会の役に立ちたい',
    sub: '公共・地域 / 教育・支援',
    tags: ['I01', 'I06', 'I10', 'I19'],
    skills: '社会制度の理解・対話と調査',
    future: '地域の課題や人の困りごとに向き合う仕事'
  },
  {
    id: 'business',
    title: 'ビジネスを動かしたい',
    sub: '経営・マーケティング / 金融',
    tags: ['I02', 'I03', 'I04'],
    skills: '経済・経営の基礎・分析と発信',
    future: '顧客や組織の課題を見つけ、事業を育てる仕事'
  },
  {
    id: 'world',
    title: '世界とつながりたい',
    sub: '語学・異文化 / 国際協力',
    tags: ['I07', 'I09'],
    skills: '異文化理解・言語による表現',
    future: '異なる背景の人と協働する仕事'
  },
  {
    id: 'making',
    title: 'ものづくりに関わりたい',
    sub: '設計・研究 / 技術開発',
    tags: ['I13', 'I14', 'I15', 'I17', 'I18'],
    skills: '科学的な理解・設計と検証',
    future: '技術や研究を通じて新しい価値を生む仕事'
  },
  {
    id: 'undecided',
    title: 'まだ決まっていない',
    sub: '興味を見つけるところから',
    tags: [],
    skills: '興味を言葉にする力・探究する力',
    future: '授業での体験から、自分に合う方向を発見'
  }
];

export function getGoal(id) {
  return GOALS.find(g => g.id === id) || null;
}

// ----- 授業形式 -----
//
// 関西大学が公開している「授業方法」の区分をそのまま使う。
// こちらで分類し直していない。値は detail の teachingType に入っている。
// 京都産業大学（対面／遠隔のみ）と武庫川女子大学（自由記述）は
// 講義か演習かを公開していないため、この絞り込みは出さない。

export const TEACHING_TYPES = [
  { id: 'lecture', label: '講義（座学）', match: '講義' },
  { id: 'seminar', label: '演習', match: '演習' },
  { id: 'lab', label: '実験・実習・製図', match: '実験・実習・製図' },
  { id: 'language', label: '外国語科目', match: '外国語科目' }
];

/** 授業方法の原文から区分を1つ返す。当てはまらなければ null（＝区分なし） */
export function teachingTypeOf(raw) {
  if (!raw) return null;
  // 「<春>\n\n講義（対面型）」のように開講期が前に付くことがある
  const text = String(raw).replace(/^\s*<[^>]*>\s*/, '');
  const hit = TEACHING_TYPES.find(t => text.includes(t.match));
  return hit ? hit.id : null;
}

/** 授業方法の原文が対面かオンデマンドか。分からなければ null */
export function deliveryOf(raw) {
  if (!raw) return null;
  if (String(raw).includes('オンデマンド')) return 'オンデマンド配信';
  if (String(raw).includes('対面')) return '対面';
  return null;
}
