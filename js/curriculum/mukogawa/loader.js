// ===== 武庫川女子大学 授業データのローダー =====
//
// 2,856件すべてを常時読み込むと重いため、学科ごとのファイルに分けて
// 「選択中の学科 ＋ 共通教育科目 ＋ 資格課程科目」だけを遅延ロードする。
//
// 出典:
//   科目・担当教員・単位・授業内容 … 2026年度シラバス
//   必修区分・科目番号・配当年次・開講期 … 入学年度別 履修便覧
//   授業時間 … 教務部「授業について」
//   キャンパス … 教務部「キャンパスマップ」

import { departments, academicYear, admissionYears, sources } from './manifest.js';
import { introVideoFor } from '../intro-video.js';

export { departments, academicYear, admissionYears, sources };

export const UNIVERSITY_ID = 'mukogawa';
export const UNIVERSITY_NAME = '武庫川女子大学';

const SYLLABUS_HTML_BASE = 'https://www.mukogawa-u.ac.jp/~kyoumuka/syllabus/2026/html/';

const indexCache = new Map();
const detailCache = new Map();

/** 全学部・全学科の学生が履修対象になり得る区分（共通教育・資格課程） */
export function universityWideDepartmentIds() {
  return departments.filter(d => d.scope === 'university_wide').map(d => d.departmentId);
}

export function getDepartmentMeta(departmentId) {
  return departments.find(d => d.departmentId === departmentId) || null;
}

/** 学科1つぶんの授業インデックスを読み込む */
export async function loadDepartmentIndex(departmentId) {
  if (indexCache.has(departmentId)) return indexCache.get(departmentId);
  try {
    const mod = await import(`./index/${departmentId}.js`);
    indexCache.set(departmentId, mod.courses);
    return mod.courses;
  } catch {
    indexCache.set(departmentId, []);
    return [];
  }
}

/** 授業詳細（科目目的・授業内容・評価方法など）を読み込む */
/**
 * その学科の detail をまとめて返す。
 * 将来像のおすすめ判定（到達目標の原文との照合）のように、
 * 1科目ずつではなく学科ぶん全体を見たいときに使う。
 */
export async function loadDetailMap(departmentId) {
  if (!detailCache.has(departmentId)) {
    try {
      const mod = await import('./detail/' + departmentId + '.js');
      detailCache.set(departmentId, mod.details);
    } catch {
      detailCache.set(departmentId, {});
    }
  }
  return detailCache.get(departmentId);
}

export async function loadDetail(departmentId, courseId) {
  if (!detailCache.has(departmentId)) {
    try {
      const mod = await import(`./detail/${departmentId}.js`);
      detailCache.set(departmentId, mod.details);
    } catch {
      detailCache.set(departmentId, {});
    }
  }
  return detailCache.get(departmentId)[courseId] || null;
}

/**
 * 学科インデックスの1件を、既存アプリの courses 配列と同じ形にする。
 * 公式情報に無い項目（満足度・難易度・レビュー・曜日時限）は null / 空のままにし、
 * 推測で埋めない。画面側で「—」と表示する。
 */
export function toAppCourse(entry) {
  const meta = getDepartmentMeta(entry.departmentId);
  return {
    // 既存UIが参照するフィールド
    id: Number(entry.syllabusId),
    title: entry.courseName,
    subtitle: meta ? `${meta.faculty} ${meta.department}` : '',
    category: entry.category || (meta ? meta.department : ''),
    university: UNIVERSITY_NAME,
    universityId: UNIVERSITY_ID,
    faculty: meta ? meta.faculty : '',
    credits: entry.credits,
    semester: entry.semester,
    year: entry.targetGrades || [],
    day: null,
    period: null,
    professorId: null,
    instructorNames: entry.instructors || [],
    // 紹介動画。科目ごとの公式動画は公開されていないため、デモ用のサンプルを割り当てる。
    videoUrl: introVideoFor(entry.courseId || entry.courseCode).url,
    videoOrientation: introVideoFor(entry.courseId || entry.courseCode).orientation,
    videoIsSample: true,
    thumbnail: '',
    description: '',
    skills: [],
    evaluation: null,
    reviews: [],
    careerTags: [],
    // 公式情報に無いため数値を作らない
    satisfaction: null,
    difficulty: null,
    semesterEnrollCount: null,
    format: null,
    classMinutes: null,
    classroom: null,
    textbook: null,
    difficultyReason: null,
    yearNote: (entry.targetGrades || []).length ? entry.targetGrades.join('・') + '年次' : '',

    // 今回追加した公式データ
    courseId: entry.courseId,
    syllabusId: entry.syllabusId,
    facultyId: entry.facultyId,
    departmentId: entry.departmentId,
    majorId: entry.majorId,
    academicYear: entry.academicYear,
    admissionYear: entry.admissionYear,
    admissionYears: entry.admissionYears || [],
    targetGrades: entry.targetGrades || [],
    courseCode: entry.courseCode,
    requiredType: entry.requiredType,
    semesterCode: entry.semesterCode,
    schedule: entry.schedule || [],
    scheduleStatus: entry.scheduleStatus,
    weeklyPeriods: entry.weeklyPeriods,
    campus: entry.campus,
    classCount: entry.classCount,
    classIndex: entry.classIndex,
    syllabusUrl: entry.syllabusUrl || (SYLLABUS_HTML_BASE + entry.syllabusId + '.html'),
    requirementSourceUrl: entry.requirementSourceUrl,
    verified: entry.verified,
    dataSource: 'official'
  };
}

/**
 * 指定した学科の学生が履修対象になり得る授業をまとめて読み込む。
 * 学科の授業 ＋ 共通教育科目 ＋ 資格課程科目。
 */
export async function loadCoursesForDepartment(departmentId) {
  const ids = [departmentId, ...universityWideDepartmentIds()].filter(Boolean);
  const unique = [...new Set(ids)];
  const lists = await Promise.all(unique.map(loadDepartmentIndex));
  return lists.flat().map(toAppCourse);
}
