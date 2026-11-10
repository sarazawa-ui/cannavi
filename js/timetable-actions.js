// ===== 時間割への追加まわりの共通UI =====
// 重なりが起きたときに勝手に上書きせず、ユーザーに選んでもらうためのダイアログ。

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function host() {
  let el = document.getElementById('appOverlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'appOverlay';
    document.body.appendChild(el);
  }
  return el;
}

export function showToast(message) {
  const el = document.createElement('div');
  el.className = 'app-toast';
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

/**
 * 同じ曜日・時限に別の授業があるときのダイアログ。
 * @param {object} opts
 * @param {object} opts.course     追加しようとしている授業
 * @param {Array}  opts.conflicts  [{ slot: {day, period}, entry }]
 * @param {function} opts.onAdd     そのまま追加する
 * @param {function} opts.onReplace 既存を外して追加する
 * @param {function} opts.onCancel  追加しない
 */
export function showConflictDialog({ course, conflicts, onAdd, onReplace, onCancel }) {
  const el = host();

  // 同じ授業が複数コマでぶつかることがあるのでまとめる
  const grouped = new Map();
  conflicts.forEach(c => {
    if (!grouped.has(c.entry.key)) grouped.set(c.entry.key, { entry: c.entry, slots: [] });
    grouped.get(c.entry.key).slots.push(`${c.slot.day}曜${c.slot.period}限`);
  });
  const list = [...grouped.values()];

  el.innerHTML = `
    <div class="app-dialog-backdrop" id="conflictBackdrop">
      <div class="app-dialog" role="dialog" aria-modal="true">
        <h3 class="app-dialog-title">この時間にはすでに授業があります</h3>

        <div class="app-dialog-body">
          ${list.map(g => `
            <div class="conflict-row">
              <div class="conflict-slot">${esc(g.slots.join('・'))}</div>
              <div class="conflict-name">
                ${g.entry.kind === 'required' ? '<span class="tt-badge-required">必修</span> ' : ''}
                ${esc(g.entry.name)}
              </div>
              ${g.entry.instructors && g.entry.instructors.length
                ? `<div class="conflict-sub">${esc(g.entry.instructors.slice(0, 2).join('・'))}</div>` : ''}
            </div>
          `).join('')}

          <div class="conflict-vs">追加しようとしている授業</div>
          <div class="conflict-row conflict-row-new">
            <div class="conflict-slot">${esc(course.day ? `${course.day}曜${course.period}限` : '曜日・時限 未確定')}</div>
            <div class="conflict-name">${esc(course.title)}</div>
            <div class="conflict-sub">${esc(course.semester)} ／ ${esc(course.credits)}単位</div>
          </div>
        </div>

        <div class="app-dialog-actions">
          <button class="app-dialog-btn primary" data-role="replace">既存の授業を外して追加</button>
          <button class="app-dialog-btn" data-role="add">両方を残して追加</button>
          <button class="app-dialog-btn ghost" data-role="compare">それぞれの詳細を見る</button>
          <button class="app-dialog-btn ghost" data-role="cancel">追加しない</button>
        </div>
      </div>
    </div>
  `;

  const close = () => { el.innerHTML = ''; };

  el.querySelector('#conflictBackdrop').addEventListener('click', ev => {
    if (ev.target.id === 'conflictBackdrop') { close(); onCancel?.(); }
  });
  el.querySelector('[data-role="replace"]').addEventListener('click', () => { close(); onReplace?.(); });
  el.querySelector('[data-role="add"]').addEventListener('click', () => { close(); onAdd?.(); });
  el.querySelector('[data-role="cancel"]').addEventListener('click', () => { close(); onCancel?.(); });
  el.querySelector('[data-role="compare"]').addEventListener('click', () => {
    close();
    onCancel?.();
    // 既存側がアプリ内の授業なら、その詳細ページを開いて見比べられるようにする
    const other = list[0]?.entry;
    if (other && other.courseId != null) window.appNavigate('/course/' + other.courseId);
    else window.appNavigate('/timetable');
  });
}
