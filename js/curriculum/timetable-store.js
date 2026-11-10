// ===== 時間割の保存（大学ごとに完全に分離） =====
//
// localStorage の構造:
//   cn_timetable = {
//     "<universityId>": {
//       universityId,
//       userCourses: {
//         "<courseId>": {
//           courseId, universityId, facultyId, departmentId,
//           academicYear, semester,          // semester は 'first' | 'second' | 'full_year'
//           sourceType: 'user_added', addedAt
//         }
//       },
//       plan: {                              // 必修科目のうち公式に確定できない分の補完
//         "<courseCode>": { classId, schedule: [{dayOfWeek, day, periods}] }
//       }
//     }
//   }
//
// 大学ごとにバケツを分けているため、大学を切り替えても時間割は混ざらない。

import { DAY_FROM_JP } from './schedule.js';

const STORE_KEY = 'cn_timetable';
const LEGACY_PLAN_KEY = 'cn_tt_plan';
const LEGACY_PLACEMENT_KEY = 'cn_tt_placements';
const LEGACY_FAVORITES_KEY = 'cf_favorites';

export const SOURCE_TYPES = {
  REQUIRED_AUTO: 'required_auto',
  USER_ADDED: 'user_added'
};

export const SOURCE_TYPE_LABELS = {
  required_auto: '必修',
  user_added: '選択'
};

function emptyBucket(universityId) {
  return { universityId, userCourses: {}, plan: {} };
}

function readStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && typeof raw === 'object') return raw;
  } catch { /* 壊れていたら作り直す */ }
  return null;
}

function writeStore(store) {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

/**
 * 旧形式からの移行。
 *   cn_tt_plan / cn_tt_placements … 大学の区別がなかったので、その時点の所属大学に入れる
 *   cf_favorites                  … お気に入りを「自分で追加した授業」として引き継ぐ
 */
function migrate(coursesById, currentUniversityId) {
  const store = {};

  const bucketFor = id => (store[id] ||= emptyBucket(id));

  // 受講計画（必修の曜日・時限の補完）
  let legacyPlan = null;
  try { legacyPlan = JSON.parse(localStorage.getItem(LEGACY_PLAN_KEY) || 'null'); } catch { /* noop */ }
  if (!legacyPlan) {
    try {
      const placements = JSON.parse(localStorage.getItem(LEGACY_PLACEMENT_KEY) || 'null');
      if (placements) {
        legacyPlan = {};
        Object.entries(placements).forEach(([code, v]) => {
          if (!v || !v.day || !v.period) return;
          legacyPlan[code] = {
            classId: null,
            schedule: [{ dayOfWeek: DAY_FROM_JP[v.day] || 'monday', day: v.day, periods: [Number(v.period)] }]
          };
        });
      }
    } catch { /* noop */ }
  }
  if (legacyPlan && currentUniversityId) {
    bucketFor(currentUniversityId).plan = legacyPlan;
  }

  // お気に入り → 自分で追加した授業（それぞれの授業が属する大学のバケツへ）
  try {
    const favs = JSON.parse(localStorage.getItem(LEGACY_FAVORITES_KEY) || '[]');
    favs.forEach(id => {
      const course = coursesById.get(id);
      if (!course || !course.universityId) return;
      bucketFor(course.universityId).userCourses[String(id)] = {
        courseId: id,
        universityId: course.universityId,
        facultyId: null,
        departmentId: null,
        academicYear: null,
        semester: null,
        sourceType: SOURCE_TYPES.USER_ADDED,
        addedAt: null,
        migratedFrom: 'favorites'
      };
    });
  } catch { /* noop */ }

  return store;
}

/**
 * ストア全体を取得する（必要なら旧形式から移行する）。
 * @param {Map} coursesById 移行のために使う授業の索引
 * @param {string} currentUniversityId 移行先の大学
 */
export function getStore(coursesById = new Map(), currentUniversityId = '') {
  const existing = readStore();
  if (existing) return existing;
  const migrated = migrate(coursesById, currentUniversityId);
  writeStore(migrated);
  return migrated;
}

export function getBucket(universityId, coursesById, currentUniversityId) {
  if (!universityId) return emptyBucket('');
  const store = getStore(coursesById, currentUniversityId);
  return store[universityId] || emptyBucket(universityId);
}

function updateBucket(universityId, mutate) {
  const store = getStore();
  const bucket = store[universityId] || emptyBucket(universityId);
  mutate(bucket);
  store[universityId] = bucket;
  writeStore(store);
  return bucket;
}

// ----- 自分で追加した授業 -----

/**
 * 同じ授業がすでに時間割にあるか。
 * universityId / courseId / academicYear / semester で判定する。
 */
export function isCourseAdded({ universityId, courseId, academicYear, semester }) {
  if (!universityId) return false;
  const entry = getBucket(universityId).userCourses[String(courseId)];
  if (!entry) return false;
  if (academicYear != null && entry.academicYear != null && entry.academicYear !== academicYear) return false;
  if (semester && entry.semester && entry.semester !== semester) return false;
  return true;
}

export function addUserCourse(entry) {
  if (!entry.universityId) return null;
  updateBucket(entry.universityId, bucket => {
    bucket.userCourses[String(entry.courseId)] = {
      ...entry,
      sourceType: SOURCE_TYPES.USER_ADDED,
      addedAt: new Date().toISOString()
    };
  });
  return entry;
}

export function removeUserCourse(universityId, courseId) {
  if (!universityId) return;
  updateBucket(universityId, bucket => { delete bucket.userCourses[String(courseId)]; });
}

export function listUserCourses(universityId, coursesById, currentUniversityId) {
  return Object.values(getBucket(universityId, coursesById, currentUniversityId).userCourses);
}

// ----- 必修科目の受講計画 -----

export function getPlan(universityId, coursesById, currentUniversityId) {
  return getBucket(universityId, coursesById, currentUniversityId).plan || {};
}

export function selectClass(universityId, courseCode, classId) {
  updateBucket(universityId, bucket => {
    bucket.plan[courseCode] ||= { classId: null, schedule: [] };
    bucket.plan[courseCode].classId = classId;
  });
}

export function addSlot(universityId, courseCode, day, periods) {
  const list = periods.map(Number).filter(n => n >= 1);
  if (!list.length) return;
  updateBucket(universityId, bucket => {
    bucket.plan[courseCode] ||= { classId: null, schedule: [] };
    const schedule = bucket.plan[courseCode].schedule;
    const existing = schedule.find(s => s.day === day);
    if (existing) {
      existing.periods = [...new Set([...existing.periods, ...list])].sort((a, b) => a - b);
    } else {
      schedule.push({ dayOfWeek: DAY_FROM_JP[day] || day, day, periods: list.sort((a, b) => a - b) });
    }
  });
}

export function removeSlot(universityId, courseCode, day) {
  updateBucket(universityId, bucket => {
    const entry = bucket.plan[courseCode];
    if (!entry) return;
    entry.schedule = entry.schedule.filter(s => s.day !== day);
  });
}

export function clearCoursePlan(universityId, courseCode) {
  updateBucket(universityId, bucket => { delete bucket.plan[courseCode]; });
}

/** 大学を丸ごと消す（デバッグ・リセット用） */
export function clearUniversity(universityId) {
  const store = getStore();
  delete store[universityId];
  writeStore(store);
}
