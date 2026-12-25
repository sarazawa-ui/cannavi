// ===== アプリケーションエントリ =====

import { router } from './router.js';
import { toggleFavorite, courses, loadDepartmentCourses, isDepartmentLoaded, hasCourseLoader } from './data.js';
import {
  getAffiliation, isCourseInTimetable, scheduleFromCourse, findConflicts,
  addCourseToTimetable, removeCourseFromTimetable, removeEntry
} from './curriculum/timetable.js';
import { toSemesterCode, formatPeriods } from './curriculum/schedule.js';
import { getDataDepartmentId } from './curriculum/universities.js';
import { showConflictDialog, showToast } from './timetable-actions.js';
import { logout } from './auth.js';
import { initDisplayScale } from './display-scale.js';
import {
  renderHomePage, initHomePage,
  renderCoursePage, initCoursePage,
  renderCareerPage, initCareerPage,
  renderFilterPage, initFilterPage,
  renderFavoritesPage,
  renderAttendancePage,
  renderAttendanceDetailPage,
  renderProfilePage,
  renderProfileEditPage, initProfileEditPage
} from './pages.js';
import { renderRequiredPage, initRequiredPage } from './pages-required.js';
import { renderTimetablePage, initTimetablePage } from './pages-timetable.js';
import {
  renderMiraiPage, initMiraiPage,
  renderMiraiCertPage, initMiraiCertPage
} from './pages-mirai.js';

const app = document.getElementById('app');

// ===== グローバル関数 =====
window.appNavigate = (path) => router.navigate(path);

// 「時間割に追加」／「追加済み」のトグル。
// 曜日・時限は授業データのものをそのまま使い、ユーザーに入力させない。
window.appToggleTimetable = (courseId) => {
  const course = courses.find(c => c.id === courseId);
  if (!course) return;

  const affiliation = getAffiliation();
  if (!affiliation.universityId) {
    showToast('ホーム画面で大学を設定してください');
    return;
  }
  if (course.universityId !== affiliation.universityId) {
    showToast('選択中の大学の授業ではありません');
    return;
  }

  // すでに追加済みなら外す（同じ授業が重複登録されないようにする）
  if (isCourseInTimetable(course, affiliation)) {
    removeCourseFromTimetable(course, affiliation);
    showToast(`「${course.title}」を時間割から外しました`);
    router.resolve();
    return;
  }

  const schedule = scheduleFromCourse(course);
  const semesterCode = toSemesterCode(course.semester);

  // 同じ曜日・時限に別の授業がないか確認する（複数時限の授業は全コマを確認）
  const conflicts = findConflicts({ schedule, semesterCode, affiliation });
  if (conflicts.length) {
    showConflictDialog({
      course,
      conflicts,
      onAdd: () => {
        addCourseToTimetable(course, affiliation);
        showToast(`「${course.title}」を時間割に追加しました`);
        router.resolve();
      },
      onReplace: () => {
        [...new Set(conflicts.map(c => c.entry))].forEach(entry => removeEntry(entry, affiliation));
        addCourseToTimetable(course, affiliation);
        showToast(`既存の授業を外して「${course.title}」を追加しました`);
        router.resolve();
      },
      onCancel: () => { /* 追加しない */ }
    });
    return;
  }

  addCourseToTimetable(course, affiliation);
  const where = schedule.length
    ? `${schedule[0].day}曜${formatPeriods(schedule[0].periods)}`
    : '曜日・時限 未確定';
  showToast(`「${course.title}」を時間割に追加しました（${where}）`);
  router.resolve();
};

// 大学の変更はログイン画面から行う（選択の入口を1か所に保つ）
window.appChangeUniversity = () => {
  logout();
  window.location.reload();
};

window.appToggleFav = (courseId) => {
  const isFav = toggleFavorite(courseId);
  // お気に入りページにいる場合のみ再レンダリング（詳細ページでは再レンダリングしない）
  const hash = window.location.hash;
  if (hash === '#/favorites') {
    router.resolve();
  }
  return isFav;
};

// ===== ルート定義 =====
router
  .on('/', () => {
    app.innerHTML = renderHomePage();
    initHomePage();
    window.scrollTo(0, 0);
  })
  .on('/course/:id', (params) => {
    app.innerHTML = renderCoursePage(params);
    initCoursePage();
    window.scrollTo(0, 0);
  })
  .on('/career', (params) => {
    app.innerHTML = renderCareerPage(params);
    initCareerPage();
    window.scrollTo(0, 0);
  })
  .on('/filter', () => {
    app.innerHTML = renderFilterPage();
    initFilterPage();
    window.scrollTo(0, 0);
  })
  .on('/required', () => {
    app.innerHTML = renderRequiredPage();
    initRequiredPage();
    window.scrollTo(0, 0);
  })
  .on('/attendance', () => {
    app.innerHTML = renderAttendancePage();
    window.scrollTo(0, 0);
  })
  .on('/attendance/:id', (params) => {
    app.innerHTML = renderAttendanceDetailPage(params);
    window.scrollTo(0, 0);
  })
  .on('/timetable', () => {
    app.innerHTML = renderTimetablePage();
    initTimetablePage();
    window.scrollTo(0, 0);
  })
  // ミライ履修（学びの診断・資格）
  .on('/mirai', () => {
    app.innerHTML = renderMiraiPage();
    initMiraiPage();
    window.scrollTo(0, 0);
  })
  .on('/mirai/cert', () => {
    app.innerHTML = renderMiraiCertPage();
    initMiraiCertPage();
    window.scrollTo(0, 0);
  })
  // 旧「お気に入り」。役割は「時間割に追加」に置き換わったため時間割へ寄せる
  .on('/favorites', () => {
    router.navigate('/timetable');
  })
  .on('/profile', () => {
    app.innerHTML = renderProfilePage();
    // 初回設定の場合は編集フォームが表示されるのでinitも呼ぶ
    initProfileEditPage();
    window.scrollTo(0, 0);
  })
  .on('/profile/edit', () => {
    app.innerHTML = renderProfileEditPage();
    initProfileEditPage();
    window.scrollTo(0, 0);
  });

// ===== 所属学科の授業データを読み込む =====
// 公式データは件数が多いため、選択中の学科ぶんだけ遅延ロードする。
// 画面が「読み込み中 / データ未登録 / 取得失敗」を出し分けられるよう状態を公開する。
window.appCourseLoadState = { status: 'idle', universityId: '', departmentId: '', error: null };

window.appLoadAffiliationCourses = async () => {
  const a = getAffiliation();
  const state = window.appCourseLoadState;
  // 京都産業大学のように複数の学科が1つの学部ぶんの授業データを共有する場合があるため、
  // 読み込みはデータ側の学科IDで行う。
  const dataDepartmentId = getDataDepartmentId(a.universityId, a.facultyId, a.departmentId);

  // どの分岐でも、所属が変わったことを画面に反映するため必ず再描画する
  if (!a.universityId || !a.departmentId) {
    Object.assign(state, { status: 'idle', universityId: a.universityId, departmentId: a.departmentId, error: null });
    router.resolve();
    return;
  }
  // この大学の公式データをまだ用意していない場合は「未登録」
  if (!hasCourseLoader(a.universityId)) {
    Object.assign(state, { status: 'unavailable', universityId: a.universityId, departmentId: a.departmentId, error: null });
    router.resolve();
    return;
  }
  if (isDepartmentLoaded(a.universityId, dataDepartmentId)) {
    Object.assign(state, { status: 'ready', universityId: a.universityId, departmentId: a.departmentId, error: null });
    router.resolve();
    return;
  }

  Object.assign(state, { status: 'loading', universityId: a.universityId, departmentId: a.departmentId, error: null });
  router.resolve();

  const { ok, error } = await loadDepartmentCourses(a.universityId, dataDepartmentId);
  Object.assign(state, { status: ok ? 'ready' : 'error', error: ok ? null : error });

  // 件数が増えなかった場合も、表示を最新の学科に切り替えるため必ず再描画する
  router.resolve();
};

// 表示サイズの切り替え（広い画面のときだけ出る）
initDisplayScale();

// ===== 初回レンダリング =====
await window.appLoadAffiliationCourses();
router.resolve();
