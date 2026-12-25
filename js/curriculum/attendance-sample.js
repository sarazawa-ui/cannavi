// ===== 出席のサンプル記録 =====
//
// ----------------------------------------------------------------
// これは実際の出欠ではありません
// ----------------------------------------------------------------
// 出欠は大学の学務システム（MUSESなど）にあり、ログインが必要なため取得できない。
// このファイルが作るのは、画面の動きを確かめるための見本の数字。
// 画面には必ず「サンプル」と明記し、本物の記録と取り違えられないようにすること。
//
// 同じ授業なら毎回同じ数字になるよう、科目の鍵から種を作って並びを決める。
// 乱数を直に使うと、画面を開き直すたびに数字が変わって混乱するため。

const STATUS = { PRESENT: 'present', LATE: 'late', ABSENT: 'absent' };

/** 文字列から整数の種を作る（同じ文字列なら必ず同じ値） */
function seedFrom(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 種から次の値を作る小さな疑似乱数（mulberry32） */
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 授業の開始日。前期は4月、後期は10月の最初の該当曜日あたりから */
function startDate(semesterCode) {
  return semesterCode === 'second' ? new Date(2026, 9, 1) : new Date(2026, 3, 6);
}

/**
 * 1科目ぶんのサンプル出席記録を作る。
 *
 * @param {string} key          科目を区別する文字列（科目番号や授業ID）
 * @param {object} [opts]
 * @param {number} [opts.totalClasses]  全授業回数（既定15回）
 * @param {number} [opts.heldClasses]   すでに終わった回数（既定は全体の約7割）
 * @param {string} [opts.semesterCode]  'first' | 'second'
 */
export function sampleAttendance(key, { totalClasses = 15, heldClasses, semesterCode = 'first' } = {}) {
  const next = rng(seedFrom(key));
  const held = heldClasses ?? Math.max(1, Math.round(totalClasses * (0.6 + next() * 0.25)));

  const records = [];
  const day0 = startDate(semesterCode);
  for (let i = 0; i < held; i++) {
    const v = next();
    // だいたい 出席85% / 遅刻8% / 欠席7% になるようにする
    const status = v < 0.85 ? STATUS.PRESENT : v < 0.93 ? STATUS.LATE : STATUS.ABSENT;
    const d = new Date(day0.getTime());
    d.setDate(d.getDate() + i * 7);
    records.push({
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      status
    });
  }

  const present = records.filter(r => r.status === STATUS.PRESENT).length;
  const late = records.filter(r => r.status === STATUS.LATE).length;
  const absent = records.filter(r => r.status === STATUS.ABSENT).length;
  const attended = records.length;

  return {
    present, late, absent, attended,
    remaining: Math.max(0, totalClasses - attended),
    totalClasses,
    rate: attended ? Math.round(((present + late) / attended) * 100) : 0,
    records,
    isSample: true
  };
}
