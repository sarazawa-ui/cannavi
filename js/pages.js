// ===== ページ =====

import { courses, professors, careers, isFavorite, toggleFavorite, getFavorites, enrollments, attendanceRecords, getAttendanceStats, isEnrolled, getProfile, saveProfile, isProfileSetup } from './data.js';
import { renderLayout, renderHeader, renderCourseCard, renderSearchBar, renderRating, renderDifficulty, renderReviewCard, renderEvalBars, icons, REQUIRED_TYPE_SHORT, renderTimetableTabs } from './components.js';
import { renderAffiliationCard, initAffiliationCard } from './pages-affiliation.js';
import { getAffiliation, isCourseInTimetable, describeAffiliation, getPlan, buildTimetable } from './curriculum/timetable.js';
import { sampleAttendance } from './curriculum/attendance-sample.js';
import { getUniversity, getDataDepartmentId } from './curriculum/universities.js';
import { DAY_FROM_JP, toSemesterCode } from './curriculum/schedule.js';
import { summarizeGrading } from './curriculum/grading-summary.js';
import { leadSentences, classPlanOutline } from './curriculum/text-summary.js';
import { getCoursesForUniversity } from './data.js';
import { getOccupation, recommendCourses } from './curriculum/occupation-match.js';

/**
 * 配当年次から、その学年の学生が履修できる授業かどうかを判定する。
 *
 * 配当年次は公式シラバスの表記をそのまま年次の一覧にしたもの。
 *   「２年次」    → [2]        … 2年次配当
 *   「２〜４年次」 → [2, 3, 4]  … 2年次から履修できる
 * 配当年次が公開されていない授業（targetGrades が空）は判断材料が無いため
 * 絞り込まずに表示する。推測で年次を補わない。
 */
function matchesGrade(course, grade) {
  if (!grade) return true;
  const grades = course.targetGrades || [];
  if (!grades.length) return true;
  return grades.includes(Number(grade));
}

/**
 * いまの所属（大学・学部・学科・学年）に該当する授業だけを返す。
 * 学科を切り替えたとき、前の学科の授業が残らないようにするための共通入口。
 * 共通教育科目・資格課程科目のような全学部共通の区分は常に含まれる。
 *
 * 学年を設定していれば、配当年次が合わない授業（1年生に2年次配当の科目など）は除く。
 *
 * @param {object}  [opts]
 * @param {boolean} [opts.ignoreGrade] 配当年次では絞らない。
 *   探す画面のように、年次を自分で選び直せる画面で使う。
 */
export function getScopedCourses(opts = {}) {
  const a = getAffiliation();
  const list = getCoursesForUniversity(a.universityId, {
    facultyId: a.facultyId,
    // 京都産業大学のように複数の学科が1つの学部ぶんの授業データを共有する場合があるため、
    // 画面で選んだ学科IDをデータ側のIDに読み替える。
    departmentId: getDataDepartmentId(a.universityId, a.facultyId, a.departmentId),
    // 専修・専攻・コースを選んでいれば、その科目表に載っている授業だけにする
    majorId: a.majorId || null
  });
  if (opts.ignoreGrade || !a.grade) return list;
  return list.filter(c => matchesGrade(c, a.grade));
}

/**
 * 講義一覧が空のときに出す説明。
 * 「読み込み中」「データ未登録」「取得失敗」を取り違えないようにする。
 */
function renderCourseLoadState() {
  const state = window.appCourseLoadState || { status: 'idle' };
  const a = getAffiliation();

  if (state.status === 'loading') {
    return `<div class="empty-state">
      <div class="empty-state-icon">⏳</div>
      <div class="empty-state-title">講義情報を読み込んでいます</div>
      <div class="empty-state-text">そのままお待ちください</div>
    </div>`;
  }
  if (state.status === 'error') {
    return `<div class="empty-state">
      <div class="empty-state-icon">⚠️</div>
      <div class="empty-state-title">講義情報の取得に失敗しました。再読み込みしてください</div>
      <div class="empty-state-text">${esc(state.error || '')}</div>
      <button class="tt-cta" onclick="window.location.reload()">再読み込み</button>
    </div>`;
  }
  if (!a.universityId || !a.departmentId) {
    return `<div class="empty-state">
      <div class="empty-state-icon">🏫</div>
      <div class="empty-state-title">学部・学科を設定してください</div>
      <div class="empty-state-text">
        ホーム画面で学部・学科を選ぶと、その学科の講義を表示します。
      </div>
      <button class="tt-cta" onclick="window.appNavigate('/')">ホームで設定する</button>
    </div>`;
  }
  // 学科のデータはあるが、設定中の学年の配当科目が無い場合。
  // 「データ未登録」と取り違えないよう、別の説明を出す。
  if (a.grade && getScopedCourses({ ignoreGrade: true }).length) {
    return `<div class="empty-state">
      <div class="empty-state-icon">🎓</div>
      <div class="empty-state-title">${esc(a.grade)}年次に配当されている講義がありません</div>
      <div class="empty-state-text">
        この学科の講義は登録されていますが、${esc(a.grade)}年次で履修できるものはありませんでした。
        ホーム画面で学年を変えると、その年次の講義を表示します。
      </div>
      <button class="tt-cta" onclick="window.appNavigate('/filter')">年次を指定してさがす</button>
    </div>`;
  }

  return `<div class="empty-state">
    <div class="empty-state-icon">📭</div>
    <div class="empty-state-title">この学科の講義データはまだ登録されていません</div>
    <div class="empty-state-text">
      公式に公開されている情報から取得できた学科から順に対応しています。
    </div>
  </div>`;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ===== ホームページ =====
/**
 * カテゴリのチップに出す表示名。
 * 一覧はすでに所属の学科で絞り込まれているため、学科名をそのまま出すと
 * 所属カードと同じ言葉が並んで、何を切り替えるチップなのか分かりにくい。
 * 絞り込みに使う値（category）は変えず、表示名だけ役割が分かる言い方にする。
 */
function categoryChipLabel(category, info) {
  if (!category || category === 'すべて') return category;
  if (info.department && category === info.department) {
    // 京都産業大学のように学部＝学科の大学では「学部」と呼ぶ
    return info.faculty === info.department ? '学部の専門科目' : '学科の専門科目';
  }
  if (info.faculty && category === info.faculty) return '学部の専門科目';
  return category;
}

/**
 * ホームのタイトル横に出す「ミライ履修」への入口。
 * 3大学とも使えるので、大学を設定していれば出す。
 * 未設定のときは判定する授業が無いため出さない。
 */
function renderMiraiEntry() {
  if (!getAffiliation().universityId) return '';
  return `<button class="header-entry" onclick="window.appNavigate('/mirai')">ミライ履修 →</button>`;
}

export function renderHomePage() {
  // 選択中の大学の授業だけを扱う（未設定なら全件）
  const scoped = getScopedCourses();
  const affiliationInfo = describeAffiliation();
  const categories = ['すべて', ...new Set(scoped.map(c => c.category))];
  const popular = [...scoped].sort((a, b) => (b.satisfaction ?? -1) - (a.satisfaction ?? -1)).slice(0, 12);

  return `
    ${renderHeader('キャンナビ', false, renderMiraiEntry())}
    <div class="page-content">
      ${renderAffiliationCard()}

      ${renderSearchBar()}

      <div class="category-chips" id="categoryChips">
        ${categories.map((c, i) => `<button class="chip ${i === 0 ? 'active' : ''}" data-category="${esc(c)}">${esc(categoryChipLabel(c, affiliationInfo))}</button>`).join('')}
      </div>

      <div class="section">
        <div class="section-header">
          <h2 class="section-title">人気の授業</h2>
        </div>
        <div id="courseList">
          ${popular.length ? popular.map((c, i) => renderCourseCard(c, i)).join('') : renderCourseLoadState()}
        </div>
      </div>
    </div>
    ${renderLayout('home')}
  `;
}

export function initHomePage() {
  initAffiliationCard();

  const searchInput = document.getElementById('searchInput');
  const courseList = document.getElementById('courseList');
  const chips = document.querySelectorAll('#categoryChips .chip');
  let activeCategory = 'すべて';

  // 一度に描く件数。共通教育科目のように1,500件を超える区分があり、
  // 全件を一度に描くとDOMが2万要素を超えてスクロールまで重くなる。
  // 探す画面と同じ40件ずつにする。
  let homeLimit = HOME_PAGE_SIZE;

  function filterCourses(keepLimit = false) {
    if (!keepLimit) homeLimit = HOME_PAGE_SIZE;
    const query = (searchInput?.value || '').toLowerCase();
    let filtered = getScopedCourses();
    if (activeCategory !== 'すべて') {
      filtered = filtered.filter(c => c.category === activeCategory);
    }
    if (query) {
      filtered = filtered.filter(c =>
        c.title.toLowerCase().includes(query) ||
        c.subtitle.toLowerCase().includes(query) ||
        (c.skills || []).some(s => s.toLowerCase().includes(query)) ||
        c.category.toLowerCase().includes(query) ||
        (c.description || '').toLowerCase().includes(query) ||
        (c.instructorNames || []).some(n => n.toLowerCase().includes(query))
      );
    }

    if (!filtered.length) {
      courseList.innerHTML = getScopedCourses().length === 0
        ? renderCourseLoadState()
        : '<div class="empty-state"><div class="empty-state-icon">🔍</div><div class="empty-state-title">見つかりませんでした</div><div class="empty-state-text">別のキーワードで検索してみてください</div></div>';
      return;
    }

    const shown = filtered.slice(0, homeLimit);
    const rest = filtered.length - shown.length;
    courseList.innerHTML =
      (filtered.length > HOME_PAGE_SIZE
        ? `<div class="home-count">${filtered.length}件中 ${shown.length}件を表示</div>`
        : '')
      + shown.map((c, i) => renderCourseCard(c, i)).join('')
      + (rest > 0
        ? `<button class="filter-more-btn" id="homeMoreBtn">さらに${Math.min(HOME_PAGE_SIZE, rest)}件を表示</button>`
        : '');

    document.getElementById('homeMoreBtn')?.addEventListener('click', () => {
      homeLimit += HOME_PAGE_SIZE;
      filterCourses(true);
    });
  }

  searchInput?.addEventListener('input', () => filterCourses());

  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      chips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      activeCategory = chip.dataset.category;
      filterCourses();
    });
  });
}

// ===== 大学スコープの表示 =====
// いまどの大学の授業を見ているのかを明示し、大学変更への導線を出す
function renderScopeBanner() {
  const { university } = describeAffiliation();
  if (!university) {
    return `
      <div class="scope-banner">
        <span>大学を設定すると、その大学の授業だけが表示されます</span>
        <button onclick="window.appNavigate('/')">設定する</button>
      </div>`;
  }
  return `
    <div class="scope-banner">
      <span><strong>${university}</strong> の授業のみ表示中</span>
      <button onclick="window.appChangeUniversity()">大学を変更</button>
    </div>`;
}

// ===== 「時間割に追加」バー（授業詳細ページ下部） =====
function renderTimetableActionBar(course) {
  const affiliation = getAffiliation();

  // 大学を設定していない、または別大学の授業のときは追加させない
  if (!affiliation.universityId) {
    return `<div class="detail-tt-bar">
      <button class="detail-tt-btn ghost" onclick="window.appNavigate('/')">大学を設定すると時間割に追加できます</button>
    </div>`;
  }
  if (course.universityId !== affiliation.universityId) {
    return `<div class="detail-tt-bar">
      <button class="detail-tt-btn ghost" disabled>他大学の授業のため追加できません</button>
    </div>`;
  }

  const added = isCourseInTimetable(course);
  const slot = course.day && course.period ? `${course.day}曜 ${course.period}限` : '曜日・時限 未確定';
  return `
    <div class="detail-tt-bar">
      <div class="detail-tt-info">${slot} ／ ${course.semester || '開講期 未確認'} ／ ${course.credits != null ? course.credits + '単位' : '単位 未確認'}</div>
      <button class="detail-tt-btn ${added ? 'added' : ''}" id="detailTtBtn"
              onclick="window.appToggleTimetable(${course.id})">
        ${added ? '✓ 追加済み' : '時間割に追加'}
      </button>
    </div>
  `;
}

// ===== 授業詳細ページ =====
export function renderCoursePage(params) {
  const course = courses.find(c => c.id === parseInt(params.id));
  if (!course) return '<div class="page-content"><p>授業が見つかりません</p></div>';

  // 表示時の二重チェック：ログイン中の大学以外の講義・シラバスは開かせない
  const sessionUniversityId = getAffiliation().universityId;
  if (sessionUniversityId && course.universityId !== sessionUniversityId) {
    return `
      ${renderHeader('この授業は表示できません', true)}
      <div class="page-content">
        <div class="empty-state">
          <div class="empty-state-icon">🔒</div>
          <div class="empty-state-title">他大学の授業です</div>
          <div class="empty-state-text">
            ログイン中の大学の授業ではないため、内容を表示できません。
          </div>
          <button class="tt-cta" onclick="window.appNavigate('/filter')">自分の大学の授業をさがす</button>
        </div>
      </div>
      ${renderLayout('')}
    `;
  }

  const prof = professors.find(p => p.id === course.professorId);
  const fav = isFavorite(course.id);
  const instructorNames = course.instructorNames?.length
    ? course.instructorNames
    : (prof?.name ? [prof.name] : []);
  const defaultInstructor = instructorNames[0] || '';

  return `
    ${renderHeader(esc(course.title), true)}
    <div class="page-content" style="padding-top:0">
      <div class="detail-hero">
        <h1>${course.title}</h1>
        <p class="detail-hero-subtitle">${course.subtitle}</p>
        <div class="detail-hero-stats">
          ${course.dataSource === 'official' ? `
            <div class="detail-stat">
              <div class="detail-stat-value">${REQUIRED_TYPE_SHORT[course.requiredType] || '—'}</div>
              <div class="detail-stat-label">履修区分</div>
            </div>
            <div class="detail-stat">
              <div class="detail-stat-value">${course.credits ?? '—'}</div>
              <div class="detail-stat-label">単位</div>
            </div>
            <div class="detail-stat">
              <div class="detail-stat-value">${course.semester || '—'}</div>
              <div class="detail-stat-label">開講期</div>
            </div>
            <div class="detail-stat">
              <div class="detail-stat-value">${(course.targetGrades || []).join('・') || '—'}</div>
              <div class="detail-stat-label">配当年次</div>
            </div>
          ` : `
            <div class="detail-stat">
              <div class="detail-stat-value">${course.satisfaction ?? '—'}</div>
              <div class="detail-stat-label">満足度</div>
            </div>
            <div class="detail-stat">
              <div class="detail-stat-value">${course.semesterEnrollCount ?? course.enrollCount ?? '--'}</div>
              <div class="detail-stat-label">今学期履修者数</div>
            </div>
            <div class="detail-stat">
              <div class="detail-stat-value">${course.credits ?? '—'}</div>
              <div class="detail-stat-label">単位</div>
            </div>
            <div class="detail-stat" style="cursor:pointer" onclick="document.getElementById('difficultyDetail').classList.toggle('hidden')">
              <div class="detail-stat-value">${['', '入門', '易', '標準', '発展', '上級'][course.difficulty] || '—'}</div>
              <div class="detail-stat-label">難易度 ▾</div>
            </div>
          `}
        </div>
      </div>

      ${course.dataSource === 'official' ? `
        <div class="official-detail" id="officialDetail">
          <div class="official-loading">公式シラバスの内容を読み込んでいます…</div>
        </div>
      ` : ''}
      <div id="difficultyDetail" class="difficulty-detail hidden">
        <div class="difficulty-detail-row">
          <span>単位取得率</span>
          <span>${course.difficultyReason?.creditRate ?? '--'}%</span>
        </div>
        <div class="difficulty-detail-row">
          <span>課題量</span>
          <span>${course.difficultyReason?.homeworkLoad ?? '--'}</span>
        </div>
        <div class="difficulty-detail-row">
          <span>出席の厳しさ</span>
          <span>${course.difficultyReason?.attendanceStrict ? '厳しい' : '普通'}</span>
        </div>
        <div class="difficulty-detail-row">
          <span>ポイント</span>
          <span>${course.difficultyReason?.reason ?? '--'}</span>
        </div>
      </div>

      <!-- 身につくスキル -->
      <div class="info-card animate-in" style="animation-delay:0.05s">
        <div class="info-card-title">🎯 身につくスキル</div>
        <div class="skill-list">
          ${(course.skills || []).map(s => `<span class="skill-badge accent">${s}</span>`).join('')}
        </div>
      </div>

      <!-- 紹介動画。動画があるときだけ出す。
           再生ボタンに見えて何も起きない枠は出さない。 -->
      ${course.videoUrl ? `
        <div class="video-section animate-in" style="animation-delay:0.07s">
          <div class="info-card-title">🎬 紹介動画</div>
          <div class="video-player ${course.videoOrientation === 'portrait' ? 'portrait' : ''}">
            <video controls playsinline preload="metadata"><source src="${esc(course.videoUrl)}" type="video/mp4"></video>
          </div>
          ${course.videoIsSample ? '<div class="video-note">※ デモ用のサンプル動画です。</div>' : ''}
        </div>
      ` : ''}

      <!-- 教授プロフィール -->
      ${(prof || instructorNames.length) ? `
      <div class="info-card animate-in" style="animation-delay:0.1s">
        <div class="info-card-title">👨‍🏫 担当教員</div>
        <div class="professor-card">
          <div class="professor-avatar">${(defaultInstructor || prof?.name || '?').slice(0, 1)}</div>
          <div class="professor-info">
            ${instructorNames.length > 1 ? `
              <div style="margin-bottom:10px">
                <label for="instructorSelect" style="font-size:12px;color:var(--text-secondary);display:block;margin-bottom:4px">教員を選択</label>
                <select id="instructorSelect" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:8px;background:#fff">
                  ${instructorNames.map(name => `<option value="${name}">${name}</option>`).join('')}
                </select>
              </div>
            ` : ''}
            <div class="professor-name" id="selectedInstructorName">${defaultInstructor || prof?.name || '担当教員'}</div>
            <div class="professor-dept">${course.university} / ${course.faculty}</div>
            <div class="professor-greeting">${course.syllabusUrl ? `<a href="${course.syllabusUrl}" target="_blank" style="color:var(--accent);text-decoration:none;font-size:13px">📄 シラバスを見る →</a>` : (prof?.greeting || 'シラバス情報を参照してください。')}</div>
            <div class="professor-meta">
              <div class="professor-meta-item"><strong>担当教員:</strong> ${defaultInstructor || 'シラバス参照'}</div>
              <div class="professor-meta-item"><strong>授業情報:</strong> ${course.subtitle}</div>
              <div class="professor-meta-item"><strong>備考:</strong> ${course.sourceNote || '教員情報はシラバス掲載内容を反映'}</div>
            </div>
          </div>
        </div>
      </div>
      ` : ''}

      <!-- 履修者の声 -->
      <div class="info-card animate-in" style="animation-delay:0.15s">
        <div class="info-card-title">💬 履修した先輩の声</div>
        ${(course.reviews || []).map(r => renderReviewCard(r)).join('')}
      </div>

      <!-- 成績評価 -->
      <!-- 公式データの科目は、公式シラバスの成績評価を上のカードに出すのでここには出さない
           （「評価方法はシラバスを参照してください」の固定文言を二重に見せないため） -->
      ${course.dataSource === 'official' ? '' : `
      <div class="info-card animate-in" style="animation-delay:0.2s">
        <div class="info-card-title">📝 成績評価</div>
        ${renderEvalBars(course.evaluation)}
      </div>`}

      <!-- 教科書情報 -->
      <div class="info-card animate-in" style="animation-delay:0.22s">
        <div class="info-card-title">📚 教科書情報</div>
        ${course.textbook?.required
          ? `<div class="textbook-info required">
              <span class="textbook-badge required">教科書あり</span>
              <span class="textbook-name">${course.textbook.name || ''}</span>
              ${course.textbook.price ? `<span class="textbook-price">¥${course.textbook.price.toLocaleString()}</span>` : ''}
             </div>`
          : `<div class="textbook-info">
              <span class="textbook-badge">教科書不要</span>
              <span class="textbook-note">${course.textbook?.note || '資料配布'}</span>
             </div>`
        }
      </div>

      <!-- 基本情報 (折りたたみ) -->
      <div class="info-card collapsible animate-in" style="animation-delay:0.25s" id="basicInfoCollapsible">
        <div class="info-card-title">📋 基本情報</div>
        <div class="collapsible-content">
          <div class="basic-info-grid">
            <div class="basic-info-item"><dt>曜日・時限</dt><dd>${course.day}曜 ${course.period}限</dd></div>
            <div class="basic-info-item"><dt>学期</dt><dd>${course.semester}</dd></div>
            <div class="basic-info-item"><dt>授業形式</dt><dd>${course.format || '--'}</dd></div>
            <div class="basic-info-item"><dt>授業時間</dt><dd>${course.classMinutes ? course.classMinutes + '分/コマ' : '--'}</dd></div>
            <div class="basic-info-item"><dt>教室</dt><dd>${course.classroom || '--'}</dd></div>
            <div class="basic-info-item"><dt>対象学年</dt><dd>${course.yearNote || (course.year ? course.year.join('・') + '年' : '--')}</dd></div>
            <div class="basic-info-item"><dt>学部</dt><dd>${course.faculty}</dd></div>
            <div class="basic-info-item"><dt>単位数</dt><dd>${course.credits}単位</dd></div>
            <div class="basic-info-item"><dt>今学期履修者数</dt><dd>${course.semesterEnrollCount != null ? course.semesterEnrollCount + '名' : '--'}</dd></div>
          </div>
        </div>
      </div>

      <!-- おすすめキャリア -->
      <div class="info-card animate-in" style="animation-delay:0.3s">
        <div class="info-card-title">🚀 この授業が活きるキャリア</div>
        <div class="skill-list">
          ${(course.careerTags || []).map(t => `<span class="skill-badge" style="cursor:pointer" onclick="window.appNavigate('/career?select=${encodeURIComponent(careers.find(c=>c.label===t)?.id||'')}')">${t}</span>`).join('')}
        </div>
      </div>
    </div>

    ${renderTimetableActionBar(course)}
    ${renderLayout('')}
  `;
}

// 大学ごとにデータの置き場所が違うため、ローダーを切り替える
const LOADERS = {
  mukogawa: () => import('./curriculum/mukogawa/loader.js'),
  kansai: () => import('./curriculum/kansai/loader.js'),
  kyotoSangyo: () => import('./curriculum/kyotoSangyo/loader.js')
};

/** 公式データの授業は、詳細本文を学科別ファイルから遅延ロードして差し込む */
async function loadOfficialDetail(course) {
  const host = document.getElementById('officialDetail');
  if (!host || course.dataSource !== 'official') return;

  const block = (label, value) => value
    ? `<div class="official-section"><div class="official-label">${label}</div><div class="official-body">${esc(value).replace(/\n/g, '<br>')}</div></div>`
    : '';

  let rawSeq = 0;
  /**
   * 長い本文は先頭だけを出し、残りは「原文を見る」で開く。
   * 要約といっても原文から切り出すだけで、文章は書き換えない。
   */
  const foldedBlock = (label, value, limit = 2) => {
    if (!value) return '';
    const { text, omitted } = leadSentences(value, limit);
    if (!omitted) return block(label, value);
    const id = 'officialRaw' + (++rawSeq);
    return `<div class="official-section">
      <div class="official-label">${label}</div>
      <div class="official-body">${esc(text).replace(/\n/g, '<br>')}</div>
      <button type="button" class="grading-raw-toggle" data-target="${id}">原文を見る</button>
      <div class="official-body official-raw" id="${id}" hidden>${esc(value).replace(/\n/g, '<br>')}</div>
    </div>`;
  };

  /** 授業計画は「第N回」の見出しだけを並べる。本文は原文側で読む */
  const planBlock = value => {
    if (!value) return '';
    const outline = classPlanOutline(value);
    if (!outline) return foldedBlock('授業計画', value, 3);
    const id = 'officialRaw' + (++rawSeq);
    return `<div class="official-section">
      <div class="official-label">授業計画（全${outline.count}回）</div>
      <ol class="official-plan">${outline.items.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
      <button type="button" class="grading-raw-toggle" data-target="${id}">原文を見る</button>
      <div class="official-body official-raw" id="${id}" hidden>${esc(value).replace(/\n/g, '<br>')}</div>
    </div>`;
  };

  // 成績評価。取り込み時に保存した簡略表示を出し、原文は「原文を見る」で開く。
  // 簡略が無い科目（原文が取れていない等）だけ、シラバスへの案内を出す。
  const gradingBlock = detail => {
    const summary = detail ? detail.grading_method_summary : null;
    const raw = detail ? (detail.grading_method_raw ?? detail.gradingMethod) : null;

    if (!summary) {
      return `<div class="official-section">
         <div class="official-body official-grading-missing">
           評価方法：シラバスでご確認ください
           <a href="${esc(course.syllabusUrl)}" target="_blank" rel="noopener">公式シラバスを開く</a>
         </div>
       </div>`;
    }

    return `<div class="official-section">
       <div class="grading-summary">${esc(summary)}</div>
       <div class="grading-caption">公式シラバスより</div>
       ${raw ? `
         <button type="button" class="grading-raw-toggle" data-target="gradingRaw">原文を見る</button>
         <div class="official-body official-grading" id="gradingRaw" hidden>${esc(raw).replace(/\n/g, '<br>')}</div>
       ` : ''}
     </div>`;
  };

  const loaderFor = LOADERS[course.universityId];
  if (!loaderFor) { host.innerHTML = ''; return; }

  const { loadDetail } = await loaderFor();
  const d = await loadDetail(course.departmentId, course.courseId);

  if (!d) {
    // 詳細が無くても、評価方法の欄は空欄にせず案内を出す
    host.innerHTML = `
      <div class="info-card">
        <div class="info-card-title">📝 成績評価</div>
        ${gradingBlock(null)}
      </div>`;
    bindGradingRawToggle(host);
    return;
  }

  host.innerHTML = `
    <div class="info-card">
      <div class="info-card-title">📝 成績評価</div>
      ${gradingBlock(d)}
    </div>

    <div class="info-card">
      <div class="info-card-title">📘 公式シラバス</div>
      ${foldedBlock('科目目的', d.courseObjective)}
      ${foldedBlock('授業内容', d.courseDescription)}
      ${planBlock(d.classPlan)}
      ${foldedBlock('受講上の注意', d.notes)}
      ${block('教科書', d.textbook)}
      ${course.courseCode ? block('科目番号', course.courseCode) : ''}
      ${course.campus ? block('開講キャンパス', course.campus) : ''}
      ${d.periodPatternLabel ? block('開講形態（履修便覧）', d.periodPatternLabel) : ''}
      <div class="official-section">
        <div class="official-label">曜日・時限</div>
        <div class="official-body">
          ${course.schedule && course.schedule.length
            ? esc(course.schedule.map(s => s.day + s.periods.join('・') + '限').join(' ／ '))
            : '大学が公開していないため取得できていません（公式の時間割表・MUSESで確認してください）'}
        </div>
      </div>
      <div class="official-sources">
        <a href="${esc(course.syllabusUrl)}" target="_blank" rel="noopener">公式シラバス</a>
        ${course.requirementSourceUrl ? `<a href="${esc(course.requirementSourceUrl)}" target="_blank" rel="noopener">必修区分の根拠（履修便覧）</a>` : ''}
        ${d.campusSourceUrl ? `<a href="${esc(d.campusSourceUrl)}" target="_blank" rel="noopener">キャンパス</a>` : ''}
      </div>
    </div>
  `;

  bindGradingRawToggle(host);
}

/** 「原文を見る / 原文を閉じる」の開閉 */
function bindGradingRawToggle(root) {
  root.querySelectorAll('.grading-raw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = root.querySelector('#' + btn.dataset.target);
      if (!target) return;
      const open = target.hasAttribute('hidden');
      if (open) target.removeAttribute('hidden');
      else target.setAttribute('hidden', '');
      btn.textContent = open ? '原文を閉じる' : '原文を見る';
    });
  });
}

export function initCoursePage() {
  const course = courses.find(c => c.id === parseInt(new URL(location.href).hash.split('/').pop()));
  if (course) loadOfficialDetail(course);

  const collapsible = document.getElementById('basicInfoCollapsible');
  if (collapsible) {
    collapsible.querySelector('.info-card-title').addEventListener('click', () => {
      collapsible.classList.toggle('open');
    });
  }

  const instructorSelect = document.getElementById('instructorSelect');
  const selectedInstructorName = document.getElementById('selectedInstructorName');
  if (instructorSelect && selectedInstructorName) {
    instructorSelect.addEventListener('change', () => {
      selectedInstructorName.textContent = instructorSelect.value;
    });
  }
}

// ===== キャリアパスページ =====
export function renderCareerPage(params) {
  const selectedId = params?.select || null;

  return `
    ${renderHeader('なりたい将来像')}
    <div class="page-content">
      ${renderTimetableTabs('career')}

      <div class="section">
        <p style="font-size:14px;color:var(--text-secondary);margin-bottom:16px;line-height:1.6">
          なりたい将来像を選ぶと、おすすめの授業を表示します。
        </p>
        <div class="career-grid" id="careerGrid">
          ${careers.map(c => `
            <div class="career-card ${selectedId === c.id ? 'selected' : ''}" data-career="${c.id}">
              <div class="career-icon">${c.icon}</div>
              <div class="career-label">${c.label}</div>
              <div class="career-desc">${c.description}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div id="careerResults">
        ${selectedId ? renderCareerResults(selectedId) : ''}
      </div>
    </div>
    ${renderLayout('timetable')}
  `;
}

function renderCareerResults(careerId) {
  const career = careers.find(c => c.id === careerId);
  if (!career) return '';

  const occupation = getOccupation(careerId);
  const scoped = getScopedCourses();

  // 承認済みのキーワード表が無い職業は、こちらで語を作って判定しない。
  if (!occupation) {
    return `
      <div class="career-results animate-in">
        <div class="career-results-title">${career.icon} ${career.label}になるために</div>
        <div class="career-empty">
          この職業は、判定に使うキーワード表がまだ承認されていないため、おすすめを出せません。<br>
          おすすめは、シラバスの「到達目標」の原文と、人が確認したキーワード表との照合だけで決めています。
        </div>
      </div>
    `;
  }

  if (scoped.length === 0) {
    return `
      <div class="career-results animate-in">
        <div class="career-results-title">${career.icon} ${career.label}になるために</div>
        <div class="career-empty">ホーム画面で学部・学科を設定すると、その学科の授業から表示します。</div>
      </div>
    `;
  }

  // 到達目標の原文は学科別の detail ファイルにあるので、読み込んでから差し込む。
  // この関数の戻り値がDOMに入るのを待ってから動かす。
  setTimeout(() => loadCareerRecommendations(careerId), 0);

  return `
    <div class="career-results animate-in">
      <div class="career-results-title">${career.icon} ${career.label}になるために</div>
      <div class="career-results-desc">
        シラバスの「到達目標」に、この職業の中核となるキーワードが含まれる授業です。
        （補助）の語は確からしさを上げるためだけに使い、それだけでは候補にしません。
      </div>
      <div class="career-skill-map">
        ${occupation.keywordGroups.map(g => g.core === false
          ? `<span class="skill-badge">${esc(g.label)}（補助）</span>`
          : `<span class="skill-badge accent">${esc(g.label)}</span>`).join('')}
      </div>
      <div id="careerRecoHost">
        <div class="career-empty">到達目標を読み込んでいます…</div>
      </div>
    </div>
  `;
}

/**
 * シラバス原文には、表示の都合で文の途中に入った改行がある。
 * （例: 「アルゴリ\nズム」「経済学的な知識\nと教養」）
 * そのままだと語が分断されて一致しなかったり、引用文が途中で切れて読めないので、
 * 文末（。．！？）で終わっていない改行だけを詰める。文そのものは書き換えない。
 */
function unwrapSoftBreaks(text) {
  if (!text) return null;
  return text.replace(/([^。．！？\n])\n(?![\n・＊*①-⑳])/g, '$1');
}

/**
 * 将来像のおすすめを、シラバス「到達目標」の原文だけから計算して差し込む。
 * 科目名・担当教員・単位数では判定しない。
 */
async function loadCareerRecommendations(careerId) {
  const occupation = getOccupation(careerId);
  const scoped = getScopedCourses();
  const host = () => document.getElementById('careerRecoHost');
  if (!occupation || !host()) return;

  // 学科ぶんの detail をまとめて読み、courseId → 到達目標の原文 に直す
  const goalsByCourseId = new Map();
  const byUniversity = new Map();
  for (const c of scoped) {
    if (!c.universityId || !c.departmentId) continue;
    if (!byUniversity.has(c.universityId)) byUniversity.set(c.universityId, new Set());
    byUniversity.get(c.universityId).add(c.departmentId);
  }

  for (const [universityId, departmentIds] of byUniversity) {
    const loaderFor = LOADERS[universityId];
    if (!loaderFor) continue;
    const mod = await loaderFor();
    if (typeof mod.loadDetailMap !== 'function') continue;
    for (const departmentId of departmentIds) {
      const map = await mod.loadDetailMap(departmentId);
      for (const [courseId, detail] of Object.entries(map || {})) {
        if (detail && detail.learning_goals_raw) goalsByCourseId.set(courseId, detail.learning_goals_raw);
      }
    }
  }

  // 画面が切り替わっていたら書き込まない
  const target = host();
  if (!target) return;

  // 同じシラバス（courseId）がクラス違いで複数行に分かれていることがある。
  // おすすめ一覧では1件にまとめる。
  const unique = Array.from(new Map(scoped.map(c => [c.courseId, c])).values());

  const withGoals = unique.map(c => ({ ...c, learning_goals_raw: unwrapSoftBreaks(goalsByCourseId.get(c.courseId)) }));
  const judged = withGoals.filter(c => c.learning_goals_raw).length;

  // 同じ科目名がクラス違いで何枚も並ぶと読みにくいので、科目名でも1件にまとめる。
  // まとめるのは表示だけで、判定そのものは1科目ずつ行っている。
  // 先に多めに取り、まとめてから20件に切る。
  const seenNames = new Set();
  const matched = recommendCourses(withGoals, [careerId], { limit: withGoals.length });
  const results = matched
    .filter(r => !seenNames.has(r.course.title) && seenNames.add(r.course.title))
    .slice(0, 20);

  if (results.length === 0) {
    target.innerHTML = `
      <div class="career-empty">
        ${judged === 0
          ? 'この学科の授業は、シラバスの「到達目標」を取得できていないため判定できません。'
          : `到達目標を確認できた ${judged} 件のうち、この職業のキーワードに当てはまる授業はありませんでした。`}
      </div>`;
    return;
  }

  target.innerHTML = results.map((r, i) => `
    <div class="career-recommend-reason">
      💡 <strong>${esc(r.course.title)}</strong>をおすすめする理由：
      ${(r.reasons.filter(x => x.core).length ? r.reasons.filter(x => x.core) : r.reasons)
        .map(x => esc(x.group)).join('・')}に関する記述が到達目標にあります
      ${r.reasons.some(x => x.core === false)
        ? `<span class="career-reason-sub">（補助：${r.reasons.filter(x => x.core === false).map(x => esc(x.group)).join('・')}）</span>`
        : ''}
      ${Array.from(new Set((r.reasons.filter(x => x.core).length ? r.reasons.filter(x => x.core) : r.reasons)
        .map(x => x.snippet).filter(Boolean))).slice(0, 2).map(snippet => ({ snippet })).map(x => `
        <div class="career-reason-quote">「${esc(x.snippet)}」<span class="career-reason-source">― シラバス「到達目標」より</span></div>
      `).join('')}
    </div>
    ${renderCourseCard(r.course, i)}
  `).join('')
    + `<div class="career-judged-note">
        到達目標を確認できた ${judged} 件のうち ${matched.length} 件が該当。
        同じ科目名はまとめて ${results.length} 件を表示しています。
        ${Number(getAffiliation().grade)
          ? `対象は${esc(getAffiliation().grade)}年次で履修できる授業です。`
          : ''}
      </div>`;
}

export function initCareerPage() {
  const grid = document.getElementById('careerGrid');
  const results = document.getElementById('careerResults');
  let selectedCareerId = null;

  // URLから初期選択を取得
  const hash = window.location.hash;
  const urlParams = new URLSearchParams(hash.includes('?') ? hash.split('?')[1] : '');
  selectedCareerId = urlParams.get('select') || null;

  grid?.querySelectorAll('.career-card').forEach(card => {
    card.addEventListener('click', () => {
      const careerId = card.dataset.career;
      if (selectedCareerId === careerId) {
        // 同じカードをタップ → 選択解除
        selectedCareerId = null;
        grid.querySelectorAll('.career-card').forEach(c => c.classList.remove('selected'));
        results.innerHTML = '';
      } else {
        // 新規選択
        selectedCareerId = careerId;
        grid.querySelectorAll('.career-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        results.innerHTML = renderCareerResults(careerId);
      }
    });
  });
}

// ===== フィルターページ =====
export function renderFilterPage() {
  // 内部表現は monday / tuesday … に統一し、表示だけ 月・火… にする。
  // 曜日と時限は、その大学の公式データ（授業時間・開講曜日）に合わせて出す。
  const university = getUniversity(getAffiliation().universityId);
  const dayOptions = (university ? university.days : ['月', '火', '水', '木', '金'])
    .map(jp => ({ code: DAY_FROM_JP[jp], label: jp }))
    .filter(d => d.code);
  const periodOptions = university && university.classPeriods.length
    ? university.classPeriods.map(p => p.period)
    : [1, 2, 3, 4, 5];

  // この画面は配当年次を自分で選び直せるようにするため、学年では絞らずに受け取る。
  // 初期状態では設定中の学年のチップを選んだ状態にする。
  const scoped = getScopedCourses({ ignoreGrade: true });

  // 曜日・時限がどれだけ判明しているかを数えて、画面に明示する
  const plan = getPlan();
  const scheduleCoverage = {
    total: scoped.length,
    withSchedule: scoped.filter(c => getCourseSchedule(c, plan).length).length
  };
  const scopeUniversityName = university ? university.name : '';

  // 配当年次の選択肢。薬学部のように6年制の学科もあるため、データの最大年次に合わせる。
  const maxGrade = Math.max(4, ...scoped.flatMap(c => c.targetGrades || []));
  const gradeOptions = Array.from({ length: maxGrade }, (_, i) => i + 1);
  const currentGrade = Number(getAffiliation().grade) || null;
  const unknownGradeCount = scoped.filter(c => !(c.targetGrades || []).length).length;

  const categories = [...new Set(scoped.map(c => c.category))];
  const allSkills = [...new Set(scoped.flatMap(c => c.skills))].sort();
  const faculties = [...new Set(scoped.map(c => c.faculty))];
  const universities = [...new Set(scoped.map(c => c.university))].sort();

  return `
    ${renderHeader('条件でさがす')}
    <div class="page-content">
      ${renderScopeBanner()}

      ${renderSearchBar('キーワードで絞り込み', 'filterSearchInput')}

      ${getAffiliation().universityId ? '' : `
      <div class="filter-group">
        <div class="filter-label">🏫 大学名</div>
        <div class="filter-options" id="filterUniversities">
          ${universities.map(u => `<button class="filter-chip" data-value="${u}">${u}</button>`).join('')}
        </div>
      </div>`}

      <div class="filter-group">
        <div class="filter-label">配当年次</div>
        <div class="filter-options" id="filterGrades">
          ${gradeOptions.map(g => `
            <button class="filter-chip ${g === currentGrade ? 'active' : ''}" data-value="${g}">${g}年次</button>
          `).join('')}
          ${unknownGradeCount
            ? '<button class="filter-chip" data-value="published">配当年次が公開されている授業だけ</button>'
            : ''}
        </div>
        <div class="filter-note">
          ${currentGrade
            ? `設定中の${currentGrade}年次で履修できる授業に絞っています。他の年次も見たいときはチップを追加・解除してください。`
            : 'ホーム画面で学年を設定すると、履修できる年次の授業だけを最初から表示します。'}
          ${unknownGradeCount
            ? `<br>${esc(scopeUniversityName || 'この大学')}は ${unknownGradeCount} 件の配当年次を公開していないため、これらはどの学年でも表示されます。
               推測で年次を補うことはしません。右のチップで非表示にできます。`
            : ''}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">曜日</div>
        <div class="filter-options" id="filterDays">
          ${dayOptions.map(d => `<button class="filter-chip" data-value="${d.code}">${d.label}</button>`).join('')}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">時限</div>
        <div class="filter-options" id="filterPeriods">
          ${periodOptions.map(p => `<button class="filter-chip" data-value="${p}">${p}限</button>`).join('')}
        </div>
        ${scheduleCoverage.total > 0 && scheduleCoverage.withSchedule === 0 ? `
          <div class="filter-note">
            ${scopeUniversityName || 'この大学'}は授業の曜日・時限を一般公開していないため、
            そのままでは曜日・時限で絞り込めません。
            時間割画面で自分のコマを設定すると、その授業はここでも絞り込めるようになります。
          </div>
        ` : scheduleCoverage.withSchedule < scheduleCoverage.total ? `
          <div class="filter-note">
            曜日・時限が判明しているのは ${scheduleCoverage.withSchedule} / ${scheduleCoverage.total} 件です。
            公式に公開されていない授業は、曜日・時限で絞り込むと除外されます。
          </div>
        ` : ''}
      </div>

      <div class="filter-group">
        <div class="filter-label">開講期</div>
        <div class="filter-options" id="filterSemester">
          <button class="filter-chip" data-value="first">前期</button>
          <button class="filter-chip" data-value="second">後期</button>
          <button class="filter-chip" data-value="full_year">通年</button>
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">履修区分</div>
        <div class="filter-note" id="filterRequiredNote" hidden></div>
        <div class="filter-options" id="filterRequiredTypes">
          ${Object.entries(REQUIRED_TYPE_SHORT)
            .filter(([k]) => scoped.some(c => c.requiredType === k))
            .map(([k, label]) => `<button class="filter-chip" data-value="${k}">${label}</button>`).join('')}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">カテゴリ</div>
        <div class="filter-options" id="filterCategories">
          ${categories.map(c => `<button class="filter-chip" data-value="${esc(c)}">${esc(categoryChipLabel(c, describeAffiliation()))}</button>`).join('')}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">学部</div>
        <div class="filter-options" id="filterFaculties">
          ${faculties.map(f => `<button class="filter-chip" data-value="${f}">${f}</button>`).join('')}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">難易度</div>
        <div class="filter-options" id="filterDifficulty">
          ${['入門 (1)', 'やさしい (2)', '標準 (3)', '発展 (4)'].map((d, i) => `<button class="filter-chip" data-value="${i + 1}">${d}</button>`).join('')}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">身につくスキル</div>
        <div class="filter-options" id="filterSkills">
          ${allSkills.map(s => `<button class="filter-chip" data-value="${s}">${s}</button>`).join('')}
        </div>
      </div>

      <div class="filter-group">
        <div class="filter-label">並び替え</div>
        <div class="filter-options" id="filterSort">
          <button class="filter-chip active" data-value="satisfaction">満足度順</button>
          <button class="filter-chip" data-value="difficulty-asc">難易度:低→高</button>
          <button class="filter-chip" data-value="difficulty-desc">難易度:高→低</button>
          <button class="filter-chip" data-value="enroll">履修者数順</button>
        </div>
      </div>

      <button class="filter-apply-btn" id="filterApplyBtn">検索結果を表示</button>
      <div class="filter-result-count" id="filterResultCount"></div>

      <div id="filterResults" style="margin-top:20px"></div>
    </div>
    ${renderLayout('filter')}
  `;
}

export function initFilterPage() {
  // Toggle chips
  document.querySelectorAll('.filter-options').forEach(group => {
    const isSort = group.id === 'filterSort';
    group.querySelectorAll('.filter-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        if (isSort) {
          group.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
        }
        chip.classList.toggle('active');
        applyFilters();
      });
    });
  });

  document.getElementById('filterApplyBtn')?.addEventListener('click', applyFilters);
  document.getElementById('filterSearchInput')?.addEventListener('input', applyFilters);

  // 初期表示時にも全科目を一覧表示
  applyFilters();
}

function getActiveValues(containerId) {
  return Array.from(document.querySelectorAll(`#${containerId} .filter-chip.active`)).map(c => c.dataset.value);
}

/**
 * 授業の開講曜日・時限を返す。
 *  1. 公式データ（schedule）
 *  2. 大学が公開していない場合、ユーザーが時間割で設定したコマ
 * どちらも無ければ空配列（＝曜日・時限 不明）。
 */
function getCourseSchedule(course, plan) {
  if (course.schedule && course.schedule.length) return course.schedule;
  if (!course.courseCode || !plan) return [];

  // 科目番号の先頭2桁は入学年度なので、同じ科目でも年度が違うと一致しない
  // （必修データは 25UARC2211、検索インデックスは 26UARC2211）。
  // 先頭2桁を除いた部分で突き合わせる。
  const key = String(course.courseCode).slice(2);
  const saved = plan[course.courseCode]
    || Object.entries(plan).find(([code]) => String(code).slice(2) === key)?.[1];

  return saved && saved.schedule && saved.schedule.length ? saved.schedule : [];
}

/**
 * その授業が、いまの所属設定（大学・学部・学科・入学年度）の学生に
 * 該当するかどうか。必修の絞り込みに使う。
 *
 * 判定材料は授業データ側の universityId / facultyId / departmentId /
 * admissionYears。データに無い項目では絞り込まない。
 * 配当年次は matchesGrade（探す画面の「配当年次」チップ）が担当する。
 */
function matchesAffiliation(course, affiliation) {
  if (!affiliation.universityId) return true;           // 所属未設定なら絞らない
  if (course.universityId !== affiliation.universityId) return false;

  if (affiliation.facultyId && course.facultyId && course.facultyId !== affiliation.facultyId) return false;
  if (affiliation.departmentId && course.departmentId && course.departmentId !== affiliation.departmentId) return false;

  // 入学年度：その入学年度の履修便覧に載っている科目か
  const admissionYear = Number(affiliation.admissionYear);
  if (admissionYear) {
    const years = (course.admissionYears && course.admissionYears.length)
      ? course.admissionYears
      : (course.admissionYear != null ? [course.admissionYear] : []);
    if (years.length && !years.includes(admissionYear)) return false;
  }

  // 学年（配当年次）はこの関数では見ない。
  // 探す画面の「配当年次」チップで絞るようにしたため、ここで重ねて絞ると
  // 年次チップを外しても必修だけ絞られたままになってしまう。
  return true;
}

const FILTER_PAGE_SIZE = 40;
/** ホームの一覧も同じ件数ずつ出す */
const HOME_PAGE_SIZE = 40;
let filterLimit = FILTER_PAGE_SIZE;

function applyFilters(keepLimit = false) {
  if (!keepLimit) filterLimit = FILTER_PAGE_SIZE;
  const universities = getActiveValues('filterUniversities');
  // 「published」は年次ではなく「配当年次が公開されている授業だけ」のチップ
  const gradeValues = getActiveValues('filterGrades');
  const grades = gradeValues.filter(v => v !== 'published').map(Number);
  const days = getActiveValues('filterDays');
  const periods = getActiveValues('filterPeriods').map(Number);
  const categories = getActiveValues('filterCategories');
  const faculties = getActiveValues('filterFaculties');
  const difficulties = getActiveValues('filterDifficulty').map(Number);
  const requiredTypes = getActiveValues('filterRequiredTypes');
  const semesters = getActiveValues('filterSemester');
  const skills = getActiveValues('filterSkills');
  const sortBy = getActiveValues('filterSort')[0] || 'satisfaction';
  const query = (document.getElementById('filterSearchInput')?.value || '').toLowerCase();

  // 学年での絞り込みは下の「配当年次」チップで行うため、ここでは学年を見ない。
  let filtered = [...getScopedCourses({ ignoreGrade: true })];

  // 配当年次。選んだ年次のどれかで履修できる授業を残す。
  // 配当年次が公開されていない授業は判断材料が無いため除外しない。
  // 「公開されている授業だけ」を選んだときは、未公開のものを隠す。
  const onlyPublishedGrade = gradeValues.includes('published');
  const gradeNumbers = grades.filter(g => Number.isFinite(g));
  if (onlyPublishedGrade) {
    filtered = filtered.filter(c => (c.targetGrades || []).length);
  }
  if (gradeNumbers.length) {
    filtered = filtered.filter(c => gradeNumbers.some(g => matchesGrade(c, g)));
  }

  if (query) {
    filtered = filtered.filter(c =>
      c.title.toLowerCase().includes(query) ||
      (c.skills || []).some(s => s.toLowerCase().includes(query)) ||
      (c.university && c.university.toLowerCase().includes(query))
    );
  }
  if (universities.length) filtered = filtered.filter(c => universities.includes(c.university));
  // 曜日・時限は schedule[] を見る。
  //  ・1科目が複数時限（periods: [1, 2]）なら、どちらの時限で検索してもヒットする
  //  ・週に複数回（要素が複数）なら、どの回でもヒットする
  if (days.length || periods.length) {
    const plan = getPlan();
    filtered = filtered.filter(c => {
      const schedule = getCourseSchedule(c, plan);
      if (!schedule.length) return false;   // 曜日・時限が不明な授業は対象外
      return schedule.some(slot =>
        (!days.length || days.includes(slot.dayOfWeek)) &&
        (!periods.length || (slot.periods || []).some(p => periods.includes(Number(p))))
      );
    });
  }
  if (categories.length) filtered = filtered.filter(c => categories.includes(c.category));
  if (faculties.length) filtered = filtered.filter(c => faculties.includes(c.faculty));
  if (difficulties.length) filtered = filtered.filter(c => difficulties.includes(c.difficulty));
  // 開講期。通年科目は前期・後期のどちらを選んでも表示する。
  if (semesters.length) {
    filtered = filtered.filter(c => {
      const code = c.semesterCode || toSemesterCode(c.semester);
      return code === 'full_year' || semesters.includes(code);
    });
  }

  // 履修区分での絞り込み。
  // 「必修」を選んだときは、その学生（大学・学部・学科・入学年度・学年）に
  // 実際に該当する必修科目だけに絞る。他学部・他学科・他大学の必修は出さない。
  if (requiredTypes.length) {
    const affiliation = getAffiliation();
    filtered = filtered.filter(c => {
      if (!requiredTypes.includes(c.requiredType)) return false;
      if (c.requiredType !== 'required') return true;   // 共通・資格・選択は所属で絞らない
      return matchesAffiliation(c, affiliation);
    });
  }
  if (skills.length) filtered = filtered.filter(c => (c.skills || []).some(s => skills.includes(s)));

  // Sort
  switch (sortBy) {
    case 'satisfaction': filtered.sort((a, b) => (b.satisfaction ?? -1) - (a.satisfaction ?? -1)); break;
    case 'difficulty-asc': filtered.sort((a, b) => (a.difficulty ?? 99) - (b.difficulty ?? 99)); break;
    case 'difficulty-desc': filtered.sort((a, b) => (b.difficulty ?? -1) - (a.difficulty ?? -1)); break;
    case 'enroll': filtered.sort((a, b) => (b.semesterEnrollCount ?? -1) - (a.semesterEnrollCount ?? -1)); break;
  }

  const resultsEl = document.getElementById('filterResults');
  const countEl = document.getElementById('filterResultCount');

  // 武庫川女子大学は公式データが2,856件あるため、表示数を区切って追加読み込みする
  // 「必修」を選んでいるときは、どの条件で絞っているのかを明示する
  const noteEl = document.getElementById('filterRequiredNote');
  if (noteEl) {
    if (requiredTypes.includes('required')) {
      const info = describeAffiliation();
      noteEl.hidden = false;
      noteEl.innerHTML = info.university
        ? `${esc(info.university)} ${esc(info.faculty)} ${esc(info.department)} ／ ${esc(info.admissionYear)}年度入学 に該当する必修科目だけを表示しています。`
          + (grades.length ? `（配当年次は ${grades.map(g => g + '年次').join('・')}）` : '（配当年次では絞っていません）')
        : 'ホーム画面で大学・学部・学科・入学年度を設定すると、あなたに該当する必修科目だけに絞り込めます。';
    } else {
      noteEl.hidden = true;
    }
  }

  const shown = filtered.slice(0, filterLimit);
  countEl.textContent = filtered.length > shown.length
    ? `${filtered.length}件中 ${shown.length}件を表示`
    : `${filtered.length}件の授業が見つかりました`;

  resultsEl.innerHTML = filtered.length
    ? shown.map((c, i) => renderCourseCard(c, i)).join('') +
      (filtered.length > shown.length
        ? `<button class="filter-more-btn" id="filterMoreBtn">さらに${Math.min(FILTER_PAGE_SIZE, filtered.length - shown.length)}件を表示</button>`
        : '')
    : (getScopedCourses({ ignoreGrade: true }).length === 0
      ? renderCourseLoadState()
      : '<div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-title">条件に合う授業がありません</div><div class="empty-state-text">条件を変更してお試しください</div></div>');

  document.getElementById('filterMoreBtn')?.addEventListener('click', () => {
    filterLimit += FILTER_PAGE_SIZE;
    applyFilters(true);
  });
}

// ===== お気に入りページ =====
export function renderFavoritesPage() {
  const favIds = getFavorites();
  // ログイン中の大学の授業だけを対象にする。
  // 自分で登録したお気に入りなので、配当年次では絞らない
  // （来年度に履修する予定の授業を入れていても消えないようにする）。
  const scoped = getScopedCourses({ ignoreGrade: true });
  const favCourses = favIds.map(id => scoped.find(c => c.id === id)).filter(Boolean);
  const days = ['月', '火', '水', '木', '金'];

  // 時間割データ
  const timetable = {};
  favCourses.forEach(c => {
    const key = `${c.day}-${c.period}`;
    if (!timetable[key]) timetable[key] = [];
    timetable[key].push(c);
  });

  return `
    ${renderHeader('お気に入り')}
    <div class="page-content">
      ${favCourses.length > 0 ? `
        <div class="timetable">
          <div class="timetable-title">📅 時間割プレビュー</div>
          <div class="timetable-grid">
            <div class="timetable-header"></div>
            ${days.map(d => `<div class="timetable-header">${d}</div>`).join('')}
            ${[1,2,3,4,5].map(period => `
              <div class="timetable-period">${period}限</div>
              ${days.map(day => {
                const cells = timetable[`${day}-${period}`] || [];
                return cells.length > 0
                  ? `<div class="timetable-cell filled ${cells.length > 1 ? 'conflict' : ''}" onclick="window.appNavigate('/course/${cells[0].id}')" title="${cells.map(c=>c.title).join(' / ')}">${cells.length > 1 ? '⚠️' + cells[0].title.slice(0,3) : cells[0].title.slice(0,4)}</div>`
                  : `<div class="timetable-cell"></div>`;
              }).join('')}
            `).join('')}
          </div>
        </div>

        <div class="section">
          <div class="section-header">
            <h2 class="section-title">保存した授業</h2>
            <span style="font-size:14px;color:var(--text-secondary)">${favCourses.length}件</span>
          </div>
          ${favCourses.map((c, i) => renderCourseCard(c, i)).join('')}
        </div>
      ` : `
        <div class="empty-state">
          <div class="empty-state-icon">💫</div>
          <div class="empty-state-title">まだお気に入りがありません</div>
          <div class="empty-state-text">気になる授業の ❤️ をタップして<br>お気に入りに追加しましょう</div>
        </div>
      `}
    </div>
    ${renderLayout('favorites')}
  `;
}

// ===== 出席管理ページ =====
/** いまの月から前期・後期を決める（4〜9月＝前期） */
function currentSemesterCode() {
  const month = new Date().getMonth() + 1;
  return month >= 4 && month <= 9 ? 'first' : 'second';
}

/** 時間割のエントリに対応する授業データを探す。見つからなければ null */
function allCoursesById(entry) {
  if (entry.courseCode) {
    const hit = courses.find(c => c.courseCode === entry.courseCode);
    if (hit) return hit;
  }
  return courses.find(c => c.title === entry.name) || null;
}

export function renderAttendancePage() {
  // 出欠は時間割に入れた授業について出す。
  // 実際の出欠は大学の学務システムにあり取得できないため、ここに出すのは
  // 画面を確かめるためのサンプルの数字。画面にもその旨を明記する。
  const semesterCode = currentSemesterCode();
  const timetable = buildTimetable({ semesterCode });

  const enrolledCourses = timetable.entries.map(e => {
    const course = allCoursesById(e);
    return {
      course: course || { id: null, title: e.name, subtitle: e.courseCode || '' },
      entry: e,
      stats: sampleAttendance(e.planKey || e.key, {
        totalClasses: 15,
        semesterCode
      })
    };
  });

  // 全体の出席率を計算。
  // 時間割が空のときは合計が全部0になってしまうので、そのときもサンプルの数字を入れる。
  const summarySource = enrolledCourses.length
    ? enrolledCourses.map(e => e.stats)
    : ['sample-1', 'sample-2', 'sample-3', 'sample-4', 'sample-5']
      .map(k => sampleAttendance(k, { totalClasses: 15, semesterCode }));

  const totalPresent = summarySource.reduce((sum, s) => sum + s.present, 0);
  const totalLate = summarySource.reduce((sum, s) => sum + s.late, 0);
  const totalAbsent = summarySource.reduce((sum, s) => sum + s.absent, 0);
  const totalAttended = summarySource.reduce((sum, s) => sum + s.attended, 0);
  const totalRemaining = summarySource.reduce((sum, s) => sum + s.remaining, 0);
  const overallRate = totalAttended > 0 ? Math.round(((totalPresent + totalLate) / totalAttended) * 100) : 0;

  const rateClass = overallRate >= 80 ? 'good' : overallRate >= 60 ? 'warning' : 'danger';

  // 警告チェック
  const warningCourses = enrolledCourses.filter(e => e.stats.absent >= 2);

  // SVG円グラフ計算
  const circumference = 2 * Math.PI * 32;
  const offset = circumference - (overallRate / 100) * circumference;

  return `
    ${renderHeader('出席管理')}
    <div class="page-content">
      ${renderTimetableTabs('attendance')}

      <div class="attendance-sample-note">※ 出欠の回数はサンプルの数値です。</div>

      ${enrolledCourses.length === 0 ? `
        <div class="empty-state">
          <div class="empty-state-icon">🗓️</div>
          <div class="empty-state-title">時間割に授業がありません</div>
          <div class="empty-state-text">時間割に授業を追加すると、ここに出欠の見本が出ます。</div>
          <button class="tt-cta" onclick="window.appNavigate('/timetable')">時間割を開く</button>
        </div>
      ` : ''}

      ${warningCourses.length > 0 ? `
        <div class="attendance-warning ${warningCourses.some(e => e.stats.absent >= 3) ? 'attendance-danger' : ''}">
          <span class="attendance-warning-icon">⚠️</span>
          <div>
            ${warningCourses.map(e =>
              `<strong>${e.course.title}</strong>の欠席が${e.stats.absent}回です。${e.stats.absent >= 3 ? '単位取得が危険です。' : '注意してください。'}`
            ).join('<br>')}
          </div>
        </div>
      ` : ''}

      <div class="attendance-summary animate-in">
        <div class="attendance-summary-title">全体の出席状況</div>
        <div class="attendance-overall">
          <div class="attendance-ring">
            <svg viewBox="0 0 80 80">
              <circle class="attendance-ring-bg" cx="40" cy="40" r="32"/>
              <circle class="attendance-ring-fill ${rateClass}" cx="40" cy="40" r="32"
                stroke-dasharray="${circumference}"
                stroke-dashoffset="${offset}"/>
            </svg>
            <span class="attendance-ring-text">${overallRate}%</span>
          </div>
          <div class="attendance-counts">
            <div class="attendance-count-item">
              <div class="attendance-count-value present">${totalPresent}</div>
              <div class="attendance-count-label">出席</div>
            </div>
            <div class="attendance-count-item">
              <div class="attendance-count-value late">${totalLate}</div>
              <div class="attendance-count-label">遅刻</div>
            </div>
            <div class="attendance-count-item">
              <div class="attendance-count-value absent">${totalAbsent}</div>
              <div class="attendance-count-label">欠席</div>
            </div>
            <div class="attendance-count-item">
              <div class="attendance-count-value remaining">${totalRemaining}</div>
              <div class="attendance-count-label">残り</div>
            </div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-header">
          <h2 class="section-title">履修中の授業</h2>
          <span style="font-size:14px;color:var(--text-secondary)">${enrolledCourses.length}科目</span>
        </div>
        ${enrolledCourses.map((e, i) => renderAttendanceCourseCard(e.course, e.stats, i)).join('')}
      </div>
    </div>
    ${renderLayout('timetable')}
  `;
}

function renderAttendanceCourseCard(course, stats, index) {
  const rateClass = stats.rate >= 80 ? 'good' : stats.rate >= 60 ? 'warning' : 'danger';
  return `
    <div class="attendance-course-card animate-in" style="animation-delay:${index * 0.05}s"
         ${course.id ? `onclick="window.appNavigate('/attendance/${course.id}')"` : ''}>
      <div class="attendance-course-header">
        <span class="attendance-course-title">${esc(course.title)}</span>
        <span class="attendance-course-schedule">${course.day && course.period
          ? esc(course.day) + esc(course.period) + '限'
          : '曜日・時限 未確定'}</span>
      </div>
      <div class="attendance-rate-bar">
        <div class="attendance-rate-track">
          <div class="attendance-rate-fill ${rateClass}" style="width:${stats.rate}%"></div>
        </div>
        <span class="attendance-rate-value ${rateClass}">${stats.rate}%</span>
      </div>
      <div class="attendance-course-counts">
        <span>✅ 出席 ${stats.present}</span>
        <span>⏰ 遅刻 ${stats.late}</span>
        <span>❌ 欠席 ${stats.absent}</span>
        <span>📅 残り ${stats.remaining}回</span>
      </div>
    </div>
  `;
}

// ===== 出席詳細ページ =====
export function renderAttendanceDetailPage(params) {
  const courseId = parseInt(params.id);
  const course = courses.find(c => c.id === courseId);
  const stats = getAttendanceStats(courseId);

  if (!course || !stats) return `${renderHeader('出席詳細', true)}<div class="page-content"><p>データが見つかりません</p></div>${renderLayout('timetable')}`;

  const rateClass = stats.rate >= 80 ? 'good' : stats.rate >= 60 ? 'warning' : 'danger';
  const circumference = 2 * Math.PI * 32;
  const offset = circumference - (stats.rate / 100) * circumference;

  const weekDays = ['日', '月', '火', '水', '木', '金', '土'];
  const statusLabels = { present: '出席', late: '遅刻', absent: '欠席' };

  return `
    ${renderHeader(esc(course.title), true)}
    <div class="page-content">
      ${stats.absent >= 2 ? `
        <div class="attendance-warning ${stats.absent >= 3 ? 'attendance-danger' : ''}">
          <span class="attendance-warning-icon">${stats.absent >= 3 ? '🚨' : '⚠️'}</span>
          <div>
            欠席が<strong>${stats.absent}回</strong>です。
            ${stats.absent >= 3
              ? 'これ以上の欠席は単位取得に影響する可能性があります。'
              : 'あと1回の欠席で警告ラインに達します。'}
          </div>
        </div>
      ` : ''}

      <div class="attendance-summary animate-in">
        <div class="attendance-summary-title">${course.day}${course.period}限 ・ ${course.semester} ・ ${course.credits}単位</div>
        <div class="attendance-overall">
          <div class="attendance-ring">
            <svg viewBox="0 0 80 80">
              <circle class="attendance-ring-bg" cx="40" cy="40" r="32"/>
              <circle class="attendance-ring-fill ${rateClass}" cx="40" cy="40" r="32"
                stroke-dasharray="${circumference}"
                stroke-dashoffset="${offset}"/>
            </svg>
            <span class="attendance-ring-text">${stats.rate}%</span>
          </div>
          <div class="attendance-counts">
            <div class="attendance-count-item">
              <div class="attendance-count-value present">${stats.present}</div>
              <div class="attendance-count-label">出席</div>
            </div>
            <div class="attendance-count-item">
              <div class="attendance-count-value late">${stats.late}</div>
              <div class="attendance-count-label">遅刻</div>
            </div>
            <div class="attendance-count-item">
              <div class="attendance-count-value absent">${stats.absent}</div>
              <div class="attendance-count-label">欠席</div>
            </div>
            <div class="attendance-count-item">
              <div class="attendance-count-value remaining">${stats.remaining}</div>
              <div class="attendance-count-label">残り</div>
            </div>
          </div>
        </div>
      </div>

      <div class="attendance-detail-card animate-in" style="animation-delay:0.1s">
        <div class="attendance-detail-title">📋 出席記録</div>
        <div class="attendance-record-list">
          ${stats.records.slice().reverse().map((r, i) => {
            const d = new Date(r.date);
            const weekDay = weekDays[d.getDay()];
            const month = d.getMonth() + 1;
            const day = d.getDate();
            const weekNum = stats.records.length - i;
            return `
              <div class="attendance-record-row">
                <div>
                  <span class="attendance-record-date">第${weekNum}回 ${month}/${day}</span>
                  <span class="attendance-record-week">(${weekDay})</span>
                </div>
                <span class="attendance-status-badge ${r.status}">${statusLabels[r.status]}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="info-card animate-in" style="animation-delay:0.15s;cursor:pointer" onclick="window.appNavigate('/course/${course.id}')">
        <div class="info-card-title">📖 授業詳細を見る</div>
        <p style="font-size:13px;color:var(--text-secondary)">${course.title} - ${course.subtitle}</p>
      </div>
    </div>
    ${renderLayout('timetable')}
  `;
}

// ===== プロフィールページ =====

const AVATAR_OPTIONS = ['😊', '😎', '🤓', '🧑‍💻', '🎓', '🦊', '🐱', '🌸', '⭐', '🔥', '🎵', '🌈'];
const INTEREST_OPTIONS = ['プログラミング', 'デザイン', 'マーケティング', 'データ分析', '映像制作', '心理学', '経済学', '起業', 'AI・機械学習', '環境問題', '統計学', '語学'];

export function renderProfilePage() {
  const profile = getProfile();
  const setup = isProfileSetup();
  const favCount = getFavorites().length;
  const enrolledCount = enrollments.filter(e => e.enrolled).length;

  if (!setup) {
    return renderProfileEditPage();
  }

  const careerObj = careers.find(c => c.id === profile.career);
  return `
    ${renderHeader('マイプロフィール', true)}
    <div class="page-content">
      <div class="profile-header-card animate-in">
        <div class="profile-avatar">${profile.avatar}</div>
        <div class="profile-nickname">${profile.nickname}</div>
        <div class="profile-university-label">${profile.university} ${profile.faculty ? '/ ' + profile.faculty : ''}</div>
        <div class="profile-stats-row">
          <div class="profile-stat">
            <div class="profile-stat-value">${enrolledCount}</div>
            <div class="profile-stat-label">履修中</div>
          </div>
          <div class="profile-stat">
            <div class="profile-stat-value">${favCount}</div>
            <div class="profile-stat-label">お気に入り</div>
          </div>
          <div class="profile-stat">
            <div class="profile-stat-value">${profile.year || '-'}${profile.year ? '年' : ''}</div>
            <div class="profile-stat-label">学年</div>
          </div>
        </div>
      </div>

      ${profile.bio ? `
        <div class="profile-info-card animate-in" style="animation-delay:0.05s">
          <div class="profile-info-title">💬 ひとこと</div>
          <div class="profile-bio">${profile.bio}</div>
        </div>
      ` : ''}

      ${profile.interests.length > 0 ? `
        <div class="profile-info-card animate-in" style="animation-delay:0.1s">
          <div class="profile-info-title">🎯 興味のある分野</div>
          <div class="profile-interests">
            ${profile.interests.map(i => `<span class="profile-interest-tag">${i}</span>`).join('')}
          </div>
        </div>
      ` : ''}

      ${careerObj ? `
        <div class="profile-info-card animate-in" style="animation-delay:0.15s">
          <div class="profile-info-title">🚀 目指す将来像</div>
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:28px">${careerObj.icon}</span>
            <div>
              <div style="font-size:15px;font-weight:600">${careerObj.label}</div>
              <div style="font-size:12px;color:var(--text-secondary)">${careerObj.description}</div>
            </div>
          </div>
        </div>
      ` : ''}

      <div class="profile-info-card animate-in" style="animation-delay:0.2s">
        <div class="profile-info-title">📋 登録情報</div>
        <div class="profile-info-grid">
          <div class="profile-info-item"><dt>大学</dt><dd>${profile.university}</dd></div>
          <div class="profile-info-item"><dt>学部</dt><dd>${profile.faculty || '未設定'}</dd></div>
          <div class="profile-info-item"><dt>学年</dt><dd>${profile.year ? profile.year + '年' : '未設定'}</dd></div>
          <div class="profile-info-item"><dt>将来像</dt><dd>${careerObj ? careerObj.label : '未設定'}</dd></div>
        </div>
      </div>

      <button class="profile-edit-btn" onclick="window.appNavigate('/profile/edit')">✏️ プロフィールを編集</button>
    </div>
  `;
}

export function renderProfileEditPage() {
  const profile = getProfile();
  const universities = [...new Set(courses.map(c => c.university))].sort();
  const faculties = [...new Set(courses.map(c => c.faculty))].sort();
  const isNew = !isProfileSetup();

  return `
    ${renderHeader(isNew ? 'プロフィール設定' : 'プロフィール編集', !isNew)}
    <div class="page-content">
      ${isNew ? `
        <div style="text-align:center;margin-bottom:20px" class="animate-in">
          <div style="font-size:40px;margin-bottom:8px">👋</div>
          <div style="font-size:18px;font-weight:700;margin-bottom:4px">ようこそ、キャンナビへ！</div>
          <div style="font-size:13px;color:var(--text-secondary);line-height:1.6">あなたに合った授業をおすすめするために<br>プロフィールを設定しましょう</div>
        </div>
      ` : ''}

      <div class="profile-info-card animate-in" style="animation-delay:0.05s">
        <div class="profile-form" id="profileForm">

          <div class="profile-form-group">
            <label class="profile-form-label">アバター</label>
            <div class="avatar-picker" id="avatarPicker">
              ${AVATAR_OPTIONS.map(a => `
                <button class="avatar-option ${profile.avatar === a ? 'selected' : ''}" data-avatar="${a}">${a}</button>
              `).join('')}
            </div>
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">ニックネーム <span class="required">*</span></label>
            <input class="profile-form-input" id="profileNickname" type="text" placeholder="例: たろう" value="${profile.nickname}" maxlength="20">
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">大学名 <span class="required">*</span></label>
            <select class="profile-form-select" id="profileUniversity">
              <option value="">選択してください</option>
              ${universities.map(u => `<option value="${u}" ${profile.university === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
            <div class="profile-form-hint">授業のフィルターに連動します</div>
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">学部</label>
            <select class="profile-form-select" id="profileFaculty">
              <option value="">選択してください</option>
              ${faculties.map(f => `<option value="${f}" ${profile.faculty === f ? 'selected' : ''}>${f}</option>`).join('')}
            </select>
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">学年</label>
            <select class="profile-form-select" id="profileYear">
              <option value="">選択してください</option>
              ${[1,2,3,4].map(y => `<option value="${y}" ${profile.year == y ? 'selected' : ''}>${y}年</option>`).join('')}
            </select>
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">目指す将来像</label>
            <select class="profile-form-select" id="profileCareer">
              <option value="">選択してください</option>
              ${careers.map(c => `<option value="${c.id}" ${profile.career === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}
            </select>
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">興味のある分野</label>
            <div class="interest-chips" id="interestChips">
              ${INTEREST_OPTIONS.map(i => `
                <button class="interest-chip ${profile.interests.includes(i) ? 'active' : ''}" data-interest="${i}">${i}</button>
              `).join('')}
            </div>
            <div class="profile-form-hint">複数選択できます</div>
          </div>

          <div class="profile-form-group">
            <label class="profile-form-label">ひとこと</label>
            <textarea class="profile-form-textarea" id="profileBio" placeholder="自己紹介やメモなど自由に書けます" maxlength="200">${profile.bio}</textarea>
          </div>

          <button class="profile-save-btn" id="profileSaveBtn">${isNew ? '設定を完了してはじめる' : '保存する'}</button>
        </div>
      </div>
    </div>
  `;
}

export function initProfileEditPage() {
  // アバター選択
  document.getElementById('avatarPicker')?.querySelectorAll('.avatar-option').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.avatar-option').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  // 興味チップ
  document.getElementById('interestChips')?.querySelectorAll('.interest-chip').forEach(chip => {
    chip.addEventListener('click', () => chip.classList.toggle('active'));
  });

  // 保存
  document.getElementById('profileSaveBtn')?.addEventListener('click', () => {
    const nickname = document.getElementById('profileNickname')?.value.trim();
    const university = document.getElementById('profileUniversity')?.value;

    if (!nickname) { alert('ニックネームを入力してください'); return; }
    if (!university) { alert('大学を選択してください'); return; }

    const avatar = document.querySelector('.avatar-option.selected')?.dataset.avatar || '😊';
    const faculty = document.getElementById('profileFaculty')?.value || '';
    const year = document.getElementById('profileYear')?.value || '';
    const career = document.getElementById('profileCareer')?.value || '';
    const bio = document.getElementById('profileBio')?.value.trim() || '';
    const interests = Array.from(document.querySelectorAll('.interest-chip.active')).map(c => c.dataset.interest);

    saveProfile({ nickname, university, faculty, year: year ? parseInt(year) : '', career, interests, bio, avatar });
    window.appNavigate('/profile');
  });
}
