// ===== 時間割ページ =====
//
// ・必修科目は公式の履修便覧から自動で取り込む
// ・開講曜日・時限は公式情報から自動取得して自動配置する
// ・公式情報で一意に決まらないものだけ「曜日・時限を確定できません」として残す
// ・1科目が複数時限にまたがる場合は縦に結合した1枚のカードで表示する

import { renderLayout, renderHeader, renderTimetableTabs } from './components.js';
import { formatPeriod } from './curriculum/universities.js';
import {
  buildTimetable, getAffiliation, isAffiliationComplete, describeAffiliation,
  addSlot, removeSlot, clearCoursePlan, selectClass, removeEntry,
  SEMESTER_TABS, SEMESTER_CODES, formatSchedule
} from './curriculum/timetable.js';
import { formatPeriods } from './curriculum/schedule.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escMultiline(str) {
  return esc(str).replace(/\n/g, '<br>');
}

const state = {
  semesterCode: SEMESTER_CODES.FIRST,
  openPicker: null   // 曜日・時限を設定中の科目コード
};

/** その授業が占める時間帯（例: 1・2限なら 09:00〜12:15） */
function blockTimeRange(tt, startPeriod, span) {
  const first = tt.classPeriods.find(p => p.period === startPeriod);
  const last = tt.classPeriods.find(p => p.period === startPeriod + span - 1);
  if (!first || !last) return '';
  return `${first.startTime}〜${last.endTime}`;
}

// ----- グリッド -----

function renderGrid(tt) {
  const cols = `52px repeat(${tt.days.length}, minmax(44px, 1fr))`;

  // 背景の空セル（曜日 × 時限）
  const cells = tt.classPeriods.flatMap(cp =>
    tt.days.map((day, i) =>
      `<div class="tt-cell" style="grid-row:${cp.period + 1};grid-column:${i + 2}"></div>`
    )
  ).join('');

  // 授業カード。連続時限は grid-row の span で1枚の縦長カードにする。
  const items = tt.placedBlocks.map(b => {
    const e = b.entry;
    const n = b.overlapCount || 1;
    const i = b.overlapIndex || 0;
    const overlapStyle = n > 1
      ? `width:calc(100%/${n});transform:translateX(calc(100% * ${i}));`
      : '';
    const spanLabel = b.span > 1 ? `${b.startPeriod}・${b.startPeriod + b.span - 1}限` : '';
    // 重なっているときは幅が狭くなるので、補足情報は省いて科目名を優先する
    const narrow = n > 1;
    return `
      <button class="tt-item ${e.kind === 'required' ? 'tt-item-required' : 'tt-item-user'} ${narrow ? 'tt-item-narrow' : ''}"
              style="grid-row:${b.startPeriod + 1} / span ${b.span};grid-column:${b.dayIndex + 2};${overlapStyle}"
              data-key="${esc(e.key)}"
              title="${esc(e.name)}${spanLabel ? ' (' + spanLabel + ')' : ''}">
        <span class="tt-item-badge ${e.kind === 'required' ? '' : 'tt-item-badge-user'}">${e.kind === 'required' ? '必修' : '選択'}</span>
        <span class="tt-item-name">${esc(e.name)}</span>
        ${narrow ? '' : `
          ${e.instructors.length ? `<span class="tt-item-sub">${esc(e.instructors[0])}</span>` : ''}
          ${e.classroom ? `<span class="tt-item-sub">${esc(e.classroom)}</span>` : ''}
          ${b.span > 1 ? `<span class="tt-item-sub">${esc(blockTimeRange(tt, b.startPeriod, b.span))}</span>` : ''}
        `}
      </button>`;
  }).join('');

  return renderBoard(tt, cols, cells, items);
}

function renderBoard(tt, cols, cells, items) {
  return `
    <div class="timetable tt-board">
      <div class="tt-grid" style="grid-template-columns:${cols}">
        <div class="tt-corner" style="grid-row:1;grid-column:1"></div>
        ${tt.days.map((d, i) => `<div class="tt-day" style="grid-row:1;grid-column:${i + 2}">${esc(d)}</div>`).join('')}
        ${tt.classPeriods.map(cp => `
          <div class="tt-period" style="grid-row:${cp.period + 1};grid-column:1" title="${esc(cp.period)}限 ${esc(formatPeriod(cp))}">
            <span class="tt-period-no">${esc(cp.period)}限</span>
            <span class="tt-period-time">${esc(cp.startTime)}<br>${esc(cp.endTime)}</span>
          </div>
        `).join('')}
        ${cells}
        ${items}
      </div>
    </div>
  `;
}

// ----- 確定できない科目 -----

function renderClassPicker(e) {
  return `
    <div class="tt-classes">
      <div class="tt-classes-head">この科目は複数クラスがあります（${esc(e.classCount)}クラス）</div>
      <div class="tt-classes-note">
        公式情報では所属だけでどのクラスかを一意に決められないため、自動では選びません。
        自分のクラスを選択してください。
      </div>
      ${e.classes.map(c => `
        <label class="tt-class-option">
          <input type="radio" name="cls-${esc(e.courseCode)}" value="${esc(c.id)}"
                 ${c.id === e.selectedClassId ? 'checked' : ''} data-role="class-radio" data-code="${esc(e.courseCode)}">
          <span class="tt-class-body">
            <span class="tt-class-teacher">${esc(c.instructors.join('・'))}</span>
            ${c.schedule.length ? `<span class="tt-class-sched">${esc(formatSchedule(c.schedule))}</span>` : ''}
            <a class="tt-class-link" href="${esc(c.syllabusUrl)}" target="_blank" rel="noopener">シラバス</a>
          </span>
        </label>
      `).join('')}
    </div>
  `;
}

function renderSlotPicker(tt, e) {
  const open = state.openPicker === e.planKey;
  const placed = e.schedule;

  return `
    <div class="tt-slots">
      ${placed.length ? `
        <div class="tt-slot-list">
          ${placed.map(s => `
            <span class="tt-slot-chip">
              ${esc(s.day)}${esc(formatPeriods(s.periods))}
              <button data-role="remove-slot" data-code="${esc(e.planKey)}" data-day="${esc(s.day)}" aria-label="削除">×</button>
            </span>
          `).join('')}
        </div>
      ` : ''}

      ${open ? `
        <div class="tt-picker">
          <div class="tt-picker-row">
            <span class="tt-picker-label">曜日</span>
            <div class="tt-picker-chips" data-role="day-chips">
              ${tt.days.map(d => `<button class="tt-pick" data-day="${esc(d)}">${esc(d)}</button>`).join('')}
            </div>
          </div>
          <div class="tt-picker-row">
            <span class="tt-picker-label">時限</span>
            <div class="tt-picker-chips" data-role="period-chips">
              ${tt.classPeriods.map(cp => `<button class="tt-pick" data-period="${esc(cp.period)}">${esc(cp.period)}</button>`).join('')}
            </div>
          </div>
          <div class="tt-picker-actions">
            <button class="tt-mini-btn" data-role="add-slot" data-code="${esc(e.planKey)}">このコマを追加</button>
            <button class="tt-mini-btn tt-mini-btn-ghost" data-role="close-picker">閉じる</button>
          </div>
          <div class="tt-picker-hint">連続する時限は、時限を複数選んでから追加してください。</div>
        </div>
      ` : `
        <button class="tt-mini-btn tt-mini-btn-ghost" data-role="open-picker" data-code="${esc(e.planKey)}">
          ${placed.length ? 'コマを追加' : '曜日・時限を設定'}
        </button>
      `}
    </div>
  `;
}

function renderUnresolved(tt) {
  if (!tt.unresolved.length) return '';

  const multi = tt.unresolved.filter(e => e.scheduleStatus === 'multiple_classes').length;
  const partial = tt.unresolved.filter(e => e.schedule.length).length;
  const userCount = tt.unresolved.filter(e => e.kind === 'user').length;

  return `
    <div class="section">
      <div class="section-header">
        <h2 class="section-title" style="font-size:18px">曜日・時限を確定できません</h2>
        <span style="font-size:13px;color:var(--text-secondary)">${tt.unresolved.length}件</span>
      </div>

      <div class="tt-notice">
        ${esc(tt.university ? tt.university.name : '大学')}は、これらの科目の開講曜日・時限を一般公開していません
        （大学の案内でも「授業時間割は出願書類に同封」とされています）。
        推測で配置することはしないため、公式の時間割表や MUSES で確認して設定してください。
        ${userCount ? `うち${esc(userCount)}件は自分で追加した授業です。曜日・時限を設定すると升目に入ります。` : ''}
        ${multi ? `うち${esc(multi)}件は複数クラスがあり、所属だけでは一意に決まりません。` : ''}
        ${partial ? `うち${esc(partial)}件は週の一部のコマだけ設定済みです。` : ''}
      </div>

      ${tt.unresolved.map(e => `
        <div class="tt-unplaced-card" data-code="${esc(e.planKey)}">
          <div class="tt-unplaced-top">
            ${e.kind === 'required'
              ? '<span class="tt-badge-required">必修</span>'
              : '<span class="tt-badge-user">選択（自分で追加）</span>'}
            ${e.courseCode ? `<span class="tt-unplaced-code">${esc(e.courseCode)}</span>` : ''}
            ${e.scheduleStatus === 'multiple_classes' ? '<span class="tt-badge-multi">複数クラス</span>' : ''}
          </div>
          <div class="tt-unplaced-name">${esc(e.name)}</div>
          <div class="tt-unplaced-meta">
            ${e.semesterLabel ? `<span>${esc(e.semesterLabel)}</span>` : ''}
            ${e.credits != null ? `<span>${esc(e.credits)}単位</span>` : ''}
            ${e.weeklyPeriods ? `<span>週${esc(e.weeklyPeriods)}コマ</span>` : ''}
            ${e.campus ? `<span>${esc(e.campus)}</span>` : ''}
          </div>
          ${e.periodPatternLabel ? `<div class="tt-unplaced-pattern">履修便覧: ${esc(e.periodPatternLabel)}</div>` : ''}
          ${e.weeklyPeriods ? `
            <div class="tt-progress">配置済み ${esc(e.placedPeriods)} / ${esc(e.weeklyPeriods)} コマ</div>
          ` : ''}

          ${e.classCount > 1 ? renderClassPicker(e) : ''}
          ${renderSlotPicker(tt, e)}

          <div class="tt-unplaced-actions">
            <button class="tt-mini-btn tt-mini-btn-ghost" data-role="detail" data-key="${esc(e.key)}">授業の詳細</button>
            ${e.schedule.length ? `<button class="tt-mini-btn tt-mini-btn-ghost" data-role="clear" data-code="${esc(e.planKey)}">設定をリセット</button>` : ''}
            ${e.kind === 'user' ? `<button class="tt-mini-btn tt-mini-btn-ghost" data-role="drop-course" data-key="${esc(e.key)}">時間割から外す</button>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

// ----- 詳細シート -----

function renderDetailSheet(entry, tt) {
  if (!entry) return '';
  const d = entry.detail || {};
  const timeLines = entry.blocks.map(b =>
    `${b.day}曜 ${formatPeriods(Array.from({ length: b.span }, (_, i) => b.startPeriod + i))}　${blockTimeRange(tt, b.startPeriod, b.span)}`
  );

  return `
    <div class="tt-sheet-backdrop" id="ttSheetBackdrop">
      <div class="tt-sheet" role="dialog" aria-modal="true">
        <div class="tt-sheet-handle"></div>
        <div class="tt-sheet-body">
          <div class="tt-sheet-top">
            ${entry.kind === 'required' ? '<span class="tt-badge-required">必修</span>' : '<span class="tt-badge-user">選択（自分で追加）</span>'}
            ${entry.courseCode ? `<span class="tt-unplaced-code">${esc(entry.courseCode)}</span>` : ''}
          </div>
          <h3 class="tt-sheet-title">${esc(entry.name)}</h3>

          <div class="tt-sheet-meta">
            <span>${esc(entry.semesterLabel)}</span>
            <span>${esc(entry.credits)}単位</span>
            ${entry.grade ? `<span>${esc(entry.grade)}年次</span>` : ''}
            ${entry.weeklyPeriods ? `<span>週${esc(entry.weeklyPeriods)}コマ</span>` : ''}
          </div>

          ${timeLines.length ? `
            <div class="tt-sheet-section">
              <div class="tt-sheet-label">開講日時</div>
              <div class="tt-sheet-text">${timeLines.map(esc).join('<br>')}</div>
              <div class="tt-sheet-note">
                ${entry.scheduleSource === 'official' ? '公式シラバスから自動取得' : ''}
                ${entry.scheduleSource === 'user' ? '公式に公開されていないため、自分で設定した内容です' : ''}
                ${entry.scheduleSource === 'app' ? 'アプリ内の授業データより' : ''}
              </div>
            </div>` : ''}

          ${entry.campus ? `
            <div class="tt-sheet-section">
              <div class="tt-sheet-label">キャンパス</div>
              <div class="tt-sheet-text">${esc(entry.campus)}</div>
            </div>` : ''}

          ${entry.classroom ? `
            <div class="tt-sheet-section">
              <div class="tt-sheet-label">教室</div>
              <div class="tt-sheet-text">${esc(entry.classroom)}</div>
            </div>` : ''}

          ${entry.instructors.length ? `
            <div class="tt-sheet-section">
              <div class="tt-sheet-label">担当教員</div>
              <div class="tt-sheet-text">${esc(entry.instructors.join('・'))}</div>
            </div>` : ''}

          ${d.objective ? `<div class="tt-sheet-section"><div class="tt-sheet-label">科目目的</div><div class="tt-sheet-text">${escMultiline(d.objective)}</div></div>` : ''}
          ${d.overview ? `<div class="tt-sheet-section"><div class="tt-sheet-label">授業概要</div><div class="tt-sheet-text">${escMultiline(d.overview)}</div></div>` : ''}
          ${d.grading ? `<div class="tt-sheet-section"><div class="tt-sheet-label">評価方法</div><div class="tt-sheet-text">${escMultiline(d.grading)}</div></div>` : ''}
          ${d.notes ? `<div class="tt-sheet-section"><div class="tt-sheet-label">注意事項</div><div class="tt-sheet-text">${escMultiline(d.notes)}</div></div>` : ''}

          <div class="tt-sheet-actions">
            ${entry.syllabusUrl ? `<a class="tt-sheet-primary" href="${esc(entry.syllabusUrl)}" target="_blank" rel="noopener">公式シラバスを見る</a>` : ''}
            ${entry.courseId != null ? `<button class="tt-sheet-primary" data-role="open-course" data-id="${esc(entry.courseId)}">アプリ内の授業ページ</button>` : ''}
            ${entry.requirementSourceUrl ? `<a class="tt-sheet-ghost" href="${esc(entry.requirementSourceUrl)}" target="_blank" rel="noopener">必修の根拠（履修便覧）</a>` : ''}
            ${entry.scheduleSource === 'user' ? `<button class="tt-sheet-ghost" data-role="clear-sheet" data-code="${esc(entry.courseCode)}">曜日・時限の設定を解除</button>` : ''}
            <button class="tt-sheet-ghost" data-role="close">閉じる</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ----- ページ本体 -----

export function renderTimetablePage() {
  return `
    ${renderHeader('時間割')}
    <div class="page-content">
      ${renderTimetableTabs('timetable')}
      <div id="ttRoot"></div>
    </div>
    <div id="ttSheet"></div>
    ${renderLayout('timetable')}
  `;
}

function renderBody() {
  const root = document.getElementById('ttRoot');
  if (!root) return;

  const affiliation = getAffiliation();

  if (!isAffiliationComplete(affiliation)) {
    root.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🗓️</div>
        <div class="empty-state-title">所属を設定してください</div>
        <div class="empty-state-text">
          ホーム画面で 大学 → 学部 → 学科 → 入学年度 → 学年 を設定すると、<br>
          必修科目がこの時間割に自動で入ります。
        </div>
        <button class="tt-cta" onclick="window.appNavigate('/')">ホームで設定する</button>
      </div>
    `;
    return;
  }

  const info = describeAffiliation(affiliation);
  const tt = buildTimetable({ semesterCode: state.semesterCode, affiliation });

  root.innerHTML = `
    <div class="tt-head">
      <div class="tt-head-main">${esc(info.university)} ${esc(info.faculty)} ${esc(info.department)}</div>
      <div class="tt-head-sub">
        ${esc(info.admissionYear)}年度入学 ／ ${esc(info.grade)}年次
        ${info.academicYear ? ` ／ ${esc(info.academicYear)}年度の授業` : ''}
      </div>
      <div class="tt-semester" id="ttSemester">
        ${SEMESTER_TABS.map(s => `<button class="tt-semester-btn ${state.semesterCode === s.code ? 'active' : ''}" data-value="${s.code}">${s.label}</button>`).join('')}
      </div>
    </div>

    ${tt.dataset ? '' : `
      <div class="tt-notice tt-notice-warn">
        ${esc(info.department)}（${esc(info.admissionYear)}年度入学）の公式な必修データはまだ登録されていません。
        自分で追加した授業のみ表示しています。
      </div>
    `}

    ${renderGrid(tt)}

    <div class="tt-legend">
      <span><i class="tt-dot tt-dot-required"></i>必修（履修便覧より自動）</span>
      <span><i class="tt-dot tt-dot-user"></i>選択（自分で追加）</span>
    </div>

    ${tt.university ? `
      <div class="tt-timesource">
        授業時間の出典:
        <a href="${esc(tt.university.classPeriodSourceUrl)}" target="_blank" rel="noopener">${esc(tt.university.name)} 教務部「授業について」</a>
      </div>
    ` : ''}

    ${renderUnresolved(tt)}

    <div class="tt-footnote">
      必修 ${esc(tt.requiredCount)}件（うち公式情報から自動配置 ${esc(tt.autoPlacedCount)}件） ／ 自分で追加 ${esc(tt.userCount)}件。
      必修の判定は${esc(info.admissionYear)}年度入学生用の履修便覧、開講期は科目番号の付与ルール、
      週コマ数は履修便覧の開講形態マークを根拠にしています。
      選択科目は「さがす」で授業を開いて「時間割に追加」を押すとここに入ります。
      <button class="tt-linkbtn" onclick="window.appNavigate('/filter')">授業をさがす</button>
    </div>
  `;

  bindBody(tt);
}

function openSheet(entry, tt) {
  const host = document.getElementById('ttSheet');
  if (!host) return;
  host.innerHTML = renderDetailSheet(entry, tt);

  const close = () => { host.innerHTML = ''; };

  host.querySelector('#ttSheetBackdrop')?.addEventListener('click', ev => {
    if (ev.target.id === 'ttSheetBackdrop') close();
  });
  host.querySelector('[data-role="close"]')?.addEventListener('click', close);
  host.querySelector('[data-role="open-course"]')?.addEventListener('click', ev => {
    close();
    window.appNavigate('/course/' + ev.currentTarget.dataset.id);
  });
  host.querySelector('[data-role="clear-sheet"]')?.addEventListener('click', ev => {
    clearCoursePlan(ev.currentTarget.dataset.code);
    close();
    renderBody();
  });
}

function bindBody(tt) {
  document.querySelectorAll('#ttSemester .tt-semester-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.semesterCode = btn.dataset.value;
      state.openPicker = null;
      renderBody();
    });
  });

  document.querySelectorAll('.tt-item').forEach(item => {
    item.addEventListener('click', () => {
      const entry = tt.entries.find(e => e.key === item.dataset.key);
      if (entry) openSheet(entry, tt);
    });
  });

  // クラス選択
  document.querySelectorAll('[data-role="class-radio"]').forEach(radio => {
    radio.addEventListener('change', () => {
      selectClass(radio.dataset.code, radio.value);
      renderBody();
    });
  });

  // 曜日・時限の設定
  document.querySelectorAll('[data-role="open-picker"]').forEach(btn => {
    btn.addEventListener('click', () => { state.openPicker = btn.dataset.code; renderBody(); });
  });
  document.querySelectorAll('[data-role="close-picker"]').forEach(btn => {
    btn.addEventListener('click', () => { state.openPicker = null; renderBody(); });
  });

  document.querySelectorAll('[data-role="day-chips"] .tt-pick').forEach(chip => {
    chip.addEventListener('click', () => {
      chip.parentElement.querySelectorAll('.tt-pick').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
    });
  });
  document.querySelectorAll('[data-role="period-chips"] .tt-pick').forEach(chip => {
    chip.addEventListener('click', () => chip.classList.toggle('active'));
  });

  document.querySelectorAll('[data-role="add-slot"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const card = btn.closest('.tt-unplaced-card');
      const day = card.querySelector('[data-role="day-chips"] .tt-pick.active')?.dataset.day;
      const periods = [...card.querySelectorAll('[data-role="period-chips"] .tt-pick.active')].map(c => Number(c.dataset.period));
      if (!day || !periods.length) { alert('曜日と時限を選択してください'); return; }
      addSlot(btn.dataset.code, day, periods);
      state.openPicker = null;
      renderBody();
    });
  });

  document.querySelectorAll('[data-role="remove-slot"]').forEach(btn => {
    btn.addEventListener('click', () => { removeSlot(btn.dataset.code, btn.dataset.day); renderBody(); });
  });
  document.querySelectorAll('[data-role="clear"]').forEach(btn => {
    btn.addEventListener('click', () => { clearCoursePlan(btn.dataset.code); renderBody(); });
  });
  document.querySelectorAll('.tt-unplaced-card [data-role="detail"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = tt.entries.find(e => e.key === btn.dataset.key);
      if (entry) openSheet(entry, tt);
    });
  });
  // 自分で追加した授業は、升目に置けていなくてもここから外せるようにする
  document.querySelectorAll('[data-role="drop-course"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = tt.entries.find(e => e.key === btn.dataset.key);
      if (entry) { removeEntry(entry); renderBody(); }
    });
  });
}

export function initTimetablePage() {
  renderBody();
}
