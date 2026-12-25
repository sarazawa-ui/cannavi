// ===== 所属設定（大学 → 学部 → 学科 → 入学年度 → 学年） =====
//
// ホーム画面に差し込むカード型コンポーネント。
// 既存のプロフィール（cn_profile）とは別のキーに保存するため、
// 既存の保存処理には影響しない。

import {
  universities, getFaculties, getDepartments, getDepartment, getAdmissionYears,
  getUniversity, getAcademicYear, getAdmissionYearOptions, gradeForAdmissionYear,
  getMajors, majorsShareCourses
} from './curriculum/universities.js';
import {
  getAffiliation, saveAffiliation, isAffiliationComplete, describeAffiliation, getAffiliationDataset
} from './curriculum/timetable.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 6年制学科は6年次まで選べるようにする */
function gradesFor(universityId, facultyId, departmentId) {
  const dept = getDepartment(universityId, facultyId, departmentId);
  const max = dept && /6年制/.test(dept.name) ? 6 : 4;
  return Array.from({ length: max }, (_, i) => i + 1);
}

function option(value, label, selected) {
  return `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`;
}

function renderForm(draft) {
  const faculties = draft.universityId ? getFaculties(draft.universityId) : [];
  const departments = draft.universityId && draft.facultyId
    ? getDepartments(draft.universityId, draft.facultyId) : [];
  const yearsWithData = draft.departmentId
    ? getAdmissionYears(draft.universityId, draft.facultyId, draft.departmentId) : [];
  const grades = draft.departmentId
    ? gradesFor(draft.universityId, draft.facultyId, draft.departmentId) : [1, 2, 3, 4];

  // 入学年度の選択肢は、取り込み済みシラバスの開講年度から作る（年度を直書きしない）
  const selectableYears = getAdmissionYearOptions(draft.universityId);
  const academicYear = getAcademicYear(draft.universityId);
  // 入学年度から計算した在籍学年。休学・留年があるとずれるので、あくまで目安。
  // 4年制の学科で計算上5年次以上になる場合など、選択肢に無い値は初期値にしない。
  const maxGrade = grades[grades.length - 1] || 4;
  const autoGrade = gradeForAdmissionYear(draft.universityId, draft.admissionYear);
  const autoGradeInRange = autoGrade && autoGrade <= maxGrade;
  const departmentNote = draft.facultyId ? (getUniversity(draft.universityId)?.departmentNote || '') : '';
  // 専修・専攻・コース（学科の1つ下）。ある学科だけ欄を出す。
  const majors = draft.departmentId ? getMajors(draft.universityId, draft.facultyId, draft.departmentId) : [];
  const majorsSame = majors.length && majorsShareCourses(draft.universityId, draft.facultyId, draft.departmentId);

  return `
    <div class="aff-form">
      <div class="aff-field">
        <label class="aff-label">大学</label>
        ${draft.universityId ? `
          <div class="aff-fixed">
            <span>${esc(universities.find(u => u.id === draft.universityId)?.name || '')}</span>
            <button type="button" class="aff-change-university" onclick="window.appChangeUniversity()">変更</button>
          </div>
        ` : `
          <select class="aff-select" id="affUniversity">
            ${option('', '選択してください', draft.universityId)}
            ${universities.map(u => option(u.id, u.name, draft.universityId)).join('')}
          </select>
        `}
      </div>

      <div class="aff-field">
        <label class="aff-label" for="affFaculty">学部</label>
        <select class="aff-select" id="affFaculty" ${faculties.length ? '' : 'disabled'}>
          ${option('', faculties.length ? '選択してください' : '先に大学を選択', draft.facultyId)}
          ${faculties.map(f => option(f.id, f.name, draft.facultyId)).join('')}
        </select>
      </div>

      <div class="aff-field">
        <label class="aff-label" for="affDepartment">学科</label>
        <select class="aff-select" id="affDepartment" ${departments.length ? '' : 'disabled'}>
          ${option('', departments.length ? '選択してください' : '先に学部を選択', draft.departmentId)}
          ${departments.map(d => option(d.id, d.name, draft.departmentId)).join('')}
        </select>
        ${departmentNote ? `<div class="aff-note">${esc(departmentNote)}</div>` : ''}
      </div>

      ${majors.length ? `
        <div class="aff-field">
          <label class="aff-label" for="affMajor">専修・専攻・コース</label>
          <select class="aff-select" id="affMajor">
            ${option('', '指定しない', draft.majorId)}
            ${majors.map(mj => option(mj.id, mj.name, draft.majorId)).join('')}
          </select>
          <div class="aff-note">
            ${majorsSame
              ? 'この学科は、どれを選んでも同じ授業が表示されます（大学が同じ科目表を公開しているため）。'
              : '選ぶと、その専修の科目表に載っている授業だけに絞り込みます。迷う場合は「指定しない」のままで構いません。'}
          </div>
        </div>
      ` : ''}

      <div class="aff-field-row">
        <div class="aff-field">
          <label class="aff-label" for="affYear">入学年度</label>
          <select class="aff-select" id="affYear" ${draft.departmentId ? '' : 'disabled'}>
            ${option('', '選択', draft.admissionYear)}
            ${selectableYears.map(y =>
              option(y, yearsWithData.includes(y) ? `${y}年度（必修データあり）` : `${y}年度`, draft.admissionYear)
            ).join('')}
          </select>
        </div>
        <div class="aff-field">
          <label class="aff-label" for="affGrade">学年</label>
          <select class="aff-select" id="affGrade" ${draft.departmentId ? '' : 'disabled'}>
            ${option('', '選択', draft.grade)}
            ${grades.map(g => option(g, `${g}年次`, draft.grade)).join('')}
          </select>
        </div>
      </div>

      ${academicYear ? `
        <div class="aff-note">
          表示する授業は${esc(academicYear)}年度のシラバスです。入学年度は必修・卒業要件の判定に使います。
          ${autoGrade
            ? `${esc(draft.admissionYear)}年度入学なら${esc(academicYear)}年度は<strong>${esc(autoGrade)}年次</strong>です。`
            : ''}
          ${autoGrade && !autoGradeInRange
            ? `<br>この学科は${esc(maxGrade)}年次までのため、学年は自動で入れていません。実際の学年を選んでください。`
            : ''}
          ${autoGradeInRange && draft.grade && Number(draft.grade) !== autoGrade
            ? `<br>いま${esc(draft.grade)}年次を選んでいます（計算上は${esc(autoGrade)}年次）。休学・留年・編入がある場合はそのままで構いません。`
            : ''}
        </div>
      ` : ''}

      <button class="aff-submit" id="affSubmit">確定して時間割に反映</button>
      <div class="aff-hint" id="affHint"></div>
    </div>
  `;
}

function renderSummary(affiliation) {
  const info = describeAffiliation(affiliation);
  const dataset = getAffiliationDataset(affiliation);
  return `
    <div class="aff-summary">
      <div class="aff-summary-main">${esc(info.university)}</div>
      <div class="aff-summary-sub">${esc(info.faculty)} ${esc(info.department)}</div>
      <div class="aff-summary-meta">
        ${esc(info.admissionYear)}年度入学 ／ ${esc(info.grade)}年次
        ${info.academicYear ? ` ／ ${esc(info.academicYear)}年度の授業` : ''}
      </div>
      ${dataset
        ? `<div class="aff-badge-ok">必修科目を時間割に反映済み</div>`
        : `<div class="aff-badge-warn">この学科・入学年度の公式な必修データは未登録です</div>`}
      <div class="aff-summary-actions">
        <button class="aff-btn-ghost" id="affEdit">所属を変更</button>
        <button class="aff-btn-primary" id="affGoTimetable">時間割を見る</button>
      </div>
    </div>
  `;
}

/**
 * ホーム画面に置く所属設定カード。
 * @param {boolean} forceOpen 未設定のときはフォームを開いた状態にする
 */
export function renderAffiliationCard(forceOpen = false) {
  const affiliation = getAffiliation();
  const complete = isAffiliationComplete(affiliation);
  const open = forceOpen || !complete;

  return `
    <div class="aff-card" id="affCard">
      <div class="aff-card-head">
        <span class="aff-card-title">所属と学年</span>
        <span class="aff-card-note">必修科目が時間割に自動で入ります</span>
      </div>
      <div id="affBody">
        ${open ? renderForm(affiliation) : renderSummary(affiliation)}
      </div>
    </div>
  `;
}

/**
 * イベントを紐付ける。
 * @param {function} [onSaved] 保存後に呼ばれる（ホーム画面の再描画などに使う）
 */
export function initAffiliationCard(onSaved) {
  const body = document.getElementById('affBody');
  if (!body) return;

  // 編集中の状態。保存済みの値を初期値にする。
  let draft = { ...getAffiliation() };

  const rerenderForm = () => {
    body.innerHTML = renderForm(draft);
    bindForm();
  };

  const showSummary = () => {
    body.innerHTML = renderSummary(getAffiliation());
    bindSummary();
  };

  function bindForm() {
    const uni = document.getElementById('affUniversity');
    const fac = document.getElementById('affFaculty');
    const dep = document.getElementById('affDepartment');
    const year = document.getElementById('affYear');
    const grade = document.getElementById('affGrade');
    const hint = document.getElementById('affHint');

    // 上位を変えたら下位はリセットする（大学ごとに学部構成が違うため）
    uni?.addEventListener('change', () => {
      draft = { ...draft, universityId: uni.value, facultyId: '', departmentId: '', majorId: '', admissionYear: '', grade: '' };
      rerenderForm();
    });
    fac?.addEventListener('change', () => {
      draft = { ...draft, facultyId: fac.value, departmentId: '', majorId: '', admissionYear: '', grade: '' };
      rerenderForm();
    });
    dep?.addEventListener('change', () => {
      draft = { ...draft, departmentId: dep.value, majorId: '', admissionYear: '', grade: '' };
      rerenderForm();
    });
    document.getElementById('affMajor')?.addEventListener('change', e => {
      draft.majorId = e.target.value;
      rerenderForm();
    });
    year?.addEventListener('change', () => {
      draft.admissionYear = year.value;
      // 在籍学年は入学年度から決まる（開講年度 − 入学年度 + 1）ので初期値として入れる。
      // 休学・留年・編入があるときのために、学年の欄は残して選び直せるようにしている。
      const auto = gradeForAdmissionYear(draft.universityId, draft.admissionYear);
      const max = gradesFor(draft.universityId, draft.facultyId, draft.departmentId).length;
      draft.grade = auto && auto <= max ? String(auto) : '';
      rerenderForm();
    });
    grade?.addEventListener('change', () => {
      draft.grade = grade.value;
      rerenderForm();
    });

    document.getElementById('affSubmit')?.addEventListener('click', () => {
      if (!draft.universityId) { hint.textContent = '大学を選択してください'; return; }
      if (!draft.facultyId) { hint.textContent = '学部を選択してください'; return; }
      if (!draft.departmentId) { hint.textContent = '学科を選択してください'; return; }
      if (!draft.admissionYear) { hint.textContent = '入学年度を選択してください'; return; }
      if (!draft.grade) { hint.textContent = '学年を選択してください'; return; }

      saveAffiliation(draft);
      showSummary();
      // 新しい学科の授業データを読み込む
      if (typeof window.appLoadAffiliationCourses === 'function') window.appLoadAffiliationCourses();
      if (typeof onSaved === 'function') onSaved(getAffiliation());
    });
  }

  function bindSummary() {
    document.getElementById('affEdit')?.addEventListener('click', () => {
      draft = { ...getAffiliation() };
      rerenderForm();
    });
    document.getElementById('affGoTimetable')?.addEventListener('click', () => {
      window.appNavigate('/timetable');
    });
  }

  if (document.getElementById('affSubmit')) bindForm();
  else bindSummary();
}
