// ===== 時間割の合成レイヤー =====
//
// 既存の courses 配列・お気に入り（cf_favorites）はそのまま使い、
// そこに「必修科目（公式の履修便覧由来）」を重ねて時間割を作る。既存データには書き込まない。
//
// 1科目は schedule: [{ dayOfWeek, day, periods: [1, 2] }, ...] を持つ。
//   ・periods が複数  → 連続時限（1・2限など）
//   ・要素が複数      → 週に複数回開講
// 公式情報から確定できない場合は schedule = [] とし、推測で埋めない。

import { courses as allCourses } from '../data.js';
import { getRequiredCourses, findDataset } from './index.js';
import { getUniversity, getFaculty, getDepartment, getDays, getClassPeriods, getAcademicYear } from './universities.js';
import {
  toSemesterCode, isInSemester, SEMESTER_CODES, SEMESTER_LABELS,
  toBlocks, countPeriods, formatSchedule, DAY_FROM_JP
} from './schedule.js';
import * as store from './timetable-store.js';

const AFFILIATION_KEY = 'cn_affiliation';

export const SOURCE_TYPE_LABELS = store.SOURCE_TYPE_LABELS;

export const SEMESTER_TABS = [
  { code: SEMESTER_CODES.FIRST, label: '前期' },
  { code: SEMESTER_CODES.SECOND, label: '後期' }
];

export { SEMESTER_CODES, SEMESTER_LABELS, formatSchedule };

// ----- 所属設定 -----

const defaultAffiliation = {
  universityId: '', facultyId: '', departmentId: '', majorId: '', admissionYear: '', grade: ''
};

export function getAffiliation() {
  try {
    const saved = JSON.parse(localStorage.getItem(AFFILIATION_KEY) || '{}');
    return { ...defaultAffiliation, ...saved };
  } catch { return { ...defaultAffiliation }; }
}

export function saveAffiliation(affiliation) {
  localStorage.setItem(AFFILIATION_KEY, JSON.stringify({ ...defaultAffiliation, ...affiliation }));
}

export function isAffiliationComplete(a = getAffiliation()) {
  return Boolean(a.universityId && a.facultyId && a.departmentId && a.admissionYear && a.grade);
}

export function describeAffiliation(a = getAffiliation()) {
  const university = getUniversity(a.universityId);
  const faculty = getFaculty(a.universityId, a.facultyId);
  const department = getDepartment(a.universityId, a.facultyId, a.departmentId);
  return {
    university: university?.name || '',
    faculty: faculty?.name || '',
    department: department?.name || '',
    admissionYear: a.admissionYear ? Number(a.admissionYear) : null,
    grade: a.grade ? Number(a.grade) : null,
    // 開講年度は取り込み済みシラバスの年度。入学年度と学年から逆算しない。
    // （2022年度入学でも、いま見るのは最新のシラバスであるため）
    academicYear: getAcademicYear(a.universityId)
  };
}

export function getAffiliationDataset(a = getAffiliation()) {
  const department = getDepartment(a.universityId, a.facultyId, a.departmentId);
  if (!department) return null;
  if (!(department.curricula || {})[Number(a.admissionYear)]) return null;
  const info = describeAffiliation(a);
  return findDataset({
    university: info.university,
    faculty: info.faculty,
    department: info.department,
    entryYear: Number(a.admissionYear)
  });
}

// ----- 受講計画（公式に確定できない分だけをユーザーが補う） -----
//
// 公式情報から曜日・時限が取れる科目には一切使わない。
// 保存は大学ごとのバケツ（timetable-store.js）に分かれている。

function coursesById() {
  return new Map(allCourses.map(c => [c.id, c]));
}

export function getPlan(universityId = getAffiliation().universityId) {
  return store.getPlan(universityId, coursesById(), getAffiliation().universityId);
}

/** 自分のクラスを選ぶ（複数クラスがある科目用） */
export function selectClass(courseCode, classId, universityId = getAffiliation().universityId) {
  store.selectClass(universityId, courseCode, classId);
}

/** 1コマ分（曜日＋時限の集合）を追加する。同じ曜日があればマージする。 */
export function addSlot(courseCode, day, periods, universityId = getAffiliation().universityId) {
  store.addSlot(universityId, courseCode, day, periods);
}

/** 曜日単位でコマを取り消す */
export function removeSlot(courseCode, day, universityId = getAffiliation().universityId) {
  store.removeSlot(universityId, courseCode, day);
}

export function clearCoursePlan(courseCode, universityId = getAffiliation().universityId) {
  store.clearCoursePlan(universityId, courseCode);
}
// ----- 授業エントリの生成 -----

function requiredCourseToEntry(course, plan, university) {
  const saved = plan[course.course_code] || {};
  const classes = (course.syllabus_entries || []).map(e => ({
    id: e.syllabus_id,
    name: e.syllabus_course_name,
    instructors: e.instructors || [],
    syllabusUrl: e.syllabus_url,
    schedule: e.schedule || [],
    classroom: e.classroom || '',
    campus: e.campus || '',
    objective: e.course_objective || '',
    overview: e.class_overview || '',
    grading: e.grading_method || '',
    notes: e.notes || ''
  }));

  const selectedClass = classes.length === 1
    ? classes[0]
    : classes.find(c => c.id === saved.classId) || null;

  // 優先順位: ①公式に確定している ②選んだクラスの公式情報 ③ユーザーが補った受講計画
  let schedule = course.schedule || [];
  let scheduleSource = schedule.length ? 'official' : null;

  if (!schedule.length && selectedClass && selectedClass.schedule.length) {
    schedule = selectedClass.schedule;
    scheduleSource = 'official';
  }
  if (!schedule.length && (saved.schedule || []).length) {
    schedule = saved.schedule;
    scheduleSource = 'user';
  }

  let status;
  if (scheduleSource === 'official') status = 'confirmed';
  else if (scheduleSource === 'user') status = 'user';
  else if (classes.length > 1 && !selectedClass) status = 'multiple_classes';
  else status = 'not_published';

  const detailSource = selectedClass || classes[0] || null;

  return {
    key: 'req:' + course.course_code,
    planKey: course.course_code,
    kind: 'required',
    sourceType: store.SOURCE_TYPES.REQUIRED_AUTO,
    universityId: university ? university.id : null,
    requiredType: course.required_type,
    name: course.course_name,
    courseCode: course.course_code,
    credits: course.credits,
    grade: course.grade,
    semesterCode: course.semester_code || toSemesterCode(course.semester),
    semesterLabel: course.semester,

    schedule,
    blocks: toBlocks(schedule),
    placedPeriods: countPeriods(schedule),
    weeklyPeriods: course.weekly_periods,
    periodPatternLabel: course.period_pattern_label || '',
    scheduleStatus: status,
    scheduleSource,
    scheduleSourceUrl: course.schedule_source_url || null,

    classes,
    selectedClassId: selectedClass ? selectedClass.id : null,
    classCount: classes.length,

    instructors: selectedClass ? selectedClass.instructors : (course.instructors || []),
    classroom: (selectedClass && selectedClass.classroom) || course.classroom || '',
    campus: (selectedClass && selectedClass.campus) || course.campus || '',
    syllabusUrl: (selectedClass && selectedClass.syllabusUrl) || course.syllabus_url || '',
    requirementSourceUrl: course.requirement_source_url || '',
    campusSourceUrl: course.campus_source_url || '',
    university,
    detail: {
      objective: detailSource ? detailSource.objective : course.course_objective,
      overview: detailSource ? detailSource.overview : course.class_plan_summary,
      grading: detailSource ? detailSource.grading : course.grading_method,
      notes: detailSource ? detailSource.notes : course.notes
    }
  };
}

function userCourseToEntry(c, university, saved = {}, plan = {}) {
  // 曜日・時限を自分で設定できるよう、必修と同じ受講計画の仕組みに乗せる。
  // 科目番号がある大学はそれを鍵にし、無ければ授業IDから作る。
  const planKey = c.courseCode || 'user:' + c.id;
  const planned = plan[planKey] || {};

  // 優先順位: ①公式に取れている曜限 ②自分で設定した曜限
  let schedule = c.schedule && c.schedule.length
    ? c.schedule
    : (c.day && c.period
      ? [{ dayOfWeek: DAY_FROM_JP[c.day] || c.day, day: c.day, periods: [c.period] }]
      : []);
  let scheduleSource = schedule.length ? 'official' : null;

  if (!schedule.length && (planned.schedule || []).length) {
    schedule = planned.schedule;
    scheduleSource = 'user';
  }

  return {
    key: 'user:' + c.id,
    planKey,
    kind: 'user',
    sourceType: store.SOURCE_TYPES.USER_ADDED,
    addedAt: saved.addedAt || null,
    universityId: c.universityId,
    requiredType: null,
    name: c.title,
    courseCode: c.courseCode || '',
    credits: c.credits,
    grade: null,
    semesterCode: toSemesterCode(c.semester),
    semesterLabel: c.semester,

    schedule,
    blocks: toBlocks(schedule),
    placedPeriods: countPeriods(schedule),
    weeklyPeriods: schedule.length ? countPeriods(schedule) : null,
    periodPatternLabel: '',
    scheduleStatus: scheduleSource === 'official' ? 'confirmed'
      : scheduleSource === 'user' ? 'user' : 'not_published',
    scheduleSource,
    scheduleSourceUrl: c.syllabusUrl || null,

    classes: [],
    selectedClassId: null,
    classCount: 0,

    instructors: c.instructorNames || [],
    classroom: c.classroom || '',
    campus: '',
    syllabusUrl: c.syllabusUrl || '',
    requirementSourceUrl: '',
    campusSourceUrl: '',
    courseId: c.id,
    university,
    detail: { objective: '', overview: c.description || '', grading: '', notes: '' }
  };
}

// ----- 重なりの検出（同じ日の同じ時限に複数の授業がある場合） -----

function layoutBlocks(entries, days) {
  const placed = [];
  entries.forEach(e => {
    e.blocks.forEach(b => {
      placed.push({
        entry: e,
        day: b.day,
        dayIndex: days.indexOf(b.day),
        startPeriod: b.startPeriod,
        span: b.span,
        endPeriod: b.startPeriod + b.span - 1
      });
    });
  });

  // 曜日ごとに、時限が重なるものをグループにして横に並べる
  days.forEach(day => {
    const inDay = placed.filter(p => p.day === day).sort((a, b) => a.startPeriod - b.startPeriod);
    let group = [];
    let groupEnd = -1;

    const flush = () => {
      group.forEach((p, i) => { p.overlapIndex = i; p.overlapCount = group.length; });
      group = [];
    };

    inDay.forEach(p => {
      if (group.length && p.startPeriod > groupEnd) { flush(); groupEnd = -1; }
      group.push(p);
      groupEnd = Math.max(groupEnd, p.endPeriod);
    });
    flush();
  });

  return placed.filter(p => p.dayIndex >= 0);
}

// ----- 時間割の組み立て -----

/**
 * @param {object} opts
 * @param {string} opts.semesterCode 'first' | 'second'
 * @param {object} [opts.affiliation]
 */
export function buildTimetable({ semesterCode, affiliation = getAffiliation() } = {}) {
  const university = getUniversity(affiliation.universityId);
  const days = university ? getDays(university.id) : ['月', '火', '水', '木', '金'];
  const classPeriods = university ? getClassPeriods(university.id) : [];
  const plan = getPlan();

  // --- 必修科目（公式の履修便覧が根拠。required かつ verified のみ） ---
  const dataset = getAffiliationDataset(affiliation);
  let requiredEntries = [];
  if (dataset) {
    const info = describeAffiliation(affiliation);
    const { courses } = getRequiredCourses({
      university: info.university,
      faculty: info.faculty,
      department: info.department,
      entryYear: info.admissionYear,
      academicYear: info.academicYear,
      grade: info.grade
    });
    requiredEntries = courses
      .map(c => requiredCourseToEntry(c, plan, university))
      .filter(e => isInSemester(e.semesterCode, semesterCode));
  }

  // --- ユーザーが「時間割に追加」した授業 ---
  // 保存自体が大学ごとに分かれているうえ、念のため universityId でも絞り込む。
  const userEntries = store.listUserCourses(affiliation.universityId, coursesById(), affiliation.universityId)
    .map(saved => {
      const course = allCourses.find(c => c.id === saved.courseId);
      if (!course || course.universityId !== affiliation.universityId) return null;
      return userCourseToEntry(course, university, saved, plan);
    })
    .filter(Boolean)
    .filter(e => isInSemester(e.semesterCode, semesterCode));

  const entries = [...requiredEntries, ...userEntries];
  const scheduled = entries.filter(e => e.schedule.length);

  // まだ升目に置けていない授業。必修だけでなく、自分で追加した授業も入れる。
  // （曜日・時限が公開されていない大学では、追加した授業が升目にも
  //   この一覧にも出ず、見失われてしまうため）
  // 公式情報から取れていない場合に加え、週コマ数に対して配置が足りない場合も含める
  // （週2回開講の科目で1コマだけ置いた状態など）。
  const unresolved = entries.filter(e => {
    if (e.scheduleSource === 'official') return false;
    if (!e.schedule.length) return true;
    return Boolean(e.weeklyPeriods) && e.placedPeriods < e.weeklyPeriods;
  });

  return {
    university,
    days,
    classPeriods,
    entries,
    placedBlocks: layoutBlocks(scheduled, days),
    unresolved,
    requiredCount: requiredEntries.length,
    userCount: userEntries.length,
    autoPlacedCount: requiredEntries.filter(e => e.scheduleSource === 'official').length,
    dataset,
    semesterCode
  };
}

// ----- 時間割への追加と重複・重なりのチェック -----

/**
 * その授業がすでに時間割に入っているか。
 * universityId / courseId / academicYear / semester で判定する。
 */
export function isCourseInTimetable(course, affiliation = getAffiliation()) {
  if (!course || !course.universityId) return false;
  if (course.universityId !== affiliation.universityId) return false;
  return store.isCourseAdded({
    universityId: course.universityId,
    courseId: course.id,
    academicYear: null,
    semester: null
  });
}

/** 既存 courses 配列の1件から、時間割に入れる schedule を作る */
export function scheduleFromCourse(course) {
  if (!course.day || !course.period) return [];
  return [{
    dayOfWeek: DAY_FROM_JP[course.day] || course.day,
    day: course.day,
    periods: [Number(course.period)]
  }];
}

/**
 * 追加しようとしている授業が、すでにある授業と同じ曜日・時限にぶつからないか調べる。
 * 複数時限にまたがる授業は、すべてのコマについて確認する。
 *
 * @returns {{slot: {day: string, period: number}, entry: object}[]} ぶつかっているコマの一覧
 */
export function findConflicts({ schedule, semesterCode, excludeKey, affiliation = getAffiliation() }) {
  if (!schedule || !schedule.length) return [];
  const tt = buildTimetable({ semesterCode, affiliation });

  const occupied = new Map(); // "月-3" -> entry
  tt.entries.forEach(e => {
    if (e.key === excludeKey) return;
    e.schedule.forEach(s => {
      s.periods.forEach(p => occupied.set(`${s.day}-${p}`, e));
    });
  });

  const conflicts = [];
  schedule.forEach(s => {
    s.periods.forEach(p => {
      const hit = occupied.get(`${s.day}-${p}`);
      if (hit) conflicts.push({ slot: { day: s.day, period: p }, entry: hit });
    });
  });
  return conflicts;
}

/**
 * 「時間割に追加」。曜日・時限は授業データからそのまま使い、ユーザーには入力させない。
 * 重なりのチェックは呼び出し側で findConflicts を使って先に行うこと。
 */
export function addCourseToTimetable(course, affiliation = getAffiliation()) {
  if (!course || !course.universityId) return null;
  if (course.universityId !== affiliation.universityId) return null;

  const info = describeAffiliation(affiliation);
  return store.addUserCourse({
    courseId: course.id,
    universityId: course.universityId,
    facultyId: affiliation.facultyId || null,
    departmentId: affiliation.departmentId || null,
    academicYear: info.academicYear,
    semester: toSemesterCode(course.semester)
  });
}

export function removeCourseFromTimetable(course, affiliation = getAffiliation()) {
  const universityId = course.universityId || affiliation.universityId;
  store.removeUserCourse(universityId, course.id);
}

/** 時間割上のエントリ（必修・自分で追加の両方）を取り除く */
export function removeEntry(entry, affiliation = getAffiliation()) {
  if (entry.kind === 'user' && entry.courseId != null) {
    store.removeUserCourse(entry.universityId || affiliation.universityId, entry.courseId);
  } else if (entry.kind === 'required' && entry.courseCode) {
    store.clearCoursePlan(affiliation.universityId, entry.courseCode);
  }
}
