// ===== 表示サイズ（パソコン向け） =====
//
// パソコンでは画面が広いぶん、スマホ用の文字と余白が小さく見える。
// そこで画面全体の倍率だけを変えられるようにする。
//
// 画面の作りは一切変えない。body の zoom を上げるだけなので、
// 1行に入る文字数も改行の位置もスマホで見たときと同じまま、
// 文字と余白が同じ割合で大きくなる。
//
// 操作ボタンはアプリの外側（画面の右上）に置くため、
// ホーム・さがす・時間割・将来像・出席のどの画面にも影響しない。

const STORAGE_KEY = 'cn_display_scale';
const STEPS = [1, 1.15, 1.3, 1.5, 1.75, 2];
const DEFAULT_INDEX = 0;

// スマホや細い画面では出さない（拡大すると横にはみ出すため）
const MIN_WIDTH_FOR_CONTROL = 900;

function clampIndex(i) {
  return Math.min(STEPS.length - 1, Math.max(0, i));
}

function readIndex() {
  const raw = Number(localStorage.getItem(STORAGE_KEY));
  return Number.isFinite(raw) ? clampIndex(raw) : DEFAULT_INDEX;
}

/** いまの倍率で、アプリの横幅が画面に収まるか */
function fits(scale) {
  // #app の max-width は 430px。左右に少し余白を見る。
  return 430 * scale <= window.innerWidth - 32;
}

let index = DEFAULT_INDEX;

function apply() {
  // 画面が狭いときは拡大しない（保存した倍率は消さない）
  const scale = window.innerWidth >= MIN_WIDTH_FOR_CONTROL ? STEPS[index] : 1;
  document.documentElement.style.setProperty('--app-scale', String(scale));
  update();
}

function setIndex(next) {
  index = clampIndex(next);
  localStorage.setItem(STORAGE_KEY, String(index));
  apply();
}

let box = null;
let labelEl = null;
let minusBtn = null;
let plusBtn = null;

function build() {
  if (box) return;
  box = document.createElement('div');
  box.className = 'display-scale';
  box.innerHTML = `
    <span class="display-scale-title">表示サイズ</span>
    <button type="button" class="display-scale-btn" data-step="-1" aria-label="表示を小さく">−</button>
    <span class="display-scale-value" aria-live="polite">100%</span>
    <button type="button" class="display-scale-btn" data-step="1" aria-label="表示を大きく">＋</button>
  `;
  minusBtn = box.querySelector('[data-step="-1"]');
  plusBtn = box.querySelector('[data-step="1"]');
  labelEl = box.querySelector('.display-scale-value');
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-step]');
    if (btn) setIndex(index + Number(btn.dataset.step));
  });
  document.body.appendChild(box);
}

function update() {
  const wide = window.innerWidth >= MIN_WIDTH_FOR_CONTROL;
  if (!wide) {
    if (box) box.hidden = true;
    return;
  }
  build();
  box.hidden = false;
  labelEl.textContent = Math.round(STEPS[index] * 100) + '%';
  minusBtn.disabled = index === 0;
  // これ以上大きくすると画面からはみ出すところで止める
  plusBtn.disabled = index === STEPS.length - 1 || !fits(STEPS[index + 1]);
}

export function initDisplayScale() {
  index = readIndex();
  apply();
  window.addEventListener('resize', apply);
}
