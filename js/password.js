// ===== パスワード保護 ＋ 大学選択 =====
// 既存のパスワード認証はそのまま。ログイン時に「どの大学の学生か」を選んでもらい、
// その大学IDをセッション（cn_affiliation）に紐づける。

import {
  getSupportedUniversities, isLoggedIn, getSessionUniversityId, login
} from './auth.js';

const CORRECT_PASSWORD = 'cannavi';

function initPasswordProtection() {
  const passwordModal = document.getElementById('password-modal');
  const appContainer = document.getElementById('app');
  const passwordInput = document.getElementById('password-input');
  const passwordSubmit = document.getElementById('password-submit');
  const passwordError = document.getElementById('password-error');
  const universityList = document.getElementById('login-university-list');

  // 大学を選ばずに入れないよう、認証フラグだけでなく大学の選択も条件にする
  if (isLoggedIn()) {
    passwordModal.style.display = 'none';
    appContainer.style.display = 'block';
    return;
  }

  appContainer.style.display = 'none';
  passwordModal.style.display = 'flex';

  // --- 大学の選択肢を既存のレジストリから生成する ---
  let selectedUniversityId = getSessionUniversityId();

  const renderUniversities = () => {
    universityList.innerHTML = getSupportedUniversities().map(u => `
      <button type="button" class="login-university-btn ${selectedUniversityId === u.id ? 'selected' : ''}"
              data-university-id="${u.id}" aria-pressed="${selectedUniversityId === u.id}">
        ${u.name}
      </button>
    `).join('');

    universityList.querySelectorAll('.login-university-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedUniversityId = btn.dataset.universityId;
        passwordError.textContent = '';
        renderUniversities();
      });
    });
  };

  renderUniversities();

  passwordSubmit.addEventListener('click', verifyLogin);
  passwordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') verifyLogin();
  });

  function verifyLogin() {
    if (!selectedUniversityId) {
      passwordError.textContent = '大学を選択してください';
      return;
    }

    if (passwordInput.value.trim() !== CORRECT_PASSWORD) {
      passwordError.textContent = 'パスワードが間違っています';
      passwordInput.value = '';
      passwordInput.focus();
      return;
    }

    // 大学が変わった場合、学部・学科・入学年度・学年はリセットされる
    login(selectedUniversityId);
    passwordError.textContent = '';

    // 選択した大学の授業データを読み込んだ状態で表示を作り直す
    window.location.reload();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPasswordProtection);
} else {
  initPasswordProtection();
}
