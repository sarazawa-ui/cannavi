// ===== 履修要件（必修科目）レジストリ =====
// 入学年度ごとの履修便覧を根拠にした必修判定データを束ね、
// 大学・学部・学科・入学年度・学年・開講期で問い合わせられるようにする。
//
// 重要なルール:
//  - 必修判定の根拠は「学生の入学年度に対応した履修便覧」のみ。
//  - カリキュラムマップの ◎ / ○ はディプロマ・ポリシーの重要度であり、
//    必修・選択の区分ではないため判定に使用しない。
//  - 公式資料で確認できない科目は required_type = "unknown" とし、必修一覧に出さない。

import { mukogawaArch2025 } from './mukogawa-arch-2025.js';
import { gradeFromYears } from './normalize.js';

export const curriculumDatasets = [mukogawaArch2025];

/** required_type の表示ラベル（この4種類以外は使わない） */
export const REQUIRED_TYPE_LABELS = {
  required: '必修',
  required_elective: '選択必修',
  elective: '選択',
  unknown: '不明'
};

export const SEMESTERS = ['前期', '後期'];

/** 履修便覧そのものの入口（入学年度を選んで表示するページ） */
export const BINRAN_INDEX_URL =
  'https://www.mukogawa-u.ac.jp/gakuin/syllabus/binran/binran-frame.htm';

/** 教務部「履修登録について」 */
export const REGISTRATION_GUIDE_URL =
  'https://www.mukogawa-u.ac.jp/~kyoumuka/course/index.html';

/**
 * 指定された所属・入学年度に対応するデータセットを返す。
 * 見つからない場合は null（＝必修判定の根拠がないので何も表示しない）。
 */
export function findDataset({ university, faculty, department, entryYear }) {
  return curriculumDatasets.find(d =>
    (!university || d.university === university) &&
    (!faculty || d.faculty === faculty) &&
    (!department || d.department === department) &&
    (!entryYear || d.curriculum_entry_year === Number(entryYear))
  ) || null;
}

/** 画面のフィルターに出す選択肢 */
export function getCurriculumOptions() {
  const universities = [...new Set(curriculumDatasets.map(d => d.university))];
  const faculties = [...new Set(curriculumDatasets.map(d => d.faculty))];
  const departments = [...new Set(curriculumDatasets.map(d => d.department))];
  const entryYears = [...new Set(curriculumDatasets.map(d => d.curriculum_entry_year))].sort();
  const academicYears = [...new Set(curriculumDatasets.map(d => d.academic_year))].sort();
  return { universities, faculties, departments, entryYears, academicYears, grades: [1, 2, 3, 4] };
}

/**
 * 学生が履修すべき「必修科目」だけを返す。
 *
 * 表示条件（仕様）:
 *   required_type === 'required' かつ verified === true
 *
 * curriculum_entry_year（履修要件の年度）と academic_year（実際に開講される年度）は
 * 別々に保持しているため、ここでも混同しない。
 *
 * @param {object} q
 * @param {string} q.university
 * @param {string} q.faculty
 * @param {string} q.department
 * @param {number} q.entryYear   入学年度（履修便覧の年度）
 * @param {number} q.academicYear 対象年度（開講年度）
 * @param {number} [q.grade]     学年。省略時は入学年度と対象年度から算出
 * @param {string} [q.semester]  '前期' | '後期'
 * @param {boolean} [q.includeUnverified] 検証用。true でも必修一覧には使わない
 */
export function getRequiredCourses(q) {
  const dataset = findDataset(q);
  if (!dataset) return { dataset: null, courses: [], grade: null };

  const grade = q.grade != null && q.grade !== ''
    ? Number(q.grade)
    : gradeFromYears(dataset.curriculum_entry_year, Number(q.academicYear ?? dataset.academic_year));

  let courses = dataset.courses.filter(c => c.grade === grade);

  if (!q.includeUnverified) {
    courses = courses.filter(c => c.required_type === 'required' && c.verified === true);
  }

  if (q.semester) {
    courses = courses.filter(c => c.semester === q.semester);
  }

  courses = [...courses].sort((a, b) => {
    const s = SEMESTERS.indexOf(a.semester) - SEMESTERS.indexOf(b.semester);
    if (s !== 0) return s;
    return a.course_code.localeCompare(b.course_code);
  });

  return { dataset, courses, grade };
}

/**
 * 学年内の内訳（必修 / 選択必修 / 選択 / 不明）。
 * 必修以外は一覧に出さないが、「何件を必修と判定しなかったか」を画面に示すために使う。
 */
export function getRequirementBreakdown({ university, faculty, department, entryYear, grade }) {
  const dataset = findDataset({ university, faculty, department, entryYear });
  if (!dataset) return null;
  const inGrade = dataset.courses.filter(c => c.grade === Number(grade));
  const counts = { required: 0, required_elective: 0, elective: 0, unknown: 0 };
  let unverifiedRequired = 0;
  inGrade.forEach(c => {
    counts[c.required_type] = (counts[c.required_type] || 0) + 1;
    if (c.required_type === 'required' && !c.verified) unverifiedRequired += 1;
  });
  return { total: inGrade.length, counts, unverifiedRequired };
}

export function getCourseByCode(code) {
  for (const d of curriculumDatasets) {
    const hit = d.courses.find(c => c.course_code === code);
    if (hit) return { dataset: d, course: hit };
  }
  return null;
}
