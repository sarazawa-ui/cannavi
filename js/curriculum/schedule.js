// ===== 開講曜日・時限・開講期の正規化 =====
//
// 大学によって「月1・2」「月曜1〜2限」「月1,2」「MON 1-2」など表記が違うため、
// 公式情報の文字列をこのモジュールで内部表現に変換する。
// ここで推測はしない。読み取れなかった場合は空配列を返し、呼び出し側が
// 「曜日・時限を確定できません」として扱う。
//
// 内部表現:
//   schedule: [{ dayOfWeek: 'monday', day: '月', periods: [1, 2] }, ...]
//   1科目が週に複数回開講される場合は要素が複数になる。
//   1コマが複数時限にまたがる場合は periods が複数になる。

export const DAY_CODES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export const DAY_JP = {
  monday: '月', tuesday: '火', wednesday: '水',
  thursday: '木', friday: '金', saturday: '土', sunday: '日'
};

export const DAY_FROM_JP = {
  '月': 'monday', '火': 'tuesday', '水': 'wednesday',
  '木': 'thursday', '金': 'friday', '土': 'saturday', '日': 'sunday'
};

const DAY_FROM_EN = {
  MON: 'monday', MONDAY: 'monday', TUE: 'tuesday', TUES: 'tuesday', TUESDAY: 'tuesday',
  WED: 'wednesday', WEDNESDAY: 'wednesday', THU: 'thursday', THUR: 'thursday', THURS: 'thursday',
  THURSDAY: 'thursday', FRI: 'friday', FRIDAY: 'friday', SAT: 'saturday', SATURDAY: 'saturday',
  SUN: 'sunday', SUNDAY: 'sunday'
};

// ----- 開講期 -----

export const SEMESTER_CODES = {
  FIRST: 'first',
  SECOND: 'second',
  FULL_YEAR: 'full_year',
  INTENSIVE: 'intensive',
  UNKNOWN: 'unknown'
};

export const SEMESTER_LABELS = {
  first: '前期',
  second: '後期',
  full_year: '通年',
  intensive: '集中',
  unknown: '未確定'
};

/** 公式表記（前期／春学期／後期／秋学期／通年／集中 …）を内部コードに寄せる */
export function toSemesterCode(text) {
  const s = String(text || '').normalize('NFKC');
  if (!s) return SEMESTER_CODES.UNKNOWN;
  if (/集中/.test(s)) return SEMESTER_CODES.INTENSIVE;
  if (/通年/.test(s)) return SEMESTER_CODES.FULL_YEAR;
  if (/前期|春学期|春期|第1学期|第一学期|1st|spring/i.test(s)) return SEMESTER_CODES.FIRST;
  if (/後期|秋学期|秋期|第2学期|第二学期|2nd|fall|autumn/i.test(s)) return SEMESTER_CODES.SECOND;
  return SEMESTER_CODES.UNKNOWN;
}

/** その開講期の授業が、指定学期の時間割に出るか（通年は前期・後期の両方に出る） */
export function isInSemester(semesterCode, targetCode) {
  if (!targetCode) return true;
  if (semesterCode === SEMESTER_CODES.FULL_YEAR) return true;
  return semesterCode === targetCode;
}

// ----- 曜日・時限 -----

function toHalfWidthDigits(s) {
  return s.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

/**
 * 「月1・2」「月曜1〜2限」「月1,2」「MON 1-2」「水1/水2」などを解析する。
 * 範囲記号（- ~ 〜 −）は連続、区切り記号（・ , 、 / ）は列挙として扱う。
 *
 * @param {string} text
 * @returns {{dayOfWeek: string, day: string, periods: number[]}[]} 読めなければ []
 */
export function parseScheduleText(text) {
  if (!text) return [];
  const s = toHalfWidthDigits(String(text).normalize('NFKC').toUpperCase());

  const dayPattern = '[月火水木金土日]|MONDAY|MON|TUESDAY|TUES|TUE|WEDNESDAY|WED|THURSDAY|THURS|THUR|THU|FRIDAY|FRI|SATURDAY|SAT|SUNDAY|SUN';
  const re = new RegExp(
    `(${dayPattern})\\s*(?:曜日|曜)?\\s*(?:PERIOD|P)?\\s*(\\d+(?:\\s*[-~〜−・,、/]\\s*\\d+)*)\\s*(?:限|時限|講時|コマ)?`,
    'g'
  );

  const bucket = new Map(); // dayOfWeek -> Set(periods)
  let m;
  while ((m = re.exec(s))) {
    const raw = m[1];
    const dayOfWeek = DAY_FROM_JP[raw] || DAY_FROM_EN[raw];
    if (!dayOfWeek) continue;

    const periods = expandPeriodList(m[2]);
    if (!periods.length) continue;

    if (!bucket.has(dayOfWeek)) bucket.set(dayOfWeek, new Set());
    periods.forEach(p => bucket.get(dayOfWeek).add(p));
  }

  return DAY_CODES
    .filter(d => bucket.has(d))
    .map(d => ({
      dayOfWeek: d,
      day: DAY_JP[d],
      periods: [...bucket.get(d)].sort((a, b) => a - b)
    }));
}

/** 「1-3」→[1,2,3] / 「1・3」→[1,3] / 「1-2,5」→[1,2,5] */
export function expandPeriodList(blob) {
  if (!blob) return [];
  const tokens = String(blob).match(/\d+|[-~〜−]|[・,、/]/g);
  if (!tokens) return [];

  const out = [];
  let pending = null;
  let isRange = false;

  for (const t of tokens) {
    if (/^\d+$/.test(t)) {
      const n = Number(t);
      if (isRange && pending != null) {
        const [lo, hi] = pending <= n ? [pending, n] : [n, pending];
        for (let i = lo; i <= hi; i += 1) out.push(i);
        isRange = false;
        pending = n;
      } else {
        out.push(n);
        pending = n;
      }
    } else if (/[-~〜−]/.test(t)) {
      isRange = true;
    }
  }
  return [...new Set(out)].filter(n => n >= 1 && n <= 12).sort((a, b) => a - b);
}

// ----- 表示用 -----

/** [1,2,4] → "1・2・4限" / 連続はまとめて "1〜3限" */
export function formatPeriods(periods) {
  if (!periods || !periods.length) return '';
  const groups = [];
  let start = periods[0];
  let prev = periods[0];
  for (let i = 1; i <= periods.length; i += 1) {
    const cur = periods[i];
    if (cur !== prev + 1) {
      groups.push(start === prev ? `${start}` : (prev - start === 1 ? `${start}・${prev}` : `${start}〜${prev}`));
      start = cur;
    }
    prev = cur;
  }
  return groups.join('・') + '限';
}

/** schedule → "月1・2限 ／ 木3限" */
export function formatSchedule(schedule) {
  if (!schedule || !schedule.length) return '';
  return schedule.map(s => `${s.day}${formatPeriods(s.periods)}`).join(' ／ ');
}

/** 連続する時限のかたまりに分割する（時間割で縦に結合して描くため） */
export function toBlocks(schedule) {
  const blocks = [];
  (schedule || []).forEach(slot => {
    const ps = [...slot.periods].sort((a, b) => a - b);
    let start = ps[0];
    let prev = ps[0];
    for (let i = 1; i <= ps.length; i += 1) {
      const cur = ps[i];
      if (cur !== prev + 1) {
        blocks.push({ dayOfWeek: slot.dayOfWeek, day: slot.day, startPeriod: start, span: prev - start + 1 });
        start = cur;
      }
      prev = cur;
    }
  });
  return blocks;
}

/** schedule に含まれる総コマ数 */
export function countPeriods(schedule) {
  return (schedule || []).reduce((a, s) => a + s.periods.length, 0);
}

/**
 * 履修便覧の開講形態マークを週コマ数に変換する。
 * 出典: 履修便覧「エ 開講期について」の凡例
 *   ○ 週1回開講 ／ ◎ 週2回又は週1回2時限連続開講 ／ ⑤ 週5時限開講 ／ ⑥ 週6時限開講
 * どの曜日・時限かまでは書かれていないため、コマ数だけを取り出す。
 */
export const TERM_MARK_PATTERNS = {
  '○': { weeklyPeriods: 1, pattern: 'single', label: '週1回開講' },
  '◎': { weeklyPeriods: 2, pattern: 'double', label: '週2回、または週1回2時限連続開講' },
  '⑤': { weeklyPeriods: 5, pattern: 'five', label: '週5時限開講' },
  '⑥': { weeklyPeriods: 6, pattern: 'six', label: '週6時限開講' }
};

export function parseTermMark(mark) {
  return TERM_MARK_PATTERNS[mark] || null;
}
