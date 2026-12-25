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
    //
    // core: true  … 中核語。1つ以上当たらないと候補にしない
    // core: false … 補助語。点数を足すだけで、単独では候補にならない
    //
    // 語は1つも減らしていない。他の分野でも使われる語だけを補助語に移した。
    // weight と minScore は、もとの表（2/2/1/1・minScore 2）を2倍にしたもの。
    // 判定の強弱はもとのままで、補助語だけでは届かないようにしている。
    //
    // 「プログラム」「ネットワーク」は1語だと技術用語と一般語が混ざるため補助語にした。
    // そのままだと「コンピュータネットワークの基礎」「情報処理」のような本物まで
    // 落ちてしまうので、技術用法でだけ使われる複合語を中核語に足している。
    // 足した語はすべて、関西大学の到達目標の原文に実在する形。こちらで考えた語ではない。
    keywordGroups: [
      { label: "プログラミング", core: true, weight: 4, terms: [
        "プログラミング", "コーディング", "ソフトウェア開発", "Python", "Java", "C言語", "アルゴリズム",
        // 「プログラム」の技術用法。原文の例：
        //   「アルゴリズムをプログラム言語で実装する」
        //   「設計した制御器をプログラムとして実装できる」
        //   「プログラムの仕組み、データの取扱いに関する基本的な考え方を理解する」
        // 一般用法（国際協力プログラム／アドベンチャープログラム）はこの形を取らない。
        "プログラム言語", "プログラムを作成", "プログラムを読み",
        "プログラムとして記述", "プログラムとして実装", "プログラムの仕組み"
      ] },
      { label: "データベース・ネットワーク", core: true, weight: 4, terms: [
        "データベース", "データ構造", "情報システム", "情報セキュリティ",
        // 「ネットワーク」の技術用法。原文の例：
        //   「コンピュータネットワーク上で行われている情報のやり取り」
        //   「無線通信ネットワークの基礎理論」
        //   「ネットワークアプリケーション」
        // 一般用法（ネットワーク社会／相互協力ネットワーク）はこの形を取らない。
        "コンピュータネットワーク", "通信ネットワーク", "ネットワークアプリケーション"
      ] },
      // ニューラルネットワークは単独で十分に技術的なので、独立した中核グループにした
      // （データ分析・AI に入れると点数が足りず候補にならないため）。
      { label: "ニューラルネットワーク", core: true, weight: 4, terms: ["ニューラルネットワーク"] },
      { label: "データ分析・AI", core: true, weight: 2, terms: ["データ分析", "機械学習", "人工知能", "統計解析"] },
      { label: "システム設計・開発手法", core: true, weight: 2, terms: ["システム設計", "要件定義", "ソフトウェア工学", "システム開発"] },
      // 補助語。もとの表にあった語のうち、他の意味でも広く使われるもの。
      //   プログラム   … 運動プログラム・研修プログラム・アドベンチャープログラム
      //   ネットワーク … 人的ネットワーク・ネットワーク組織
      //   AI          … 2文字のため英文の explain / available / training などにも当たる
      //                  （関西大学 商学科で実測：到達目標1,846件中138件が "ai" を含み、
      //                    本当にAI・人工知能の話だったのは12件だけ）
      { label: "プログラム・ネットワーク・AI", core: false, weight: 1, terms: ["プログラム", "ネットワーク", "AI"] },
    ],
    minScore: 4, // この点数以上の科目だけをおすすめに出す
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
  let coreHits = 0;
  for (const g of occupation.keywordGroups) {
    const hit = g.terms.find((t) => text.includes(normalize(t)));
    if (hit) {
      score += g.weight;
      reasons.push({ group: g.label, term: hit, snippet: snippetAround(learningGoalsRaw, hit), core: Boolean(g.core) });
      if (g.core) coreHits += 1;
    }
  }

  // 中核語（core: true）を持つ表では、中核語に1つも当たらない科目は候補にしない。
  // 補助語だけの一致は 0点にして落とす。
  // core を1つも書いていない表は、これまでどおり点数だけで判定する。
  const hasCoreGroup = occupation.keywordGroups.some((g) => g.core);
  if (hasCoreGroup && coreHits === 0) return { score: 0, reasons: [], coreHits: 0 };

  return { score, reasons, coreHits };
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
