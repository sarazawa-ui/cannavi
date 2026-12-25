// ===== ミライ履修 =====
//
// 別ツール「ミライ履修」から取り込んだ機能。画面は2つ。
//   ・学びの診断 … 将来像・関心・学び方・授業形式から、おすすめの授業を出す
//   ・資格       … 資格を学びの目標にするためのガイド
//
// 取り込みにあたって、授業の判定だけキャンナビの方針に合わせている。
//   ・判定はシラバス「到達目標」の原文だけで行う
//   ・科目名・担当教員・単位数では判定しない
//   ・到達目標が公開されていない授業は「判定できない」と出し、推測で埋めない
//   ・使うキーワード表は人が確認・承認したものだけ
//
// 資格の内容と将来像は利用者提供のものをそのまま使う。

import { renderHeader, renderLayout, renderCourseCard, esc } from './components.js';
import { getScopedCourses } from './pages.js';
import { getAffiliation, describeAffiliation } from './curriculum/timetable.js';
import { attachLearningGoals } from './curriculum/learning-goals.js';
import { scoreCourse } from './curriculum/occupation-match.js';
import { AXES_SOURCE, INTEREST_AXES, LEARNING_AXES } from './curriculum/mirai/axes.js';
import { GOALS, getGoal, TEACHING_TYPES, teachingTypeOf } from './curriculum/mirai/goals.js';
import { recommend, WEIGHTS } from './curriculum/mirai/diagnosis.js';
import {
  CERTIFICATES, CERTIFICATE_SOURCE, LEVELS, HOURS, coreLabels
} from './curriculum/mirai/certificates.js';

const STORE_KEY = 'cn_mirai';

const DEFAULTS = {
  goal: null,
  interests: [],
  learnings: [],
  formats: [],
  level: LEVELS[0].value,
  hours: HOURS[0].value
};

function getSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(next) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...getSettings(), ...next }));
  } catch { /* 保存できなくても画面は動かす */ }
}

/** いまの所属を1行で表す。未設定なら null */
function scopeLabel() {
  const info = describeAffiliation();
  if (!info.university) return null;
  const parts = [info.university, info.faculty, info.department].filter(Boolean);
  return parts.join(' ') + (info.grade ? ` ／ ${info.grade}年次` : '');
}

/** 授業形式を出せるのは、大学が講義／演習の区分を公開している場合だけ */
function hasTeachingTypes() {
  return getAffiliation().universityId === 'kansai';
}

function renderTabs(active) {
  return `
    <div class="subtabs">
      <button class="subtab ${active === 'diagnosis' ? 'active' : ''}" onclick="window.appNavigate('/mirai')">学びの診断</button>
      <button class="subtab ${active === 'cert' ? 'active' : ''}" onclick="window.appNavigate('/mirai/cert')">資格</button>
    </div>
  `;
}

// ==========================================================================
// 学びの診断
// ==========================================================================

const STEPS = ['goal', 'interests', 'learnings', 'formats', 'result'];
let step = 0;

function stepsFor() {
  // 授業形式を公開していない大学では、その段を飛ばす
  return hasTeachingTypes() ? STEPS : STEPS.filter(s => s !== 'formats');
}

export function renderMiraiPage() {
  const scope = scopeLabel();
  return `
    ${renderHeader('ミライ履修', true)}
    <div class="page-content">
      ${renderTabs('diagnosis')}
      <div class="mirai-lead">
        <div class="mirai-eyebrow">LEARNING DISCOVERY</div>
        <h2 class="mirai-title">なりたい自分から、今日の学びを見つけよう。</h2>
        <p class="mirai-desc">
          ${scope
            ? `${esc(scope)} で履修できる授業の中から、シラバスの「到達目標」に合う授業を探します。`
            : 'ホーム画面で大学・学部・学科を設定すると、履修できる授業の中から探せます。'}
        </p>
      </div>
      <div id="miraiStep"></div>
    </div>
    ${renderLayout('')}
  `;
}

function renderStep() {
  const host = document.getElementById('miraiStep');
  if (!host) return;
  const s = getSettings();
  const steps = stepsFor();
  const name = steps[Math.min(step, steps.length - 1)];
  const progress = Math.round((Math.min(step, steps.length - 1) + 1) / steps.length * 100);

  const titles = {
    goal: ['どんな未来に、近づきたい？', 'まだ決まっていなくても大丈夫。気になる方向を選んでください。'],
    interests: ['今、学んでみたい分野は？', '複数選べます。選んだ分野の言葉が到達目標にある授業を探します。'],
    learnings: ['どんな学び方が好きですか？', '複数選べます。選ばなくても次に進めます。'],
    formats: ['授業の形式は？', '関西大学が公開している授業方法で絞ります。選ばなければ絞りません。'],
    result: ['', '']
  };

  if (name === 'result') {
    host.innerHTML = `
      <div class="mirai-step-head">
        <span class="mirai-step-count">結果</span>
        <button class="mirai-redo" data-role="redo">回答を変更</button>
      </div>
      ${renderAnswerChips(s)}
      <div id="miraiResult"><div class="mirai-related-loading">授業を読み込んでいます…</div></div>
    `;
    bindStepEvents();
    fillResult();
    return;
  }

  const body =
    name === 'goal' ? renderGoalChoices(s)
    : name === 'interests' ? renderAxisChoices(INTEREST_AXES, s.interests, 'interests')
    : name === 'learnings' ? renderAxisChoices(LEARNING_AXES, s.learnings, 'learnings')
    : renderFormatChoices(s);

  host.innerHTML = `
    <div class="mirai-step-head">
      <span class="mirai-step-count">STEP ${steps.indexOf(name) + 1} / ${steps.length}</span>
    </div>
    <div class="mirai-progress"><div style="width:${progress}%"></div></div>
    <h3 class="mirai-step-title">${esc(titles[name][0])}</h3>
    <p class="mirai-step-desc">${esc(titles[name][1])}</p>
    ${body}
    <div class="mirai-note" id="miraiStepNote" hidden></div>
    <div class="mirai-actions">
      ${step > 0 ? '<button class="mirai-btn-ghost" data-role="back">戻る</button>' : '<span></span>'}
      <button class="mirai-btn" data-role="next">${steps[steps.indexOf(name) + 1] === 'result' ? 'おすすめを見る' : '次へ'} →</button>
    </div>
  `;
  bindStepEvents();
}

function renderGoalChoices(s) {
  return `
    <div class="mirai-choices">
      ${GOALS.map(g => `
        <button class="mirai-choice ${s.goal === g.id ? 'selected' : ''}" data-role="goal" data-id="${esc(g.id)}">
          <span class="mirai-choice-title">${esc(g.title)}</span>
          <span class="mirai-choice-sub">${esc(g.sub)}</span>
        </button>
      `).join('')}
    </div>
  `;
}

function renderAxisChoices(axes, selected, field) {
  return `
    <div class="mirai-axis-grid">
      ${axes.map(a => `
        <button class="mirai-axis ${selected.includes(a.tag) ? 'selected' : ''}"
                data-role="axis" data-field="${esc(field)}" data-tag="${esc(a.tag)}">
          ${esc(a.axis)}<span class="mirai-axis-mark">${selected.includes(a.tag) ? '✓' : '＋'}</span>
        </button>
      `).join('')}
    </div>
  `;
}

function renderFormatChoices(s) {
  return `
    <div class="mirai-axis-grid">
      ${TEACHING_TYPES.map(t => `
        <button class="mirai-axis ${s.formats.includes(t.id) ? 'selected' : ''}"
                data-role="format" data-id="${esc(t.id)}">
          ${esc(t.label)}<span class="mirai-axis-mark">${s.formats.includes(t.id) ? '✓' : '＋'}</span>
        </button>
      `).join('')}
    </div>
    <div class="mirai-note">
      関西大学が科目ごとに公開している「授業方法」をそのまま使っています。
      公開されていない授業（58件）は、形式で絞っても除外しません。
    </div>
  `;
}

function renderAnswerChips(s) {
  const goal = getGoal(s.goal);
  const name = tag => (INTEREST_AXES.concat(LEARNING_AXES).find(a => a.tag === tag) || {}).axis || tag;
  return `
    <div class="mirai-answer-chips">
      ${goal ? `<span class="mirai-chip-goal">${esc(goal.title)}</span>` : ''}
      ${s.interests.map(t => `<span class="mirai-chip-i">${esc(name(t))}</span>`).join('')}
      ${s.learnings.map(t => `<span class="mirai-chip-l">${esc(name(t))}</span>`).join('')}
      ${s.formats.map(id => `<span class="mirai-chip-f">${esc((TEACHING_TYPES.find(t => t.id === id) || {}).label || id)}</span>`).join('')}
    </div>
  `;
}

function showNote(text) {
  const el = document.getElementById('miraiStepNote');
  if (!el) return;
  el.hidden = false;
  el.textContent = text;
}

/** その段を終えてよいか。だめなら理由を返す */
function blockReason(name, s) {
  if (name === 'goal' && !s.goal) return '気になる方向を1つ選んでください。「まだ決まっていない」でも進めます。';
  if (name === 'interests') {
    const goal = getGoal(s.goal);
    if (!s.interests.length && !(goal && goal.tags.length)) {
      return '学んでみたい分野を1つ以上選んでください。';
    }
    // 「歴史・文化」は背景説明として多くの授業の到達目標に出てくるため、
    // これだけで絞ると広くなりすぎる。もう1つ選んでもらう。
    if (s.interests.length === 1 && s.interests[0] === 'I09') {
      return '「歴史・文化」は多くの授業に当てはまります。もう1つ分野を選んでください。';
    }
  }
  return null;
}

function bindStepEvents() {
  const steps = stepsFor();
  const name = steps[Math.min(step, steps.length - 1)];

  document.querySelectorAll('[data-role="goal"]').forEach(b => b.addEventListener('click', () => {
    saveSettings({ goal: b.dataset.id });
    renderStep();
  }));

  document.querySelectorAll('[data-role="axis"]').forEach(b => b.addEventListener('click', () => {
    const field = b.dataset.field;
    const s = getSettings();
    const list = s[field];
    saveSettings({ [field]: list.includes(b.dataset.tag) ? list.filter(x => x !== b.dataset.tag) : [...list, b.dataset.tag] });
    renderStep();
  }));

  document.querySelectorAll('[data-role="format"]').forEach(b => b.addEventListener('click', () => {
    const s = getSettings();
    saveSettings({ formats: s.formats.includes(b.dataset.id) ? s.formats.filter(x => x !== b.dataset.id) : [...s.formats, b.dataset.id] });
    renderStep();
  }));

  document.querySelector('[data-role="back"]')?.addEventListener('click', () => {
    step = Math.max(0, step - 1);
    renderStep();
    window.scrollTo(0, 0);
  });

  document.querySelector('[data-role="next"]')?.addEventListener('click', () => {
    const reason = blockReason(name, getSettings());
    if (reason) { showNote(reason); return; }
    step = Math.min(steps.length - 1, step + 1);
    renderStep();
    window.scrollTo(0, 0);
  });

  document.querySelector('[data-role="redo"]')?.addEventListener('click', () => {
    step = 0;
    renderStep();
    window.scrollTo(0, 0);
  });

  bindCourseLinks();
}

// ----- 結果 -----

async function fillResult() {
  const host = () => document.getElementById('miraiResult');
  if (!host()) return;

  const state = courseState();
  if (state) { host().innerHTML = state; return; }

  let courses;
  try {
    courses = await loadCourses();
  } catch {
    if (host()) host().innerHTML = '<div class="mirai-related-empty">授業情報を読み込めませんでした。再読み込みしてください。</div>';
    return;
  }
  if (!host()) return;   // 画面が切り替わっていたら書き込まない

  const s = getSettings();
  const judged = courses.filter(c => c.learning_goals_raw).length;
  const { shown, uniqueCount } = recommend(courses, s, { limit: 20 });

  if (!shown.length) {
    host().innerHTML = `
      <div class="mirai-related-empty">
        ${judged === 0
          ? 'この学科の授業は、シラバスの「到達目標」を取得できていないため判定できません。'
          : `到達目標を確認できた ${esc(judged)} 件のうち、選んだ条件に当てはまる授業はありませんでした。分野を増やすか、授業形式の絞り込みを外してみてください。`}
      </div>`;
    return;
  }

  host().innerHTML = shown.map((r, i) => `
    <div class="mirai-reason">
      💡 <strong>${esc(r.course.title)}</strong>をおすすめする理由
      <div class="mirai-reason-axes">
        ${r.matched.map(m => `<span class="mirai-axis-tag mirai-axis-${esc(m.kind)}">${esc(m.axis)}</span>`).join('')}
      </div>
      ${r.matched[0] && r.matched[0].snippet
        ? `<div class="mirai-related-quote">「${esc(r.matched[0].snippet)}」<span class="mirai-related-source">― シラバス「到達目標」より</span></div>`
        : ''}
      ${r.course.teaching_type_raw
        ? `<div class="mirai-reason-format">授業方法：${esc(String(r.course.teaching_type_raw).replace(/\s+/g, ' ').trim())}</div>`
        : ''}
    </div>
    ${renderCourseCard(r.course, i)}
  `).join('')
    + `<div class="mirai-related-count">
        到達目標を確認できた ${esc(judged)} 件のうち ${esc(uniqueCount)} 件が該当。
        同じ科目名はまとめて ${esc(shown.length)} 件を表示しています。
        色は<span class="mirai-axis-tag mirai-axis-interest">関心(${WEIGHTS.interest}点)</span>
        <span class="mirai-axis-tag mirai-axis-goal">将来像(${WEIGHTS.goal}点)</span>
        <span class="mirai-axis-tag mirai-axis-learning">学び方(${WEIGHTS.learning}点)</span>の別です。
        適性や就職の可能性を示すものではありません。
      </div>`;

  bindCourseLinks();
}

// ==========================================================================
// 資格
// ==========================================================================

export function renderMiraiCertPage() {
  const settings = getSettings();
  const scope = scopeLabel();

  return `
    ${renderHeader('ミライ履修', true)}
    <div class="page-content">
      ${renderTabs('cert')}
      <div class="mirai-lead">
        <div class="mirai-eyebrow">YOUR NEXT STEP</div>
        <h2 class="mirai-title">資格を、学びの目標にするなら。</h2>
        <p class="mirai-desc">
          資格は任意です。授業・課題・実習を優先し、同時に取り組む資格は1つから。
          ${scope ? `いまの所属（${esc(scope)}）で履修できる授業の中から、関連が考えられるものを探します。` : ''}
        </p>
      </div>

      ${scope ? '' : `
        <div class="mirai-note mirai-note-warn">
          ホーム画面で大学・学部・学科を設定すると、関連する授業もあわせて表示します。
        </div>
      `}

      <div class="mirai-settings">
        <label class="mirai-field">
          <span class="mirai-field-label">今の学習経験</span>
          <select id="miraiLevel">
            ${LEVELS.map(l => `<option value="${esc(l.value)}" ${l.value === settings.level ? 'selected' : ''}>${esc(l.value)}</option>`).join('')}
          </select>
        </label>
        <label class="mirai-field">
          <span class="mirai-field-label">資格学習に使える週の時間</span>
          <select id="miraiHours">
            ${HOURS.map(h => `<option value="${esc(h.value)}" ${h.value === settings.hours ? 'selected' : ''}>${esc(h.value)}</option>`).join('')}
          </select>
        </label>
      </div>

      <div id="miraiCertList">
        ${CERTIFICATES.map(c => renderCertificate(c, settings, null)).join('')}
      </div>

      <div class="mirai-note">
        資格の内容・学習手順は${esc(CERTIFICATE_SOURCE.source)}によるものです。
        公式情報の確認日は${esc(CERTIFICATE_SOURCE.checkedOn)}。
        料金・日程・受験資格は申込時に主催者の公式ページで再確認してください。
        合格までの期間や、授業との対応を主催者が保証するものではありません。
      </div>
    </div>
    ${renderLayout('')}
  `;
}

function renderCertificate(cert, settings, summary) {
  const level = LEVELS.find(l => l.value === settings.level) || LEVELS[0];
  const hours = HOURS.find(h => h.value === settings.hours) || HOURS[0];

  const badge = summary === null
    ? ''
    : summary.count
      ? `<span class="mirai-cert-count">この学科で関連する授業 ${esc(summary.count)}件</span>`
      : '<span class="mirai-cert-count mirai-cert-count-none">この学科で関連する授業は見つかりませんでした</span>';

  return `
    <details class="mirai-cert ${summary && !summary.count ? 'mirai-cert-faded' : ''}" data-cert="${esc(cert.id)}">
      <summary class="mirai-cert-head">
        <span class="mirai-cert-tag">任意の学習目標</span>
        <span class="mirai-cert-name">${esc(cert.name)}</span>
        ${badge}
        <span class="mirai-cert-open">学び方を見る ＋</span>
      </summary>

      <div class="mirai-cert-body">
        <p class="mirai-cert-why">${esc(cert.why)}</p>
        <p class="mirai-cert-topics"><strong>学ぶこと：</strong>${esc(cert.topics)}</p>

        <h3 class="mirai-h3">あなたの始め方</h3>
        <p class="mirai-cert-advice">${esc(level.advice)}</p>
        <ol class="mirai-steps">${cert.path.map(x => `<li>${esc(x)}</li>`).join('')}</ol>

        <div class="mirai-week">
          <strong>今週の小さな一歩</strong>
          <p>${esc(hours.advice)}</p>
          <p>理解できた内容を自分の言葉で説明できたら次へ。学習時間は目安で、合格所要時間ではありません。</p>
        </div>

        <h3 class="mirai-h3">授業で学び、試してみる</h3>
        <p class="mirai-cert-practice">${esc(cert.practice)}</p>

        <div class="mirai-related" data-role="related" data-cert="${esc(cert.id)}">
          <div class="mirai-related-loading">関連する授業を探しています…</div>
        </div>

        <div class="mirai-check">
          <strong>申し込む前の確認</strong>
          <p>${esc(cert.check)}</p>
          <a class="mirai-official" href="${esc(cert.url)}" target="_blank" rel="noopener">主催者の公式情報・申込条件 ↗</a>
        </div>
      </div>
    </details>
  `;
}

/**
 * 1科目が、その資格の候補になるかを判定する。
 * 中核語に1つ以上当たり、かつ合計点が minScore 以上のときだけ候補にする。
 */
function matchCertificate(course, cert, core) {
  const r = scoreCourse(course.learning_goals_raw, cert);
  if (!r || r.score < cert.minScore) return null;
  const coreHits = r.reasons.filter(x => core.has(x.group));
  if (!coreHits.length) return null;
  return { course, ...r, coreHits };
}

function matchesFor(cert, courses) {
  const core = coreLabels(cert);
  const hits = [];
  for (const c of courses) {
    const m = matchCertificate(c, cert, core);
    if (m) hits.push(m);
  }
  hits.sort((a, b) =>
    b.coreHits.length - a.coreHits.length ||
    b.score - a.score ||
    String(a.course.title).localeCompare(String(b.course.title), 'ja'));
  const seen = new Set();
  return hits.filter(h => !seen.has(h.course.title) && seen.add(h.course.title));
}

export function summarizeCertificate(cert, courses) {
  const judged = courses.filter(c => c.learning_goals_raw).length;
  return { judged, matches: matchesFor(cert, courses), count: 0 };
}

function renderRelated(cert, summary) {
  const { judged, matches } = summary;

  if (!judged) {
    return '<div class="mirai-related-empty">この学科の授業は、シラバスの「到達目標」を取得できていないため判定できません。</div>';
  }
  if (!matches.length) {
    return `<div class="mirai-related-empty">
      到達目標を確認できた ${esc(judged)} 件のうち、この資格の中核となる内容を扱う授業は見つかりませんでした。
      資格の学習は、公式教材から独立して始められます。
    </div>`;
  }

  const core = coreLabels(cert);
  return `
    <div class="mirai-related-label">
      この資格の中核となる内容が、到達目標に書かれている授業です。
      資格対策講座ではなく、受験資格を保証するものでもありません。
    </div>
    ${matches.slice(0, 3).map(h => `
      <button class="mirai-related-course" data-role="open-course" data-id="${esc(h.course.id)}">
        <span class="mirai-related-name">${esc(h.course.title)}</span>
        <span class="mirai-related-groups">
          ${h.reasons.map(r => core.has(r.group)
            ? `<span class="mirai-group-core">${esc(r.group)}</span>`
            : `<span class="mirai-group-sub">${esc(r.group)}</span>`).join('')}
        </span>
        ${h.coreHits[0] && h.coreHits[0].snippet
          ? `<span class="mirai-related-quote">「${esc(h.coreHits[0].snippet)}」<span class="mirai-related-source">― シラバス「到達目標」より</span></span>`
          : ''}
      </button>
    `).join('')}
    <div class="mirai-related-count">
      到達目標を確認できた ${esc(judged)} 件のうち ${esc(matches.length)} 件が該当。
      上位3件を表示しています。濃い色が中核、薄い色が補助のキーワードです。
    </div>
  `;
}

let summaries = null;

export function initMiraiCertPage() {
  document.getElementById('miraiLevel')?.addEventListener('change', e => {
    saveSettings({ level: e.target.value });
    renderCertList();
  });
  document.getElementById('miraiHours')?.addEventListener('change', e => {
    saveSettings({ hours: e.target.value });
    renderCertList();
  });
  renderCertList();
  fillRelated();
}

function renderCertList() {
  const host = document.getElementById('miraiCertList');
  if (!host) return;

  const open = new Set(Array.from(host.querySelectorAll('.mirai-cert[open]')).map(el => el.dataset.cert));
  const settings = getSettings();
  const order = summaries
    ? [...CERTIFICATES].sort((a, b) => (summaries[b.id]?.count ?? 0) - (summaries[a.id]?.count ?? 0))
    : CERTIFICATES;

  host.innerHTML = order.map(c => renderCertificate(c, settings, summaries ? summaries[c.id] : null)).join('');
  for (const id of open) {
    const el = host.querySelector(`.mirai-cert[data-cert="${id}"]`);
    if (el) el.open = true;
  }
  if (summaries) {
    for (const el of host.querySelectorAll('[data-role="related"]')) {
      const s = summaries[el.dataset.cert];
      const cert = CERTIFICATES.find(c => c.id === el.dataset.cert);
      if (s && cert) el.innerHTML = renderRelated(cert, s);
    }
  }
  bindCourseLinks();
}

async function fillRelated() {
  const hosts = () => document.querySelectorAll('[data-role="related"]');
  if (!hosts().length) return;

  const state = courseState();
  if (state) { hosts().forEach(h => { h.innerHTML = state; }); return; }

  let courses;
  try {
    courses = await loadCourses();
  } catch {
    hosts().forEach(h => { h.innerHTML = '<div class="mirai-related-empty">授業情報を読み込めませんでした。再読み込みしてください。</div>'; });
    return;
  }
  if (!hosts().length) return;

  summaries = {};
  for (const cert of CERTIFICATES) {
    const s = summarizeCertificate(cert, courses);
    s.count = s.matches.length;
    summaries[cert.id] = s;
  }
  renderCertList();
}

// ==========================================================================
// 共通：授業の読み込み
// ==========================================================================

let cached = null;
let cachedKey = null;

/**
 * 学科の授業は app.js があとから読み込む。件数もキーに含めて、
 * 読み込み中（0件）の結果を使い回さないようにする。
 */
function scopeKey(count) {
  const a = getAffiliation();
  return [a.universityId, a.facultyId, a.departmentId, a.grade, count].join('|');
}

async function loadCourses() {
  const scoped = getScopedCourses();
  const key = scopeKey(scoped.length);
  if (cached && cachedKey === key) return cached;
  const withDetail = await attachLearningGoals(scoped);
  if (scoped.length) { cached = withDetail; cachedKey = key; }
  return withDetail;
}

/** 授業をまだ判定できない状態なら、その説明を返す。判定できるなら null */
function courseState() {
  if (!getAffiliation().universityId) {
    return '<div class="mirai-related-empty">ホーム画面で大学・学部・学科を設定すると、授業を表示します。</div>';
  }
  const s = window.appCourseLoadState || {};
  if (s.status === 'error') return '<div class="mirai-related-empty">授業情報の取得に失敗しました。再読み込みしてください。</div>';
  if (s.status === 'unavailable') return '<div class="mirai-related-empty">この大学の授業データはまだ登録されていません。</div>';
  if (s.status === 'loading' || (s.status !== 'ready' && !getScopedCourses().length)) {
    return '<div class="mirai-related-loading">授業情報を読み込んでいます…</div>';
  }
  return null;
}

function bindCourseLinks() {
  document.querySelectorAll('[data-role="open-course"]').forEach(btn => {
    btn.addEventListener('click', () => window.appNavigate('/course/' + btn.dataset.id));
  });
}

export function initMiraiPage() {
  renderStep();
}

export { AXES_SOURCE, teachingTypeOf };
