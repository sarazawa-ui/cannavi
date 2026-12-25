// ===== 関西大学 授業データのローダー =====
//
// 武庫川女子大学と同じ構成（index / detail に分割し、学科ぶんだけ遅延ロード）。
//
// 出典:
//   科目名・時間割コード・単位・担任者・曜限 … カリキュラム検索結果
//   授業概要・到達目標・成績評価の方法／基準・評価 … 個別シラバス
//   授業時間 … 教務ガイド KAN-CAN!「授業時間割」
//
// 必修区分は公開情報から確認できていないため requiredType は 'unknown' のまま。

import { departments, academicYear, sources } from './manifest.js';
import { introVideoFor } from '../intro-video.js';

export { departments, academicYear, sources };

export const UNIVERSITY_ID = 'kansai';
export const UNIVERSITY_NAME = '関西大学';

const indexCache = new Map();
const detailCache = new Map();

export function getDepartmentMeta(departmentId) {
  return departments.find(d => d.departmentId === departmentId) || null;
}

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
 * 既存アプリの courses 配列と同じ形にする。
 * 満足度・難易度・レビューは公式情報に無いため null / 空のままにする。
 */
export function toAppCourse(entry) {
  const meta = getDepartmentMeta(entry.departmentId);
  const first = entry.schedule && entry.schedule.length ? entry.schedule[0] : null;

  return {
    // 既存UIが参照するフィールド
    id: Number('9' + entry.courseCode),   // 他大学のIDと衝突しないよう接頭辞を付ける
    title: entry.courseName,
    subtitle: entry.subtitle || (meta ? `${meta.faculty} ${meta.department}` : ''),
    category: entry.category || (meta ? meta.faculty : ''),
    university: UNIVERSITY_NAME,
    universityId: UNIVERSITY_ID,
    faculty: meta ? meta.faculty : '',
    credits: entry.credits,
    semester: entry.semester,
    year: entry.targetGrades || [],
    // 曜日・時限は公式に取得できたものだけ入れる。取れなければ null（未登録）。
    day: first ? first.day : null,
    period: first ? first.periods[0] : null,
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
    satisfaction: null,
    difficulty: null,
    semesterEnrollCount: null,
    format: null,
    classMinutes: null,
    classroom: entry.classroom,
    textbook: null,
    difficultyReason: null,
    yearNote: '',

    // 公式データ
    courseId: entry.courseId,
    facultyId: entry.facultyId,
    departmentId: entry.departmentId,
    // この科目を履修できる学部。シラバスの「学部・研究科」欄が出どころ。
    // 全学共通の区分でも、一部の学部でしか開講されない科目があるため必要。
    openFacultyIds: entry.openFacultyIds || [],
    // その学科の中で、どの専修・専攻・コースの科目表に載っているか
    openMajorIds: entry.openMajorIds || [],
    majorId: entry.majorId,
    academicYear: entry.academicYear,
    admissionYear: entry.admissionYear,
    admissionYears: [],
    targetGrades: entry.targetGrades || [],
    courseCode: entry.courseCode,
    classLabel: entry.classLabel,
    requiredType: entry.requiredType,
    semesterCode: entry.semesterCode,
    schedule: entry.schedule || [],
    scheduleStatus: entry.scheduleStatus,
    weeklyPeriods: null,
    campus: entry.campus,
    classCount: 1,
    classIndex: 1,
    syllabusUrl: entry.syllabusUrl,
    requirementSourceUrl: entry.requirementSourceUrl,
    verified: entry.verified,
    dataSource: 'official'
  };
}

/**
 * どの学科を選んでも履修対象になり得る区分。
 * 複数学部に開講されている科目（個別シラバスの「学部・研究科」欄が「法/文/経…」のように
 * 複数学部を挙げているもの）を、大学の公式表示のまま全学共通としてまとめてある。
 */
export function universityWideDepartmentIds() {
  return departments.filter(d => d.scope === 'university_wide').map(d => d.departmentId);
}

export async function loadCoursesForDepartment(departmentId) {
  const ids = [...new Set([departmentId, ...universityWideDepartmentIds()].filter(Boolean))];
  const lists = await Promise.all(ids.map(loadDepartmentIndex));
  return lists.flat().map(toAppCourse);
}
