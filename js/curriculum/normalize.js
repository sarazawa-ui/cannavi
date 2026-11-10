// ===== 科目名の正規化・照合ロジック =====
// 履修便覧（必修判定の根拠）とシラバス（授業詳細）は別々に作られており、
// 科目番号（25UARC2211）とシラバス内部ID（110810150）は一致しない。
// そのため「正規化した科目名 + 学部 + 学科 + 学年 + 対象年度」で照合する。
// 曖昧一致（部分一致・編集距離）だけでは自動確定しない。

// 新旧字体・異体字の寄せ表（照合時のみ使用。表示は正式名称のまま）
const VARIANT_MAP = {
  '髙': '高', '﨑': '崎', '濵': '浜', '嶋': '島', '桒': '桑',
  '眞': '真', '廣': '広', '學': '学', '圖': '図', '應': '応',
  '單': '単', '藝': '芸', '縣': '県', '國': '国', '氣': '気',
  '槇': '槙', '瀨': '瀬', 'steuer': 'steuer'
};

// ローマ数字（NFKCで吸収しきれない小文字系・囲み系も明示的に寄せる）
const ROMAN_MAP = {
  'ⅰ': 'I', 'ⅱ': 'II', 'ⅲ': 'III', 'ⅳ': 'IV', 'ⅴ': 'V',
  'ⅵ': 'VI', 'ⅶ': 'VII', 'ⅷ': 'VIII', 'ⅸ': 'IX', 'ⅹ': 'X'
};

/**
 * 厳密キー: NFKC正規化 + 空白除去 + 異体字寄せ + 英大文字化
 * 全角/半角（ＣＡＤ→CAD）、ローマ数字（Ⅰ→I）、全角数字はNFKCが吸収する。
 */
export function strictKey(name) {
  if (!name) return '';
  let s = String(name).normalize('NFKC');
  s = s.replace(/[ⅰ-ⅹ]/g, ch => ROMAN_MAP[ch] || ch);
  s = s.replace(/[\s\u3000\u00a0]/g, '');
  s = s.replace(/[髙﨑濵嶋桒眞廣學圖應單藝縣國氣槇瀨]/g, ch => VARIANT_MAP[ch] || ch);
  return s.toUpperCase();
}

/**
 * 緩いキー: 厳密キーからさらに
 *  - 括弧書き（（2年次演習）など）を除去
 *  - 中黒・ハイフン・スラッシュを除去
 * 「決定的な正規化」であって、部分一致やスコアリングではない。
 */
export function looseKey(name) {
  let s = strictKey(name);
  s = s.replace(/[（(][^）)]*[）)]/g, '');
  s = s.replace(/[・･\-‐‑‒–—―/／,、]/g, '');
  return s;
}

/**
 * 履修便覧の1科目に対して、シラバス側の候補を照合する。
 * @returns {{entries: object[], method: string, confidence: number, verified: boolean}}
 */
export function matchSyllabusEntries(binranName, syllabusEntries) {
  const sk = strictKey(binranName);
  const exact = syllabusEntries.filter(e => strictKey(e.name) === sk);
  if (exact.length > 0) {
    // 同名複数はクラス分け（担当教員違い）。照合そのものは確定。
    return { entries: exact, method: 'exact_normalized_name', confidence: 1, verified: true };
  }

  const lk = looseKey(binranName);
  const loose = syllabusEntries.filter(e => looseKey(e.name) === lk);
  if (loose.length > 0) {
    return { entries: loose, method: 'normalized_paren_stripped', confidence: 0.9, verified: true };
  }

  // ここから先は曖昧一致になるため、自動確定しない（verified = false）
  const fuzzy = syllabusEntries.filter(e => {
    const k = looseKey(e.name);
    return k.length >= 4 && lk.length >= 4 && (k.startsWith(lk) || lk.startsWith(k));
  });
  if (fuzzy.length === 1) {
    return { entries: fuzzy, method: 'prefix_candidate_unconfirmed', confidence: 0.5, verified: false };
  }
  return { entries: [], method: 'no_match', confidence: 0, verified: false };
}

/**
 * 科目番号から学年・開講期を導く。
 * 根拠: 履修便覧「⑵ 一覧表について ア 科目番号について」の付与ルール
 *   〈5〉数字①は履修基準年次（学年）
 *   〈7〉数字④は開講期（前期=1,3,5 / 後期=2,4,6 / 通年・その他=0）
 * 例: 25UARC2211 → 2年次・前期
 */
export function parseCourseCode(code) {
  const m = /^(\d{2})([A-Z])([A-Z]{3})(\d)(\d{2})(\d)$/.exec(String(code || '').toUpperCase());
  if (!m) return null;
  const termDigit = Number(m[6]);
  let semester = 'その他';
  if ([1, 3, 5].includes(termDigit)) semester = '前期';
  else if ([2, 4, 6].includes(termDigit)) semester = '後期';
  else if (termDigit === 0) semester = '通年・その他';
  return {
    entryYearShort: m[1],
    level: m[2],
    departmentCode: m[3],
    grade: Number(m[4]),
    categoryCode: m[5],
    termDigit,
    semester
  };
}

/** 入学年度と対象年度から学年を求める（休学・留年は考慮しない標準進度） */
export function gradeFromYears(entryYear, academicYear) {
  return academicYear - entryYear + 1;
}
