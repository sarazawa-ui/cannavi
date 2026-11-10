// ===== ログインセッション =====
//
// ログイン状態と「選択した大学」を1か所で管理する。
// 大学の一覧は js/curriculum/universities.js の既存レジストリから取り出すので、
// 対応校を増やすときはそちらに1件足すだけでよい（この画面の変更は不要）。
//
// 保存先は既存のキーをそのまま使う:
//   cn_authenticated … ログイン済みフラグ
//   cn_affiliation   … 所属（universityId / facultyId / departmentId / admissionYear / grade）
// 新しいユーザーテーブルは作らず、universityId は cn_affiliation に持たせる。

import { universities } from './curriculum/universities.js';

const AUTH_KEY = 'cn_authenticated';
const AFFILIATION_KEY = 'cn_affiliation';

/** ログイン画面に出す大学の一覧（レジストリから生成） */
export function getSupportedUniversities() {
  return universities.map(u => ({ id: u.id, name: u.name }));
}

export function isUniversitySupported(universityId) {
  return universities.some(u => u.id === universityId);
}

function readAffiliation() {
  try {
    return JSON.parse(localStorage.getItem(AFFILIATION_KEY) || '{}');
  } catch {
    return {};
  }
}

/** ログイン中ユーザーの大学ID。未ログイン・未選択なら空文字。 */
export function getSessionUniversityId() {
  const id = readAffiliation().universityId || '';
  return isUniversitySupported(id) ? id : '';
}

/**
 * ログイン済みとみなす条件。
 * 大学を選ばずに入る抜け道を塞ぐため、認証フラグだけでなく
 * 有効な universityId が保存されていることも必須にする。
 */
export function isLoggedIn() {
  return localStorage.getItem(AUTH_KEY) === 'true' && Boolean(getSessionUniversityId());
}

/**
 * ログインを確定する。
 * 大学が変わった場合、前の大学の学部・学科・入学年度・学年は不整合になるのでリセットする。
 * @returns {{universityChanged: boolean}}
 */
export function login(universityId) {
  if (!isUniversitySupported(universityId)) {
    throw new Error('対応していない大学です: ' + universityId);
  }

  const current = readAffiliation();
  const universityChanged = current.universityId !== universityId;

  const next = universityChanged
    ? { universityId, facultyId: '', departmentId: '', admissionYear: '', grade: '' }
    : { ...current, universityId };

  localStorage.setItem(AFFILIATION_KEY, JSON.stringify(next));
  localStorage.setItem(AUTH_KEY, 'true');

  return { universityChanged };
}

export function logout() {
  localStorage.removeItem(AUTH_KEY);
}
