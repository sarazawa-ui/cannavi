#!/usr/bin/env node
/**
 * 武庫川女子大学 全学部・全学科 授業データ ハーベスタ
 *
 * 公式公開情報のみを使用する:
 *   ・2026年度シラバス   .../syllabus/2026/dai/<学科>.js  → .../syllabus/2026/html/<ID>.html
 *   ・履修便覧（入学年度別） .../binran/pdf/d_<年度>/d-<年度>_rXX_YY.pdf  → 必修区分
 *   ・授業時間           .../kyoumuka/class/index.html
 *   ・キャンパス          .../kyoumuka/map/index.html
 *
 * MUSES等のログインが必要なページは参照しない。
 * 取得できなかった項目は null / 'private_or_unavailable' として残し、推測で埋めない。
 *
 * 実行:
 *   node tools/harvest-mukogawa.mjs            # 全部（シラバス取得 → 便覧 → 出力）
 *   node tools/harvest-mukogawa.mjs --cache    # 取得済みキャッシュを使う
 *
 * detail ファイルを作り直すため、実行後は必ず次の2つも続けて走らせること。
 * （どちらも detail に後から項目を足す形なので、先に消えてしまう）
 *   node tools/add-learning-goals.mjs      … 到達目標 learning_goals_raw
 *   node tools/apply-grading-summary.mjs   … 成績評価の要約 grading_method_summary
 */

import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strictKey, looseKey } from '../js/curriculum/normalize.js';
import { toSemesterCode, parseScheduleText, parseTermMark } from '../js/curriculum/schedule.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(ROOT, '.harvest-cache');
const USE_CACHE = process.argv.includes('--cache');

const ACADEMIC_YEAR = 2026;
// 2026年度に開講される授業は複数の入学年度の学生が履修する。
// 必修区分はそれぞれの入学年度の履修便覧が根拠になるため、複数年度を参照する。
const ADMISSION_YEARS = [2026, 2025, 2024, 2023];

const SYLLABUS_BASE = 'https://www.mukogawa-u.ac.jp/~kyoumuka/syllabus/2026/';
const BINRAN_BASE = 'https://www.mukogawa-u.ac.jp/gakuin/syllabus/binran/';

const SOURCES = {
  syllabusIndex: SYLLABUS_BASE + 'syl_2026.htm',
  binranIndex: BINRAN_BASE + 'binran-frame.htm',
  classPeriods: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html',
  campusMap: 'https://www.mukogawa-u.ac.jp/~kyoumuka/map/index.html',
  registration: 'https://www.mukogawa-u.ac.jp/~kyoumuka/course/index.html'
};

/**
 * 学科マスター。
 *   slug      … シラバスの学科別JSファイル名
 *   binran    … 履修便覧PDFの番号（2026年度入学生用）
 *   facultyId / departmentId … universities.js と対応
 */
const DEPARTMENTS = [
  { slug: 'nichi',    facultyId: 'bungaku',        departmentId: 'nichibun',      faculty: '文学部',           department: '日本語日本文学科',      binran: 'r01_01', campus: '中央キャンパス' },
  { slug: 'rekibun',  facultyId: 'bungaku',        departmentId: 'rekibun',       faculty: '文学部',           department: '歴史文化学科',          binran: 'r01_02', campus: '中央キャンパス' },
  { slug: 'eig',      facultyId: 'bungaku',        departmentId: 'eigo-global',   faculty: '文学部',           department: '英語グローバル学科',    binran: 'r01_03', campus: '中央キャンパス' },
  { slug: 'kyou',     facultyId: 'kyoiku',         departmentId: 'kyoiku',        faculty: '教育学部',         department: '教育学科',              binran: 'r02_01', campus: '中央キャンパス' },
  { slug: 'shinri',   facultyId: 'shinri-fukushi', departmentId: 'shinri',        faculty: '心理・社会福祉学部', department: '心理学科',              binran: 'r03_01', campus: '中央キャンパス' },
  { slug: 'fukushi',  facultyId: 'shinri-fukushi', departmentId: 'fukushi',       faculty: '心理・社会福祉学部', department: '社会福祉学科',          binran: 'r03_02', campus: '中央キャンパス' },
  { slug: 'ken',      facultyId: 'kenko-sports',   departmentId: 'kenko-sports',  faculty: '健康・スポーツ科学部', department: '健康・スポーツ科学科', binran: 'r04_01', campus: '中央キャンパス' },
  { slug: 'kenman',   facultyId: 'kenko-sports',   departmentId: 'sports-man',    faculty: '健康・スポーツ科学部', department: 'スポーツマネジメント学科', binran: 'r04_02', campus: '中央キャンパス' },
  { slug: 'kan',      facultyId: 'seikatsu',       departmentId: 'seikatsu',      faculty: '生活環境学部',     department: '生活環境学科',          binran: 'r05_01', campus: '中央キャンパス' },
  { slug: 'joho',     facultyId: 'shakai-joho',    departmentId: 'shakai-joho',   faculty: '社会情報学部',     department: '社会情報学科',          binran: 'r06_01', campus: '中央キャンパス' },
  { slug: 'shokuei',  facultyId: 'shokumotsu',     departmentId: 'shokuei',       faculty: '食物栄養科学部',   department: '食物栄養学科',          binran: 'r07_01', campus: '中央キャンパス' },
  { slug: 'shokuso',  facultyId: 'shokumotsu',     departmentId: 'shokuso',       faculty: '食物栄養科学部',   department: '食創造科学科',          binran: 'r07_02', campus: '中央キャンパス' },
  { slug: 'kenchiku', facultyId: 'kenchiku',       departmentId: 'kenchiku',      faculty: '建築学部',         department: '建築学科',              binran: 'r08_01', campus: '上甲子園キャンパス' },
  { slug: 'keikan',   facultyId: 'kenchiku',       departmentId: 'keikan',        faculty: '建築学部',         department: '景観建築学科',          binran: 'r08_02', campus: '上甲子園キャンパス' },
  { slug: 'en',       facultyId: 'ongaku',         departmentId: 'ensou',         faculty: '音楽学部',         department: '演奏学科',              binran: 'r09_01', campus: '中央キャンパス' },
  { slug: 'ou',       facultyId: 'ongaku',         departmentId: 'ouyou',         faculty: '音楽学部',         department: '応用音楽学科',          binran: 'r09_02', campus: '中央キャンパス' },
  { slug: 'yaku',     facultyId: 'yakugaku',       departmentId: 'yaku',          faculty: '薬学部',           department: '薬学科（6年制）',        binran: 'r10_01', campus: '浜甲子園キャンパス', years: 6 },
  { slug: 'kou',      facultyId: 'yakugaku',       departmentId: 'kenko-seimei',  faculty: '薬学部',           department: '健康生命薬科学科（4年制）', binran: 'r10_02', campus: '浜甲子園キャンパス' },
  { slug: 'kyosei',   facultyId: 'kyosei',         departmentId: 'kyosei',        faculty: '環境共生学部',     department: '環境共生学科',          binran: 'r11',    campus: '中央キャンパス' },
  { slug: 'go',       facultyId: 'kango',          departmentId: 'kango',         faculty: '看護学部',         department: '看護学科',              binran: 'r12',    campus: '中央キャンパス' },
  { slug: 'keiei',    facultyId: 'keiei',          departmentId: 'keiei',         faculty: '経営学部',         department: '経営学科',              binran: 'r13',    campus: '中央キャンパス' },

  // 全学部・全学科が履修対象になり得る区分
  { slug: 'kyoutsuu', facultyId: 'kyotsu',  departmentId: 'kyotsu',  faculty: '共通教育科目', department: '共通教育科目', binran: null,  campus: null, scope: 'university_wide', defaultRequiredType: 'common' },
  { slug: 'shikaku',  facultyId: 'shikaku', departmentId: 'shikaku', faculty: '資格課程科目', department: '資格課程科目', binran: 'r14', campus: null, scope: 'university_wide', defaultRequiredType: 'qualification' }
];

// ---------- 取得 ----------

async function ensureDir(p) { await fs.mkdir(p, { recursive: true }); }

async function getText(url, cacheName) {
  const cachePath = path.join(CACHE, cacheName);
  if (USE_CACHE && fss.existsSync(cachePath)) return fs.readFile(cachePath, 'utf8');
  const res = await fetch(url, { headers: { 'User-Agent': 'cannavi-harvester/1.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  const text = await res.text();
  await ensureDir(path.dirname(cachePath));
  await fs.writeFile(cachePath, text, 'utf8');
  return text;
}

async function getBinary(url, cachePath) {
  if (fss.existsSync(cachePath)) return cachePath;
  const res = await fetch(url, { headers: { 'User-Agent': 'cannavi-harvester/1.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  await ensureDir(path.dirname(cachePath));
  await fs.writeFile(cachePath, Buffer.from(await res.arrayBuffer()));
  return cachePath;
}

// ---------- HTML ----------

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

function htmlToText(html) {
  return String(html)
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, m => ENTITIES[m.toLowerCase()] ?? m)
    .split('\n').map(l => l.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseSyllabusDetail(html) {
  const out = {};
  const re = /<th[^>]*class="syllabus-prin"[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*class="syllabus-break-word"[^>]*>([\s\S]*?)<\/td>/gi;
  let m;
  while ((m = re.exec(html))) {
    const label = htmlToText(m[1]).split('\n')[0].trim();
    if (label) out[label] = htmlToText(m[2]);
  }
  return out;
}

/** kamoku_db[i]=",科目名,担当者,ID" / 共通教育は "区分,科目名,担当者,ID,科目群" */
/**
 * 一覧ファイルの中では「&」が &amp; と書かれている
 * （例: Academic Reading &amp; Writing Ⅰ）。
 * そのまま持つと画面に &amp; と出てしまうので、ここで元の文字に戻す。
 */
const NAME_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
function decodeEntities(text) {
  return String(text).replace(/&(?:amp|lt|gt|quot|nbsp|#39);/gi, m => NAME_ENTITIES[m.toLowerCase()] ?? m);
}

function parseIndexJs(js) {
  const rows = [];
  const re = /kamoku_db\[\d+\]\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(js))) {
    const p = m[1].split(',');
    if (p.length < 4) continue;
    const id = (p[3] || '').trim();
    if (!/^\d+$/.test(id)) continue;
    rows.push({
      id,
      division: decodeEntities((p[0] || '').trim()),   // 共通教育の「第１類 人間と文化」など
      name: decodeEntities((p[1] || '').trim()),
      teacherText: decodeEntities((p[2] || '').trim()),
      group: decodeEntities((p[4] || '').trim())       // 共通教育の科目群
    });
  }
  return rows;
}

function splitInstructors(text) {
  if (!text) return [];
  return text.replace(/　/g, ' ').split(/[・,]/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// ---------- 履修便覧 PDF ----------

function pdfToTable(pdfPath) {
  const txtPath = pdfPath.replace(/\.pdf$/, '.txt');
  // プロジェクトのパスに非ASCII文字が含まれると、コマンドライン引数として渡したときに
  // 壊れて設定ファイルを読めずCMapが効かなくなる。cwd を基準にした相対パスで渡す。
  const rel = p => path.relative(ROOT, p).split(path.sep).join('/');
  execFileSync(
    'pdftotext',
    ['-cfg', rel(path.join(CACHE, 'xpdfrc')), '-table', '-enc', 'UTF-8', rel(pdfPath), rel(txtPath)],
    { cwd: ROOT, stdio: 'ignore' }
  );
  const text = fss.readFileSync(txtPath, 'utf8');
  // CMap が効いていないと日本語が化けるので、そのまま進めずに止める
  if (!/[ぁ-んァ-ヶ一-龠]/.test(text)) {
    throw new Error('PDFの日本語を復号できませんでした（xpdf-japanese の CMap を確認してください）');
  }
  return text;
}

const FULLWIDTH_DIGITS = { '０': 0, '１': 1, '２': 2, '３': 3, '４': 4, '５': 5, '６': 6, '７': 7, '８': 8, '９': 9 };

function toNumber(token) {
  if (token == null) return null;
  const t = String(token).trim();
  if (/^\d+$/.test(t)) return Number(t);
  if (t.length === 1 && FULLWIDTH_DIGITS[t] != null) return FULLWIDTH_DIGITS[t];
  return null;
}

/**
 * 履修便覧の科目一覧表から 科目番号・科目名・単位・必修区分・開講形態マーク を取り出す。
 * 行の形: [接頭辞] 4桁番号  科目名  単位  [形態] [必/選必] [(資格)] [○◎⑤⑥]
 */
function parseBinranTable(text) {
  const rows = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    // 科目番号は行頭や空白のあとに来るが、学科の科目コード接頭辞と空白なしで
    // 続くこともある（例: 25ULAR2001 景観建築英語Ⅲ）。その形も科目番号として読む。
    const m = /(?:^|\s|\d{2}U[A-Z]{2,4})(\d{4})\s+(.+)$/.exec(line);
    if (!m) continue;

    const code4 = m[1];
    const rest = m[2];

    // 列の並びは 科目名 | 単位数 | 形態 | 必修 | 資格 | 年次×開講期。
    // 「必 / 選必」「実・外・論」「○◎⑤⑥」のうち最初に現れた位置より前が 科目名＋単位。
    //
    // 学科によっては列が詰まって印字され、単位数のうしろに区分記号が空白なしで続く。
    //   例: 「公衆衛生学実習 １実」「教職入門 ２ 選必２」「日本中世史史料を読むⅠ ２ 選」
    // この形を区切れないと、科目名が「教職入門 ２ 選必２ 小」のようになって
    // シラバスと照合できなくなるため、単位数の直後に来る区分記号も区切りとして扱う。
    // 形態欄（実・外・論）は必ず単位数のうしろに来る。
    // 単に「空白＋実／外／論」を区切りにすると、PDFで字間が空いた科目名の
    // 末尾（現 代 建 築 論／測 量 実 習／海 外 研 修）を食べてしまうため、
    // 直前に単位数があるものだけを形態欄とみなす。
    // 単位数は科目名側に残したいので、区切り位置は数字のうしろにする。
    const glued = /([0-9０-９])\s*(?:実|外|論|選|単|上)(?=\s|$)/.exec(rest);
    const marks = [
      /(?:選\s*必|必)(?=[\s（(０-９0-9†]|$)/.exec(rest)?.index,
      /[○◎〇⑤⑥＊*]/.exec(rest)?.index,
      glued ? glued.index + glued[1].length : undefined
    ].filter(x => x !== undefined);
    const splitAt = marks.length ? Math.min(...marks) : rest.length;

    const head = rest.slice(0, splitAt);
    const tail = rest.slice(splitAt);

    // 必修欄が空の行では、資格欄（（中高国）など）や形態欄が head に残る。
    // 括弧の中身と単独の形態記号を取り除いてから単位数を読む。
    // 形態欄は上の区切りで head から外れているので、ここでは括弧だけ落とす。
    // （「論」「実」「外」を落とすと「現代建築論」「測量実習」などが削れてしまう）
    const headClean = head.replace(/[（(][^）)]*[）)]/g, ' ');

    // 単位数は科目名の直後（科目名と密着していることがある）。末尾の数字を取る。
    const creditMatch = /([0-9０-９])\s*$/.exec(headClean.replace(/\s+$/, ''));
    const credits = creditMatch ? toNumber(creditMatch[1]) : null;
    const name = (creditMatch ? headClean.slice(0, creditMatch.index) : headClean).replace(/\s+/g, ' ').trim();

    // 科目名らしくないもの（表のヘッダ等）を弾く
    if (!name || name.length > 40) continue;
    if (/単位|科目名|科目番号|年次|前期|後期|卒業/.test(name)) continue;

    let requiredType = 'elective';
    if (/選\s*必/.test(tail)) requiredType = 'required_elective';
    else if (/(^|\s)必(\s|$|（|\()/.test(tail)) requiredType = 'required';

    const termMarkMatch = /[○〇◎⑤⑥]/.exec(tail);
    const formMatch = /(実|外|論)(?=\s)/.exec(tail);
    const qualMatch = /[（(]([^）)]*)[）)]/.exec(tail);

    rows.push({
      code4,
      name,
      nameKey: strictKey(name),
      looseNameKey: looseKey(name),
      credits,
      requiredType,
      termMark: termMarkMatch ? termMarkMatch[0] : '',
      courseForm: formMatch ? formMatch[1] : '',
      qualification: qualMatch ? qualMatch[1] : ''
    });
  }

  // 同じ科目が複数行に現れることがあるので、科目番号で一意化する
  const byCode = new Map();
  rows.forEach(r => {
    const prev = byCode.get(r.code4);
    // 必修区分やマークが取れている行を優先する
    if (!prev || (!prev.termMark && r.termMark) || (prev.requiredType === 'elective' && r.requiredType !== 'elective')) {
      byCode.set(r.code4, r);
    }
  });
  return [...byCode.values()];
}

/** 便覧内の科目番号の接頭辞（26UARC など）を拾う */
function findCodePrefix(text) {
  const m = /(\d{2}U[A-Z]{2,4})/.exec(text);
  return m ? m[1] : null;
}

/** 科目番号から 学年 と 開講期 を導く（便覧の付与ルール） */
function parseCode4(code4) {
  const grade = Number(code4[0]);
  const termDigit = Number(code4[3]);
  let semester = 'その他';
  if ([1, 3, 5].includes(termDigit)) semester = '前期';
  else if ([2, 4, 6].includes(termDigit)) semester = '後期';
  else if (termDigit === 0) semester = '通年・その他';
  return { grade, termDigit, semester };
}

// ---------- メイン ----------

async function main() {
  await ensureDir(CACHE);

  // xpdfrc（日本語CMap）の用意
  const cfgPath = path.join(CACHE, 'xpdfrc');
  if (!fss.existsSync(cfgPath)) {
    console.error('xpdfrc がありません: ' + cfgPath);
    console.error('xpdf-japanese の CMap を用意して xpdfrc を置いてください。');
    process.exit(1);
  }

  console.log('[1/5] シラバス科目インデックスを取得');
  const indexByDept = new Map();
  let totalIndexed = 0;
  for (const dept of DEPARTMENTS) {
    const js = await getText(SYLLABUS_BASE + 'dai/' + dept.slug + '.js', `syllabus/${dept.slug}.js`);
    const rows = parseIndexJs(js);
    indexByDept.set(dept.slug, rows);
    totalIndexed += rows.length;
    console.log(`  ${dept.department.padEnd(22)} ${String(rows.length).padStart(4)} 件`);
  }
  console.log(`  合計 ${totalIndexed} 件`);

  console.log('[2/5] 履修便覧（入学年度 ' + ADMISSION_YEARS.join('/') + '）から必修区分を取得');
  const binranByDept = new Map();
  for (const dept of DEPARTMENTS) {
    if (!dept.binran) { binranByDept.set(dept.slug, []); continue; }
    const editions = [];
    for (const year of ADMISSION_YEARS) {
      const url = `${BINRAN_BASE}pdf/d_${year}/d-${year}_${dept.binran}.pdf`;
      const pdfPath = path.join(CACHE, 'binran', `${year}_${dept.binran}.pdf`);
      try {
        await getBinary(url, pdfPath);
        const text = pdfToTable(pdfPath);
        editions.push({ year, rows: parseBinranTable(text), url, codePrefix: findCodePrefix(text) });
      } catch {
        // その年度の便覧が存在しない学科もある（学科の新設・改組など）
      }
    }
    binranByDept.set(dept.slug, editions);
    const latest = editions[0];
    console.log(`  ${dept.department.padEnd(22)} ${editions.length}年度分 / 最新 ${latest ? String(latest.rows.length).padStart(4) : '   0'} 行 (必修 ${latest ? latest.rows.filter(r => r.requiredType === 'required').length : 0})`);
  }

  console.log('[3/5] シラバス詳細を取得');
  const detailCache = new Map();
  const queue = [];
  indexByDept.forEach(rows => rows.forEach(r => { if (!queue.includes(r.id)) queue.push(r.id); }));
  console.log(`  ユニークなシラバスID: ${queue.length} 件`);

  const CONCURRENCY = 6;
  let done = 0;
  async function worker() {
    while (queue.length) {
      const id = queue.shift();
      if (id == null) break;
      try {
        const html = await getText(SYLLABUS_BASE + 'html/' + id + '.html', `detail/${id}.html`);
        detailCache.set(id, parseSyllabusDetail(html));
      } catch {
        detailCache.set(id, null);
      }
      done += 1;
      if (done % 200 === 0) console.log(`  ${done} 件取得`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`  完了 ${done} 件`);

  console.log('[4/5] 突合してデータを組み立て');
  const allCourses = [];
  const report = [];
  const gaps = [];

  /** 便覧1年度分を、科目名キーで引ける索引にする */
  const buildLookup = edition => {
    const byName = new Map();
    const byLoose = new Map();
    edition.rows.forEach(r => {
      if (!byName.has(r.nameKey)) byName.set(r.nameKey, []);
      byName.get(r.nameKey).push(r);
      if (!byLoose.has(r.looseNameKey)) byLoose.set(r.looseNameKey, []);
      byLoose.get(r.looseNameKey).push(r);
    });
    return { edition, byName, byLoose };
  };

  // 免許・資格（全学部・全学科対象）の便覧。教職科目などはここにしか載っていない。
  const qualLookups = (binranByDept.get('shikaku') || []).map(buildLookup);

  for (const dept of DEPARTMENTS) {
    const rows = indexByDept.get(dept.slug);
    const editions = binranByDept.get(dept.slug) || [];
    const deptLookups = editions.map(buildLookup);

    // 同じ科目名で複数クラスがあるものを把握する
    const offeringsByName = new Map();
    rows.forEach(r => {
      const k = strictKey(r.name);
      if (!offeringsByName.has(k)) offeringsByName.set(k, []);
      offeringsByName.get(k).push(r);
    });

    const deptCourses = [];
    const usedBinranCodes = new Set();

    rows.forEach(r => {
      const detail = detailCache.get(r.id) || {};
      const nameKey = strictKey(r.name);
      const siblings = offeringsByName.get(nameKey) || [];

      // 便覧との突合（正規化した科目名。曖昧一致では確定しない）
      //
      // 同じ科目名が別の科目番号で複数行あることがある（コース・免許課程による枝分かれ）。
      // その場合でも必修区分がすべて一致していれば区分は確定できるので採用し、
      // 食い違うときだけ unknown にする。配当年次は候補の和集合を持つ。
      let candidates = [];
      let matchMethod = deptLookups.length ? 'unmatched' : 'no_binran';
      let matchedSource = null;
      const matchedAdmissionYears = [];

      const lookupIn = ({ byName, byLoose }) => {
        const exact = byName.get(nameKey);
        if (exact && exact.length) return { rows: exact, method: exact.length === 1 ? 'exact_normalized_name' : 'exact_normalized_name_multi' };
        const loose = byLoose.get(looseKey(r.name));
        if (loose && loose.length) return { rows: loose, method: loose.length === 1 ? 'normalized_paren_stripped' : 'normalized_paren_stripped_multi' };
        return null;
      };

      // 2026年度に開講される授業は複数の入学年度の学生が対象になる。
      // 新しい入学年度の便覧から順に見て、最初に見つかったものを採用しつつ、
      // どの入学年度の便覧に載っているかを記録する。
      for (const lk of deptLookups) {
        const found = lookupIn(lk);
        if (!found) continue;
        matchedAdmissionYears.push(lk.edition.year);
        if (!candidates.length) {
          candidates = found.rows;
          matchMethod = found.method;
          matchedSource = lk.edition;
        }
      }

      // 学科の便覧に無ければ、免許・資格（全学部共通）の便覧も見る
      if (!candidates.length && dept.scope !== 'university_wide') {
        for (const lk of qualLookups) {
          const found = lookupIn(lk);
          if (!found) continue;
          matchedAdmissionYears.push(lk.edition.year);
          if (!candidates.length) {
            candidates = found.rows;
            matchMethod = 'qualification_binran_' + found.method;
            matchedSource = lk.edition;
          }
        }
      }

      candidates.forEach(c => usedBinranCodes.add(c.code4));

      const requiredTypes = [...new Set(candidates.map(c => c.requiredType))];
      const creditSet = [...new Set(candidates.map(c => c.credits).filter(v => v != null))];
      const hit = candidates.length === 1 ? candidates[0] : null;
      const ambiguousRequired = requiredTypes.length > 1;

      const resolvedRequiredType = candidates.length
        ? (ambiguousRequired ? 'unknown' : requiredTypes[0])
        : (dept.defaultRequiredType || 'unknown');

      const grades = [...new Set(candidates.map(c => parseCode4(c.code4).grade))].sort();
      const semesters = [...new Set(candidates.map(c => parseCode4(c.code4).semester))];
      const codeInfo = candidates.length ? { grade: grades[0], semester: semesters.length === 1 ? semesters[0] : null } : null;
      const termInfo = hit ? parseTermMark(hit.termMark) : null;
      const prefix = matchedSource ? matchedSource.codePrefix : null;
      const courseCode = hit && prefix ? prefix + hit.code4 : null;

      // 曜日・時限はシラバスに欄が無い。欄がある年度・大学では自動取得される。
      const scheduleText = detail['曜日・時限'] || detail['曜日時限'] || detail['開講曜日・時限'] || '';
      const schedule = parseScheduleText(scheduleText);

      const semesterLabel = hit ? codeInfo.semester : null;

      deptCourses.push({
        universityId: 'mukogawa',
        facultyId: dept.facultyId,
        departmentId: dept.departmentId,
        majorId: null,
        academicYear: ACADEMIC_YEAR,
        admissionYear: matchedSource ? matchedSource.year : null,
        admissionYears: [...new Set(matchedAdmissionYears)].sort(),
        targetGrades: grades,

        courseId: 'mukogawa-' + r.id,
        syllabusId: r.id,
        courseCode,
        courseName: r.name,

        requiredType: resolvedRequiredType,
        category: r.group || r.division || dept.department,
        credits: toNumber(detail['単位']) ?? (creditSet.length === 1 ? creditSet[0] : null),
        semester: semesterLabel,
        semesterCode: semesterLabel ? toSemesterCode(semesterLabel) : 'unknown',

        instructors: splitInstructors(detail['担当者名'] || r.teacherText),

        schedule,
        scheduleStatus: schedule.length
          ? 'confirmed'
          : (siblings.length > 1 ? 'multiple_classes' : 'private_or_unavailable'),
        weeklyPeriods: termInfo ? termInfo.weeklyPeriods : null,
        periodPatternLabel: termInfo ? termInfo.label : '',

        campus: dept.campus,
        classroom: null,

        courseObjective: detail['科目目的'] || '',
        courseDescription: detail['授業内容'] || '',
        classPlan: detail['授業計画'] || '',
        gradingMethod: detail['評価方法'] || '',
        notes: detail['受講上の注意'] || '',
        textbook: detail['教科書'] || '',

        classCount: siblings.length,
        classIndex: siblings.indexOf(r) + 1,

        syllabusUrl: SYLLABUS_BASE + 'html/' + r.id + '.html',
        curriculumSourceUrl: SOURCES.syllabusIndex,
        requirementSourceUrl: matchedSource ? matchedSource.url : null,
        scheduleSourceUrl: schedule.length ? SYLLABUS_BASE + 'html/' + r.id + '.html' : null,
        campusSourceUrl: dept.campus ? SOURCES.campusMap : null,

        matchMethod,
        verified: candidates.length > 0 && !ambiguousRequired,
        sourceAvailability: {
          schedule: schedule.length ? 'public' : 'private_or_unavailable',
          classroom: 'private_or_unavailable',
          classAssignment: siblings.length > 1 ? 'private_or_unavailable' : 'not_applicable'
        }
      });
    });

    allCourses.push(...deptCourses);

    // 便覧にあるがシラバスに出てこない科目（不開講など）
    const latestEdition = editions[0];
    const orphanBinran = latestEdition
      ? latestEdition.rows.filter(r => !usedBinranCodes.has(r.code4))
      : [];

    const stat = {
      faculty: dept.faculty,
      department: dept.department,
      departmentId: dept.departmentId,
      total: deptCourses.length,
      required: deptCourses.filter(c => c.requiredType === 'required').length,
      requiredElective: deptCourses.filter(c => c.requiredType === 'required_elective').length,
      elective: deptCourses.filter(c => c.requiredType === 'elective').length,
      common: deptCourses.filter(c => c.requiredType === 'common').length,
      qualification: deptCourses.filter(c => c.requiredType === 'qualification').length,
      unknownRequired: deptCourses.filter(c => c.requiredType === 'unknown').length,
      withSchedule: deptCourses.filter(c => c.schedule.length).length,
      withoutSchedule: deptCourses.filter(c => !c.schedule.length).length,
      withSyllabusUrl: deptCourses.filter(c => c.syllabusUrl).length,
      withCredits: deptCourses.filter(c => c.credits != null).length,
      multiClass: deptCourses.filter(c => c.classCount > 1).length,
      binranRows: editions[0] ? editions[0].rows.length : 0,
      binranUnmatched: orphanBinran.length
    };
    report.push(stat);

    if (orphanBinran.length) {
      gaps.push({
        department: dept.department,
        reason: '履修便覧には載っているが2026年度シラバスに見つからない（不開講・名称変更の可能性）',
        items: orphanBinran.map(r => `${r.code4} ${r.name}`)
      });
    }
    const unmatched = deptCourses.filter(c => c.matchMethod === 'unmatched');
    if (unmatched.length) {
      gaps.push({
        department: dept.department,
        reason: '履修便覧の科目一覧に一致する行が見つからず、必修区分を確定できない',
        items: unmatched.map(c => c.courseName)
      });
    }
  }

  console.log('[5/5] 書き出し');
  await writeOutputs(allCourses, report, gaps);

  // 画面でも確認できるようにレポートを保存
  await fs.writeFile(
    path.join(ROOT, 'tools', 'harvest-report.json'),
    JSON.stringify({ generatedAt: new Date().toISOString().slice(0, 10), academicYear: ACADEMIC_YEAR, admissionYears: ADMISSION_YEARS, sources: SOURCES, report, gaps }, null, 2),
    'utf8'
  );

  printReport(report, gaps, allCourses);
}

async function writeOutputs(allCourses, report, gaps) {
  const outDir = path.join(ROOT, 'js', 'curriculum', 'mukogawa');
  const detailDir = path.join(outDir, 'detail');
  await ensureDir(detailDir);

  const banner = (extra = '') => [
    '// ===== 自動生成ファイル - 直接編集しないでください =====',
    '// 生成コマンド: node tools/harvest-mukogawa.mjs',
    '// 出典: 武庫川女子大学 2026年度シラバス / 履修便覧（入学年度 ' + ADMISSION_YEARS.join('・') + '）',
    extra,
    ''
  ].filter(Boolean).join('\n');

  // --- 軽量インデックス（「探す」で常時使う） ---
  const index = allCourses.map(c => ({
    courseId: c.courseId,
    syllabusId: c.syllabusId,
    universityId: c.universityId,
    facultyId: c.facultyId,
    departmentId: c.departmentId,
    majorId: c.majorId,
    academicYear: c.academicYear,
    admissionYear: c.admissionYear,
    admissionYears: c.admissionYears,
    targetGrades: c.targetGrades,
    courseCode: c.courseCode,
    courseName: c.courseName,
    requiredType: c.requiredType,
    category: c.category,
    credits: c.credits,
    semester: c.semester,
    semesterCode: c.semesterCode,
    instructors: c.instructors,
    schedule: c.schedule,
    scheduleStatus: c.scheduleStatus,
    weeklyPeriods: c.weeklyPeriods,
    campus: c.campus,
    classCount: c.classCount,
    classIndex: c.classIndex,
    syllabusUrl: c.syllabusUrl,
    requirementSourceUrl: c.requirementSourceUrl,
    verified: c.verified
  }));

  // 学科ごとに分けて置き、選択中の学科ぶんだけ読み込めるようにする
  const indexDir = path.join(outDir, 'index');
  await ensureDir(indexDir);

  const indexByDepartment = new Map();
  index.forEach(c => {
    if (!indexByDepartment.has(c.departmentId)) indexByDepartment.set(c.departmentId, []);
    indexByDepartment.get(c.departmentId).push(c);
  });

  const manifest = [];
  for (const [departmentId, list] of indexByDepartment) {
    await fs.writeFile(
      path.join(indexDir, departmentId + '.js'),
      banner() + '\nexport const courses = ' + JSON.stringify(list) + ';\n',
      'utf8'
    );
    const meta = DEPARTMENTS.find(d => d.departmentId === departmentId);
    manifest.push({
      departmentId,
      facultyId: meta ? meta.facultyId : null,
      faculty: meta ? meta.faculty : null,
      department: meta ? meta.department : departmentId,
      scope: meta && meta.scope ? meta.scope : 'department',
      campus: meta ? meta.campus : null,
      years: meta && meta.years ? meta.years : 4,
      count: list.length
    });
  }

  await fs.writeFile(
    path.join(outDir, 'manifest.js'),
    banner() + '\nexport const academicYear = ' + ACADEMIC_YEAR + ';\n' +
    'export const admissionYears = ' + JSON.stringify(ADMISSION_YEARS) + ';\n' +
    'export const sources = ' + JSON.stringify(SOURCES, null, 2) + ';\n' +
    'export const departments = ' + JSON.stringify(manifest, null, 2) + ';\n',
    'utf8'
  );

  // --- 学科別の詳細（授業詳細画面を開いたときだけ読み込む） ---
  const byDept = new Map();
  allCourses.forEach(c => {
    if (!byDept.has(c.departmentId)) byDept.set(c.departmentId, []);
    byDept.get(c.departmentId).push(c);
  });

  for (const [departmentId, list] of byDept) {
    const details = {};
    list.forEach(c => {
      details[c.courseId] = {
        courseObjective: c.courseObjective,
        courseDescription: c.courseDescription,
        classPlan: c.classPlan,
        gradingMethod: c.gradingMethod,
        notes: c.notes,
        textbook: c.textbook,
        periodPatternLabel: c.periodPatternLabel,
        curriculumSourceUrl: c.curriculumSourceUrl,
        requirementSourceUrl: c.requirementSourceUrl,
        scheduleSourceUrl: c.scheduleSourceUrl,
        campusSourceUrl: c.campusSourceUrl,
        matchMethod: c.matchMethod,
        sourceAvailability: c.sourceAvailability
      };
    });
    await fs.writeFile(
      path.join(detailDir, departmentId + '.js'),
      banner() + '\nexport const details = ' + JSON.stringify(details) + ';\n',
      'utf8'
    );
  }

  // --- 検証レポート（アプリからも参照できる形） ---
  await fs.writeFile(
    path.join(outDir, 'coverage.js'),
    banner() + '\nexport const coverage = ' + JSON.stringify({ report, gaps }, null, 2) + ';\n',
    'utf8'
  );
}

function printReport(report, gaps, allCourses) {
  console.log('\n===== 取得結果の検証 =====');
  const pad = (s, n) => String(s).padEnd(n, ' ');
  const num = (s, n) => String(s).padStart(n, ' ');
  console.log(pad('学部 / 学科', 34) + num('総数', 5) + num('必修', 5) + num('選必', 5) + num('選択', 5) + num('共通', 5) + num('資格', 5) + num('不明', 5) + num('時限有', 6) + num('複数ｸﾗｽ', 8));
  report.forEach(r => {
    console.log(
      pad(r.faculty + ' / ' + r.department, 34) +
      num(r.total, 5) + num(r.required, 5) + num(r.requiredElective, 5) +
      num(r.elective, 5) + num(r.common, 5) + num(r.qualification, 5) +
      num(r.unknownRequired, 5) + num(r.withSchedule, 6) + num(r.multiClass, 8)
    );
  });

  const sum = k => report.reduce((a, r) => a + r[k], 0);
  console.log(pad('合計', 34) + num(sum('total'), 5) + num(sum('required'), 5) + num(sum('requiredElective'), 5) +
    num(sum('elective'), 5) + num(sum('common'), 5) + num(sum('qualification'), 5) +
    num(sum('unknownRequired'), 5) + num(sum('withSchedule'), 6) + num(sum('multiClass'), 8));

  console.log('\nシラバスURL取得済み: ' + allCourses.filter(c => c.syllabusUrl).length + ' / ' + allCourses.length);
  console.log('単位取得済み: ' + allCourses.filter(c => c.credits != null).length + ' / ' + allCourses.length);
  console.log('曜日・時限 取得済み: ' + allCourses.filter(c => c.schedule.length).length + ' / ' + allCourses.length);

  console.log('\n===== 取得できなかったもの =====');
  gaps.forEach(g => {
    console.log(`【${g.department}】${g.reason}: ${g.items.length}件`);
    console.log('   ' + g.items.slice(0, 8).join(' / ') + (g.items.length > 8 ? ' …' : ''));
  });
}

main().catch(err => { console.error(err); process.exit(1); });
