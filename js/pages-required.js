// ===== 必修科目ページ =====
// 入学年度に対応した履修便覧を根拠に「必修科目」だけを表示する。
// required_type === 'required' かつ verified === true の科目のみ一覧に出す。

import { renderLayout, renderHeader } from './components.js';
import {
  getCurriculumOptions,
  curriculumDatasets,
  getRequiredCourses,
  getRequirementBreakdown,
  findDataset,
  REQUIRED_TYPE_LABELS,
  SEMESTERS,
  BINRAN_INDEX_URL,
  REGISTRATION_GUIDE_URL
} from './curriculum/index.js';
import { getAffiliation } from './curriculum/timetable.js';
import { getUniversity } from './curriculum/universities.js';
import { summarizeGrading } from './curriculum/grading-summary.js';

// ----- 表示用ユーティリティ -----

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escMultiline(str) {
  return esc(str).replace(/\n/g, '<br>');
}

// ----- 画面の状態 -----

const allOptions = getCurriculumOptions();

/** ログイン中の大学名。セッションの universityId から引く。 */
function sessionUniversityName() {
  const u = getUniversity(getAffiliation().universityId);
  return u ? u.name : '';
}

/**
 * 選択肢をログイン中の大学に限定する。
 * 他大学の必修データ（学部・学科・入学年度）はこの画面からも選べないようにする。
 */
function scopedOptions() {
  const name = sessionUniversityName();
  if (!name) return allOptions;

  const mine = curriculumDatasets.filter(d => d.university === name);
  return {
    ...allOptions,
    universities: [name],
    faculties: [...new Set(mine.map(d => d.faculty))],
    departments: [...new Set(mine.map(d => d.department))],
    entryYears: [...new Set(mine.map(d => d.curriculum_entry_year))].sort(),
    academicYears: [...new Set(mine.map(d => d.academic_year))].sort()
  };
}

const options = allOptions;

const state = {
  university: sessionUniversityName() || options.universities[0] || '',
  faculty: options.faculties[0] || '',
  department: options.departments[0] || '',
  entryYear: options.entryYears[0] || '',
  academicYear: options.academicYears[0] || '',
  grade: 2,
  semester: ''  // '' = すべて
};

/** 入学年度と対象年度から標準進度の学年を求め、学年セレクトの初期値にする */
function syncGradeWithYears() {
  const g = Number(state.academicYear) - Number(state.entryYear) + 1;
  if (g >= 1 && g <= 4) state.grade = g;
}
syncGradeWithYears();

// ----- レンダリング -----

function renderSelect(id, label, values, current, formatter = v => v) {
  return `
    <div class="req-filter-item">
      <label class="req-filter-label" for="${id}">${esc(label)}</label>
      <select class="req-select" id="${id}">
        ${values.map(v => `<option value="${esc(v)}" ${String(v) === String(current) ? 'selected' : ''}>${esc(formatter(v))}</option>`).join('')}
      </select>
    </div>
  `;
}

export function renderRequiredPage() {
  // 大学はログイン時に選んだものに固定する（他大学は選択肢に出さない）
  const scoped = scopedOptions();
  state.university = sessionUniversityName() || state.university;

  // その大学の必修データが無い場合は、選択肢を持たない状態で描画する
  if (!scoped.faculties.includes(state.faculty)) state.faculty = scoped.faculties[0] || '';
  if (!scoped.departments.includes(state.department)) state.department = scoped.departments[0] || '';
  if (!scoped.entryYears.includes(Number(state.entryYear))) state.entryYear = scoped.entryYears[0] || '';
  if (!scoped.academicYears.includes(Number(state.academicYear))) state.academicYear = scoped.academicYears[0] || '';

  return `
    ${renderHeader('必修科目')}
    <div class="page-content">
      <div class="req-filters">
        ${renderSelect('reqUniversity', '大学', scoped.universities, state.university)}
        ${renderSelect('reqFaculty', '学部', scoped.faculties, state.faculty)}
        ${renderSelect('reqDepartment', '学科', scoped.departments, state.department)}
        ${renderSelect('reqEntryYear', '入学年度', scoped.entryYears, state.entryYear, v => `${v}年度入学`)}
        ${renderSelect('reqAcademicYear', '対象年度', scoped.academicYears, state.academicYear, v => `${v}年度`)}
        ${renderSelect('reqGrade', '学年', options.grades, state.grade, v => `${v}年次`)}
        <div class="req-filter-item req-filter-item-wide">
          <span class="req-filter-label">開講期</span>
          <div class="req-chips" id="reqSemester">
            <button class="req-chip ${state.semester === '' ? 'active' : ''}" data-value="">すべて</button>
            ${SEMESTERS.map(s => `<button class="req-chip ${state.semester === s ? 'active' : ''}" data-value="${s}">${s}</button>`).join('')}
          </div>
        </div>
      </div>

      <div id="reqResults"></div>
    </div>
    ${renderLayout('required')}
  `;
}

function renderSourceBox(dataset) {
  return `
    <div class="req-source-box">
      <div class="req-source-title">必修判定の根拠</div>
      <a class="req-source-link" href="${esc(dataset.sources.A_binran_pdf)}" target="_blank" rel="noopener">
        ${esc(dataset.curriculum_entry_year)}年度入学生用 履修便覧（${esc(dataset.faculty)} ${esc(dataset.department)}）
      </a>
      <p class="req-source-note">
        必修・選択必修の区分は履修便覧の「科目必修欄」のみを根拠にしています。
        カリキュラムマップの ◎ / ○ はディプロマ・ポリシーに対する重要度であり、必修・選択の区分ではないため使用していません。
      </p>
      <div class="req-source-links">
        <a href="${esc(BINRAN_INDEX_URL)}" target="_blank" rel="noopener">履修便覧（入学年度別）</a>
        <a href="${esc(dataset.sources.D_syllabus_index)}" target="_blank" rel="noopener">${esc(dataset.academic_year)}年度シラバス</a>
        <a href="${esc(dataset.sources.B_curriculum_map)}" target="_blank" rel="noopener">カリキュラムマップ</a>
        <a href="${esc(REGISTRATION_GUIDE_URL)}" target="_blank" rel="noopener">履修登録について</a>
      </div>
    </div>
  `;
}

function renderRequiredCard(course, index) {
  const detailId = `reqDetail-${course.course_code}`;
  const extraClasses = (course.syllabus_entries || []).slice(1);

  return `
    <div class="req-card animate-in" style="animation-delay:${index * 0.04}s">
      <div class="req-card-top">
        <span class="req-badge">［${esc(REQUIRED_TYPE_LABELS[course.required_type])}］</span>
        <span class="req-card-code">${esc(course.course_code)}</span>
      </div>

      <h3 class="req-card-title">${esc(course.course_name)}</h3>

      <div class="req-card-meta">
        <span class="req-meta-item">${esc(course.grade)}年次</span>
        <span class="req-meta-item">${esc(course.semester)}</span>
        <span class="req-meta-item">${esc(course.credits)}単位</span>
        ${course.course_form_label ? `<span class="req-meta-item">${esc(course.course_form_label)}</span>` : ''}
      </div>

      <div class="req-card-teachers">
        <span class="req-card-teachers-label">担当教員</span>
        ${course.instructors.length ? esc(course.instructors.join('・')) : '<span class="req-muted">シラバス参照</span>'}
      </div>

      ${course.warnings && course.warnings.length ? `
        <div class="req-warning">${course.warnings.map(w => esc(w)).join('<br>')}</div>
      ` : ''}

      <div class="req-card-actions">
        <a class="req-btn-primary" href="${esc(course.syllabus_url)}" target="_blank" rel="noopener">授業詳細を見る</a>
        <button class="req-btn-ghost" data-toggle="${detailId}" aria-expanded="false">もっと見る</button>
      </div>

      <div class="req-card-detail" id="${detailId}" hidden>
        ${renderDetailSection('科目目的', course.course_objective)}
        ${renderDetailSection('授業概要', course.class_plan_summary)}
        ${renderGradingSection(course)}
        ${renderDetailSection('注意事項', course.notes)}

        ${extraClasses.length ? `
          <div class="req-detail-section">
            <div class="req-detail-label">他のクラス</div>
            <div class="req-detail-body">
              ${extraClasses.map(e => `
                <a href="${esc(e.syllabus_url)}" target="_blank" rel="noopener">
                  ${esc(e.syllabus_course_name)}（${esc(e.instructors.join('・'))}）
                </a>
              `).join('<br>')}
            </div>
          </div>
        ` : ''}

        <div class="req-detail-section">
          <div class="req-detail-label">情報源</div>
          <div class="req-detail-body req-detail-sources">
            <a href="${esc(course.requirement_source_url)}" target="_blank" rel="noopener">必修の根拠（履修便覧 PDF）</a>
            <a href="${esc(course.syllabus_url)}" target="_blank" rel="noopener">授業詳細（${esc(course.academic_year)}年度シラバス）</a>
            <span class="req-muted">
              履修要件 ${esc(course.curriculum_entry_year)}年度入学生 ／ 開講 ${esc(course.academic_year)}年度 ／
              照合方法 ${esc(course.match_method)}
            </span>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * 成績評価。要点（項目と配点）を先に出し、その下に公式シラバスの原文を載せる。
 * 取得できていない科目は空欄にせず、シラバスへの案内を出す。
 */
function renderGradingSection(course) {
  const raw = course.grading_method;
  const { summary } = summarizeGrading(raw);

  if (!summary) {
    return `
      <div class="req-detail-section">
        <div class="req-detail-label">成績評価</div>
        <div class="req-detail-body official-grading-missing">
          評価方法：シラバスでご確認ください
          <a href="${esc(course.syllabus_url)}" target="_blank" rel="noopener">公式シラバスを開く</a>
        </div>
      </div>`;
  }

  const rawId = `reqGradingRaw-${esc(course.course_code)}`;
  return `
    <div class="req-detail-section">
      <div class="req-detail-label">成績評価</div>
      <div class="grading-summary">${esc(summary)}</div>
      <div class="grading-caption">公式シラバスより</div>
      ${raw ? `
        <button type="button" class="grading-raw-toggle" data-toggle="${rawId}">原文を見る</button>
        <div class="req-detail-body" id="${rawId}" hidden>${escMultiline(raw)}</div>
      ` : ''}
    </div>
  `;
}

function renderDetailSection(label, value) {
  if (!value) return '';
  return `
    <div class="req-detail-section">
      <div class="req-detail-label">${esc(label)}</div>
      <div class="req-detail-body">${escMultiline(value)}</div>
    </div>
  `;
}

function renderResults() {
  const container = document.getElementById('reqResults');
  if (!container) return;

  const dataset = findDataset(state);

  if (!dataset) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">📄</div>
        <div class="empty-state-title">履修便覧データがありません</div>
        <div class="empty-state-text">
          この所属・入学年度の履修便覧をまだ取り込んでいないため、<br>必修科目を判定できません。
        </div>
      </div>
    `;
    return;
  }

  const { courses, grade } = getRequiredCourses(state);
  const breakdown = getRequirementBreakdown({ ...state, grade: state.grade });
  const totalCredits = courses.reduce((a, c) => a + (c.credits || 0), 0);
  const applicableYear = dataset.curriculum_entry_year + Number(state.grade) - 1;
  const yearMatches = applicableYear === Number(state.academicYear);

  container.innerHTML = `
    <div class="req-summary">
      <div class="req-summary-head">
        ${esc(dataset.university)} ${esc(dataset.faculty)} ${esc(dataset.department)}
      </div>
      <div class="req-summary-sub">
        ${esc(dataset.curriculum_entry_year)}年度入学 ／ ${esc(state.academicYear)}年度 ／ ${esc(state.grade)}年次
        ${state.semester ? ` ／ ${esc(state.semester)}` : ''}
      </div>
      <div class="req-summary-stats">
        <span><strong>${courses.length}</strong> 科目</span>
        <span><strong>${totalCredits}</strong> 単位</span>
      </div>
      ${!yearMatches ? `
        <div class="req-warning">
          ${esc(dataset.curriculum_entry_year)}年度入学生が${esc(state.grade)}年次になるのは${esc(applicableYear)}年度です。
          表示中の授業詳細は${esc(dataset.academic_year)}年度シラバスの内容です。
        </div>
      ` : ''}
    </div>

    ${renderSourceBox(dataset)}

    ${courses.length
      ? courses.map((c, i) => renderRequiredCard(c, i)).join('')
      : `
        <div class="empty-state">
          <div class="empty-state-icon">🗂️</div>
          <div class="empty-state-title">該当する必修科目がありません</div>
          <div class="empty-state-text">学年や開講期の条件を変えてお試しください</div>
        </div>
      `}

    ${breakdown ? `
      <div class="req-footnote">
        ${esc(state.grade)}年次の掲載科目 ${esc(breakdown.total)} 件のうち、履修便覧で
        必修 ${esc(breakdown.counts.required)} 件 ／
        選択必修 ${esc(breakdown.counts.required_elective)} 件 ／
        選択 ${esc(breakdown.counts.elective)} 件 ／
        不明 ${esc(breakdown.counts.unknown)} 件。
        必修と確認できた科目のみを表示しています。
        ${breakdown.unverifiedRequired > 0
          ? `シラバスと照合できなかった必修科目が ${esc(breakdown.unverifiedRequired)} 件あり、一覧には表示していません。`
          : ''}
      </div>
    ` : ''}
  `;

  bindDetailToggles(container);
}

function bindDetailToggles(container) {
  container.querySelectorAll('[data-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.toggle);
      if (!target) return;
      const open = target.hasAttribute('hidden');
      if (open) target.removeAttribute('hidden');
      else target.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', String(open));
      // 成績評価の原文トグルと、カード全体のトグルでラベルを分ける
      const isGrading = btn.classList.contains('grading-raw-toggle');
      btn.textContent = isGrading
        ? (open ? '原文を閉じる' : '原文を見る')
        : (open ? '閉じる' : 'もっと見る');
    });
  });
}

export function initRequiredPage() {
  const bind = (id, key, transform = v => v) => {
    const el = document.getElementById(id);
    el?.addEventListener('change', () => {
      state[key] = transform(el.value);
      if (id === 'reqEntryYear' || id === 'reqAcademicYear') {
        syncGradeWithYears();
        const gradeEl = document.getElementById('reqGrade');
        if (gradeEl) gradeEl.value = String(state.grade);
      }
      renderResults();
    });
  };

  bind('reqUniversity', 'university');
  bind('reqFaculty', 'faculty');
  bind('reqDepartment', 'department');
  bind('reqEntryYear', 'entryYear', Number);
  bind('reqAcademicYear', 'academicYear', Number);
  bind('reqGrade', 'grade', Number);

  document.querySelectorAll('#reqSemester .req-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#reqSemester .req-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.semester = chip.dataset.value;
      renderResults();
    });
  });

  renderResults();
}
