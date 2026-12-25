#!/usr/bin/env node
/**
 * 関西大学 全学部・全学科 授業データ ハーベスタ
 *
 * 公式公開情報のみを使用する（学外・未ログインで閲覧できるページのみ）:
 *   ・学部／学科／専修／コースの一覧  syllabus3.jm.kansai-u.ac.jp/syllabus/search/curri/CurriSearchJS.js
 *       → 大学が公開している階層データそのもの。学部名・学科名をこちらで作らない。
 *   ・カリキュラム検索結果            syllabus3.jm.kansai-u.ac.jp/syllabus/search/curri/<年度>/<部>/<学部>/<…>_.html
 *       → 配当年次・科目名・時間割コード・単位・クラス・担任者・曜限・個別シラバスへのリンク
 *   ・個別シラバス                    syllabus3.jm.kansai-u.ac.jp/syllabus/search/ref/...
 *       → 学部・研究科／授業概要／到達目標／授業計画／成績評価／教科書／備考 ほか
 *   ・授業時間                        www.kansai-u.ac.jp/kancan/studentlife/calendar.html
 *
 * 取得できなかった項目は null のままにし、推測で埋めない。
 * 必修・選択の区分は公開ページから確認できないため requiredType は 'unknown' 固定。
 *
 * 実行:
 *   node tools/harvest-kansai.mjs --plan    … カリキュラム一覧までで止め、件数だけ出す
 *   node tools/harvest-kansai.mjs           … 個別シラバスまで取得して書き出す
 *   node tools/harvest-kansai.mjs --cache   … キャッシュがあれば再取得しない
 */

import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseScheduleText, toSemesterCode } from '../js/curriculum/schedule.js';
import { summarizeGrading } from '../js/curriculum/grading-summary.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(ROOT, '.harvest-cache', 'kansai');
const USE_CACHE = process.argv.includes('--cache');
const PLAN_ONLY = process.argv.includes('--plan');

const ACADEMIC_YEAR = 2026;
const BU = '10';            // 学部（91=院前期・専門職, 92=院後期 は対象外）
const BASE = 'https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/';
const TREE_URL = BASE + 'curri/CurriSearchJS.js';

const SOURCES = {
  tree: TREE_URL,
  curriculum: BASE + 'curri/',
  syllabus: BASE + 'ref/',
  classPeriods: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html'
};

// 学科ID。大学が出している学科名に対して、ファイル名に使えるIDを与えるだけ。
// 学科名そのものは CurriSearchJS.js の値をそのまま使う。
const DEPARTMENT_IDS = {
  '法学政治学科': 'hogaku-seijigaku',
  '総合人文学科': 'sogo-jinbun',
  '経済学科': 'keizai',
  '商学科': 'shogaku',
  '社会学科': 'shakai',
  '政策学科': 'seisaku',
  '国際アジア学科': 'kokusai-asia',
  '外国語学科': 'gaikokugo',
  '人間健康学科': 'ningen-kenko',
  '総合情報学科': 'sogo-joho',
  'ビジネスデータサイエンス学科': 'business-ds',
  '安全マネジメント学科': 'anzen-management',
  '数学科': 'sugaku',
  '物理・応用物理学科': 'butsuri',
  '機械工学科': 'kikai',
  '電気電子情報工学科': 'denki-denshi',
  'グリーンエレクトロニクス工学科': 'green-electronics',
  '建築学科': 'kenchiku',
  '都市システム工学科': 'toshi-system',
  'エネルギー環境・化学工学科': 'energy-kankyo',
  '化学・物質工学科': 'kagaku-busshitsu',
  '生命・生物工学科': 'seimei-seibutsu',
  '留学生別科': 'ryugakusei-bekka'
};

const FACULTY_IDS = {
  '法学部': 'ho',
  '文学部': 'bungaku',
  '経済学部': 'keizai',
  '商学部': 'shogaku',
  '社会学部': 'shakai',
  '政策創造学部': 'seisaku-sozo',
  '外国語学部': 'gaikokugo',
  '人間健康学部': 'ningen-kenko',
  '総合情報学部': 'sogo-joho',
  'ビジネスデータサイエンス学部': 'business-ds',
  '社会安全学部': 'shakai-anzen',
  'システム理工学部': 'system-riko',
  '環境都市工学部': 'kankyo-toshi',
  '化学生命工学部': 'kagaku-seimei',
  '国際部': 'kokusai-bu'
};

// 複数学部に開講されている科目（全学共通）をまとめる入れ物。
// どの学科を選んでも読み込まれるようにする。
const COMMON = {
  facultyId: 'kyotsu',
  faculty: '全学共通',
  departmentId: 'kyotsu',
  department: '全学共通科目',
  scope: 'university_wide'
};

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

/** 同時アクセス数を抑えてキューを流す */
async function runQueue(items, concurrency, worker, onProgress) {
  const queue = [...items];
  let done = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const item = queue.shift();
      if (item === undefined) break;
      await worker(item);
      done += 1;
      if (onProgress && done % 100 === 0) onProgress(done, items.length);
    }
  }));
}

// ---------- HTML ----------

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

function htmlToText(html) {
  return String(html)
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|li|div|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, m => ENTITIES[m.toLowerCase()] ?? m)
    .replace(/\r/g, '')
    .split('\n').map(l => l.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- 学部・学科の階層 ----------

/** CurriSearchJS.js の arrayValues(...) をそのまま読む */
function parseArrayValues(js, name) {
  const out = [];
  const re = new RegExp(name + "\\[\\d+\\]\\s*=\\s*new arrayValues\\('([^']*)',\\s*'([^']*)',\\s*'([^']*)'\\)", 'g');
  let m;
  while ((m = re.exec(js))) out.push({ pcd: m[1], cd: m[2], val: m[3] });
  return out;
}

/**
 * 2026年度・学部の「学部 → 学科 → 専修 → コース」をすべて展開する。
 * カリキュラム検索結果のURLは、これらのコードを順につないだファイル名になっている。
 *   .../curri/<年度>/<部>/<学部>/<年度><部><学部><学科><専修><コース>_.html
 */
/** 階層データの「指定なし」の枝。val が「----------」のように記号だけになっている */
function isPlaceholder(val) {
  return !val || !/[^\-\s_]/.test(val);
}

function buildLeaves(js) {
  const key = ACADEMIC_YEAR + '_' + BU;
  const gakubu = parseArrayValues(js, 'gakubu').filter(x => x.pcd === key);
  const gakka = parseArrayValues(js, 'gakka');
  const senko = parseArrayValues(js, 'senko');
  const couse = parseArrayValues(js, 'couse');

  const leaves = [];
  for (const g of gakubu) {
    for (const k of gakka.filter(x => x.pcd === key + '_' + g.cd)) {
      for (const s of senko.filter(x => x.pcd === key + '_' + g.cd + '_' + k.cd)) {
        for (const c of couse.filter(x => x.pcd === key + '_' + g.cd + '_' + k.cd + '_' + s.cd)) {
          // 専修・専攻・コース。大学は学科の下にこの層を置き、層ごとに科目表を分けている。
          // 指定なしの枝は val が「----------」になっているので、名前のある枝だけを扱う。
          const senkoName = isPlaceholder(s.val) ? null : s.val;
          const couseName = isPlaceholder(c.val) ? null : c.val;
          const majorName = senkoName || couseName;
          leaves.push({
            facultyName: g.val,
            departmentName: k.val,
            majorId: majorName ? s.cd + c.cd : null,
            majorName,
            url: BASE + 'curri/' + ACADEMIC_YEAR + '/' + BU + '/' + g.cd + '/'
              + ACADEMIC_YEAR + BU + g.cd + k.cd + s.cd + c.cd + '_.html',
            cacheName: 'curri/' + ACADEMIC_YEAR + BU + g.cd + k.cd + s.cd + c.cd + '.html'
          });
        }
      }
    }
  }
  return leaves;
}

// ---------- カリキュラム検索結果 ----------

/**
 * カリキュラム検索結果から 1科目 = 1行 を取り出す。
 * 行は「個別シラバスへのリンク」に続いて 単位 / クラス / 担任者名 / 曜限 が並ぶ。
 * 配当年次はリンクより前にあるため、直前の <p> から拾う。
 */
function parseCurriculum(html) {
  const rows = [];
  const linkRe = /openWin\('([^']+)'\);return false;">([^<]*?)\s*\((\d+)\)<\/a>/g;
  let m;

  while ((m = linkRe.exec(html))) {
    const ref = m[1];
    const name = m[2].trim();
    const code = m[3];

    // 配当年次は「１年次」だけでなく「１〜４年次」「３・４年次」のように
    // 範囲や並記でも書かれている。区切り記号を許さないと範囲表記を取りこぼす。
    const head = html.slice(Math.max(0, m.index - 400), m.index);
    const gradeHit = /<p[^>]*>\s*([０-９0-9一二三四五六七八九]+(?:\s*[〜～~・,、，]\s*[０-９0-9一二三四五六七八九]+)*\s*年次[^<]*)<\/p>/g;
    let gm, gradeText = null;
    while ((gm = gradeHit.exec(head))) gradeText = gm[1].trim();

    const nextIndex = html.indexOf('openWin(', linkRe.lastIndex);
    const block = html.slice(linkRe.lastIndex, nextIndex === -1 ? linkRe.lastIndex + 2000 : nextIndex);

    const field = label => {
      const re = new RegExp("tit curri_child[^>]*'>" + label + "<\\/span>\\s*<li[^>]*>\\s*<p>([\\s\\S]*?)<\\/p>", 'i');
      const hit = re.exec(block);
      return hit ? htmlToText(hit[1]) : null;
    };
    const firstField = label => {
      const re = new RegExp("tit curri_child_first'>" + label + "<\\/span>\\s*<li[^>]*>\\s*<p>([\\s\\S]*?)<\\/p>", 'i');
      const hit = re.exec(block);
      return hit ? htmlToText(hit[1]) : null;
    };

    const creditsText = firstField('単位') || field('単位');

    rows.push({
      ref: ref.replace(/^(\.\.\/)+/, ''),
      name,
      code,
      gradeText,
      credits: creditsText && /^\d+$/.test(creditsText) ? Number(creditsText) : null,
      classLabel: field('クラス') || null,
      teacherText: field('担任者名') || null,
      scheduleText: field('曜限') || null
    });
  }
  return rows;
}

/**
 * 配当年次の表記を年次の一覧にする。
 *   「１年次」     → [1]
 *   「１・２年次」  → [1, 2]      並記はその年次だけ
 *   「２〜４年次」  → [2, 3, 4]   範囲は「２年次から４年次まで履修できる」意味なので間も含める
 */
const KANSUJI = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
function parseGrades(text) {
  if (!text) return [];
  const normalized = text
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[一二三四五六七八九]/g, c => String(KANSUJI[c]));
  const out = new Set();
  for (const m of normalized.matchAll(/([1-9])\s*[〜～~]\s*([1-9])/g)) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    for (let g = Math.min(from, to); g <= Math.max(from, to); g++) out.add(g);
  }
  for (const m of normalized.matchAll(/[1-9]/g)) out.add(Number(m[0]));
  return [...out].sort();
}

// ---------- 個別シラバス ----------

/**
 * 個別シラバスは項目ごとに id が振られているので、見出し文字列ではなく id で取る。
 * （見出しで切ると「到達目標」の位置に授業種別が入るなどの取り違えが起きる）
 */
const SYLLABUS_FIELDS = {
  gakubu: 'gakubu',                   // 学部・研究科（開講先。複数学部は「法/文/経…」）
  courseCode: 'jikanwari',            // 時間割コード
  courseName: 'kamoku',
  subtitle: 'subkamoku',
  termLabel: 'jyugyokeitai',          // 春 / 秋 / 通年 など
  credits: 'tani',
  classLabel: 'class',
  instructors: 'tantou',
  scheduleText: 'yougen',             // 曜限
  teachingType: 'jyugyohouhou',
  language: 'gengo',
  courseDescription: 'gaiyo',         // 授業概要
  learningGoals: 'mokuhyo',           // 到達目標
  teachingMethods: 'jyugyosyuhou',
  classPlan: 'keikaku',
  outsideStudy: 'jikangaigakusyu',
  gradingMethod: 'hyokahouhou',       // 成績評価の方法
  gradingCriteria: 'hyokakijyun',     // 成績評価の基準・評価
  textbook: 'kyokasyobikou',
  reference: 'sankousyobikou',
  feedback: 'feedback',
  contact: 'toiawasehouhou',
  notes: 'bikou'
};

function parseSyllabus(html) {
  const out = {};
  for (const [key, id] of Object.entries(SYLLABUS_FIELDS)) {
    const re = new RegExp('<(?:span|p|dd|div)[^>]*\\bid="' + id + '"[^>]*>([\\s\\S]*?)<\\/(?:span|p|dd|div)>', 'i');
    const hit = re.exec(html);
    out[key] = hit ? htmlToText(hit[1]) : '';
  }
  return out;
}

function splitInstructors(text) {
  if (!text) return [];
  return text
    .replace(/　/g, ' ')
    .replace(/\s*他\s*$/, '')
    .split(/[/・,\n]/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** 「春学期   水3」→ { semesterLabel, schedule } */
function parseTermAndSchedule(text) {
  if (!text) return { semesterLabel: null, schedule: [] };
  const semesterMatch = /(春学期|秋学期|通年|集中|春期|秋期|春|秋)/.exec(text);
  return {
    semesterLabel: semesterMatch ? semesterMatch[1] : null,
    schedule: parseScheduleText(text.replace(/(春学期|秋学期|通年|集中|春期|秋期)/g, ' '))
  };
}

/** 「法/文/経/商」→ ['法','文','経','商'] */
function splitFacultyAbbrevs(text) {
  if (!text) return [];
  return text.split('/').map(s => s.trim()).filter(Boolean);
}

// ---------- メイン ----------

async function main() {
  await ensureDir(CACHE);

  console.log('[1/5] 学部・学科の一覧を取得');
  const treeJs = await getText(TREE_URL, 'CurriSearchJS.js');
  const leaves = buildLeaves(treeJs);
  const faculties = [...new Set(leaves.map(l => l.facultyName))];
  const departments = [...new Set(leaves.map(l => l.facultyName + ' / ' + l.departmentName))];
  console.log(`  学部 ${faculties.length} / 学科 ${departments.length} / 検索単位 ${leaves.length}`);

  const unknownDept = departments
    .map(d => d.split(' / ')[1])
    .filter(name => !DEPARTMENT_IDS[name]);
  const unknownFac = faculties.filter(name => !FACULTY_IDS[name]);
  if (unknownDept.length || unknownFac.length) {
    throw new Error('IDが未登録の学部・学科があります: ' + [...unknownFac, ...unknownDept].join(', '));
  }

  console.log('[2/5] カリキュラム検索結果を取得');
  /** 時間割コード → { row, listings:Set<'学部|学科'> } */
  const byCode = new Map();
  await runQueue(leaves, 4, async leaf => {
    const html = await getText(leaf.url, leaf.cacheName);
    for (const row of parseCurriculum(html)) {
      // 同じ科目が複数の学科表に載る。行の内容は同じなので最初の1つを使い、
      // 「どの学科の表に載っていたか」だけ足していく。
      if (!byCode.has(row.code)) byCode.set(row.code, { row, listings: new Set(), majors: new Set() });
      byCode.get(row.code).listings.add(leaf.facultyName + '|' + leaf.departmentName);
      // どの専修・コースの科目表に載っていたかも覚える（学科＋専修で1つの鍵にする）
      if (leaf.majorId) {
        byCode.get(row.code).majors.add(DEPARTMENT_IDS[leaf.departmentName] + '|' + leaf.majorId);
      }
    }
  }, (d, t) => console.log(`  ${d}/${t} ページ`));

  console.log(`  のべ科目行から 時間割コード ${byCode.size} 件`);

  if (PLAN_ONLY) {
    const perFaculty = new Map();
    for (const { listings } of byCode.values()) {
      for (const l of listings) {
        const f = l.split('|')[0];
        perFaculty.set(f, (perFaculty.get(f) || 0) + 1);
      }
    }
    console.table([...perFaculty].map(([faculty, count]) => ({ 学部: faculty, 掲載科目数: count })));
    console.log('\n--plan のためここで終了します（個別シラバスは取得していません）');
    return;
  }

  console.log('[3/5] 個別シラバスを取得');
  const entries = [...byCode.values()];
  const syllabi = new Map();
  await runQueue(entries, 5, async ({ row }) => {
    const url = BASE + row.ref;
    try {
      syllabi.set(row.code, { detail: parseSyllabus(await getText(url, 'syllabus/' + row.ref.replace(/\//g, '_'))), url });
    } catch (err) {
      syllabi.set(row.code, { detail: null, url, error: err.message });
    }
  }, (d, t) => console.log(`  ${d}/${t} 科目`));

  console.log('[4/5] 学部の略称を特定して科目を振り分け');
  // 「学部・研究科」欄は略称（法/文/経…）。どの略称がどの学部かは、
  // その学部の表に載る全科目に必ず含まれる略称、として公式データから決める。
  const abbrevByFaculty = new Map();
  for (const facultyName of faculties) {
    let common = null;
    for (const [code, { listings }] of byCode) {
      if (![...listings].some(l => l.startsWith(facultyName + '|'))) continue;
      const abbrevs = splitFacultyAbbrevs(syllabi.get(code)?.detail?.gakubu);
      if (!abbrevs.length) continue;
      common = common === null ? new Set(abbrevs) : new Set([...common].filter(a => abbrevs.includes(a)));
      if (common.size === 0) break;
    }
    const resolved = common && common.size === 1 ? [...common][0] : null;
    abbrevByFaculty.set(facultyName, resolved);
    if (!resolved) console.log(`  ! ${facultyName}: 略称を一意に決められませんでした（全学共通扱いになります）`);
  }
  const facultyByAbbrev = new Map();
  for (const [faculty, abbrev] of abbrevByFaculty) if (abbrev) facultyByAbbrev.set(abbrev, faculty);
  console.log('  ' + [...facultyByAbbrev].map(([a, f]) => a + '=' + f).join(' / '));

  console.log('[5/5] 組み立てて書き出し');
  /** departmentId → 科目配列 */
  const indexByDept = new Map();
  const detailByDept = new Map();
  const deptMeta = new Map();
  let noSyllabus = 0, noSchedule = 0;

  const registerDept = (facultyId, faculty, departmentId, department, scope) => {
    if (!deptMeta.has(departmentId)) {
      deptMeta.set(departmentId, { facultyId, faculty, departmentId, department, scope });
      indexByDept.set(departmentId, []);
      detailByDept.set(departmentId, {});
    }
  };
  registerDept(COMMON.facultyId, COMMON.faculty, COMMON.departmentId, COMMON.department, COMMON.scope);
  for (const l of leaves) {
    registerDept(FACULTY_IDS[l.facultyName], l.facultyName, DEPARTMENT_IDS[l.departmentName], l.departmentName, 'department');
  }

  for (const [code, { row, listings, majors }] of byCode) {
    const hit = syllabi.get(code);
    const d = hit?.detail || null;
    if (!d) noSyllabus += 1;

    const abbrevs = splitFacultyAbbrevs(d?.gakubu);

    // シラバスの「学部・研究科」欄は、その科目を開講している学部をすべて並べている。
    // ここに載っていない学部の学生は履修できない。
    // 例: 「法/文/経/商/社/政策」の科目は、社会安全学部や総合情報学部では取れない。
    // 複数学部に開講されている科目は全学共通の区分に入れるが、
    // どの学部が取れるかを openFacultyIds に残し、画面ではそれで絞り込む。
    const openFacultyIds = [...new Set(
      abbrevs.map(a => facultyByAbbrev.get(a))
        .filter(Boolean)
        .map(name => FACULTY_IDS[name])
        .filter(Boolean)
    )].sort();

    // 複数学部に開講されている科目は全学共通へ。
    // 1学部だけなら、その学部の中でこの科目を載せている学科すべてに入れる。
    // （政策創造学部の2学科のように、同じ科目が複数学科のカリキュラムに載るため、
    //   どれか1つに決めてしまうと他の学科が空になる）
    let targets;
    if (abbrevs.length > 1) {
      targets = [deptMeta.get(COMMON.departmentId)];
    } else {
      const facultyName = abbrevs.length === 1 ? facultyByAbbrev.get(abbrevs[0]) : null;
      const pairs = [...listings].map(l => l.split('|'));
      const matched = facultyName ? pairs.filter(([f]) => f === facultyName) : pairs;
      targets = (matched.length ? matched : pairs)
        .map(([, dept]) => deptMeta.get(DEPARTMENT_IDS[dept]))
        .filter(Boolean);
      if (!targets.length) targets = [deptMeta.get(COMMON.departmentId)];
    }

    const fromCurriculum = parseTermAndSchedule(row.scheduleText);
    const fromSyllabus = parseTermAndSchedule([d?.scheduleText, d?.termLabel].filter(Boolean).join(' '));
    const schedule = fromCurriculum.schedule.length ? fromCurriculum.schedule : fromSyllabus.schedule;
    const semesterLabel = fromCurriculum.semesterLabel || fromSyllabus.semesterLabel;
    if (!schedule.length) noSchedule += 1;

    // 成績評価は「方法」と「基準・評価」に分かれている。原文のまま連結する。
    const gradingParts = [];
    if (d?.gradingMethod) gradingParts.push('【方法】\n' + d.gradingMethod);
    if (d?.gradingCriteria) gradingParts.push('【基準・評価】\n' + d.gradingCriteria);
    const gradingMethod = gradingParts.join('\n\n') || null;
    const grading = gradingMethod ? summarizeGrading(gradingMethod) : null;

    let credits = row.credits;
    if (credits == null && d?.credits && /^\d+$/.test(d.credits)) credits = Number(d.credits);

    const courseId = 'kansai-' + code;

    for (const target of targets) indexByDept.get(target.departmentId).push({
      universityId: 'kansai',
      facultyId: target.facultyId,
      departmentId: target.departmentId,
      // この科目を履修できる学部。シラバスの「学部・研究科」欄そのまま。
      // 1学部だけの科目は空にせず、その学部1つを入れる。判定できなければ空配列
      // （＝情報が無いので絞り込まない。推測で埋めない）。
      openFacultyIds,
      // この学科の中で、どの専修・専攻・コースの科目表に載っていたか。
      // 大学が専修ごとに科目表を分けて公開しているので、それをそのまま持つ。
      // 空なら専修の区別がない科目（＝その学科の誰でも対象）。
      openMajorIds: [...majors]
        .filter(m => m.startsWith(target.departmentId + '|'))
        .map(m => m.split('|')[1])
        .sort(),
      majorId: null,
      academicYear: ACADEMIC_YEAR,
      admissionYear: null,
      targetGrades: parseGrades(row.gradeText),

      courseId,
      courseCode: code,
      courseName: d?.courseName || row.name,
      subtitle: d?.subtitle || null,
      classLabel: row.classLabel || d?.classLabel || null,

      requiredType: 'unknown',   // 必修区分は公開ページから確認できていない
      category: target.department,
      credits: credits ?? null,
      semester: semesterLabel,
      semesterCode: semesterLabel ? toSemesterCode(semesterLabel) : 'unknown',

      instructors: splitInstructors(d?.instructors || row.teacherText),

      schedule,
      scheduleStatus: schedule.length ? 'confirmed' : 'not_published',
      scheduleSourceUrl: schedule.length ? hit?.url || null : null,

      campus: null,
      classroom: null,
      syllabusUrl: hit?.url || null,
      requirementSourceUrl: null,
      verified: Boolean(d)
    });

    for (const target of targets) detailByDept.get(target.departmentId)[courseId] = {
      courseObjective: d?.learningGoals || '',
      courseDescription: d?.courseDescription || '',
      // 授業方法（講義 / 演習 / 実験・実習・製図 / 外国語科目 / その他 ＋ 対面・オンデマンド）。
      // 大学が区分を決めて公開している欄なので、そのまま入れる。推測で補わない。
      teachingType: d?.teachingType || null,
      classPlan: d?.classPlan || '',
      gradingMethod,
      notes: [d?.notes, d?.feedback && 'フィードバックの方法: ' + d.feedback].filter(Boolean).join('\n\n') || '',
      textbook: [d?.textbook, d?.reference && '参考書: ' + d.reference].filter(Boolean).join('\n\n') || '',
      curriculumSourceUrl: SOURCES.curriculum,
      scheduleSourceUrl: schedule.length ? hit?.url || null : null,
      requirementSourceUrl: null,
      grading_method_raw: gradingMethod,
      grading_method_summary: grading ? grading.summary : null,
      grading_no_exam: grading ? grading.noExam : false,
      learning_goals_raw: d?.learningGoals || null
    };
  }

  // ----- 書き出し -----
  const outDir = path.join(ROOT, 'js', 'curriculum', 'kansai');
  await ensureDir(path.join(outDir, 'index'));
  await ensureDir(path.join(outDir, 'detail'));

  const header = [
    '// ===== 自動生成ファイル - 直接編集しないでください =====',
    '// 生成コマンド: node tools/harvest-kansai.mjs',
    '// 出典: 関西大学 シラバス検索（カリキュラム検索結果 ＋ 個別シラバス）',
    '//   ' + SOURCES.tree,
    '//   ' + SOURCES.curriculum,
    '// 授業時間の出典: ' + SOURCES.classPeriods,
    ''
  ].join('\n');

  const manifestDepts = [];
  for (const meta of deptMeta.values()) {
    const list = indexByDept.get(meta.departmentId);
    await fs.writeFile(
      path.join(outDir, 'index', meta.departmentId + '.js'),
      header + '\nexport const courses = ' + JSON.stringify(list) + ';\n', 'utf8'
    );
    await fs.writeFile(
      path.join(outDir, 'detail', meta.departmentId + '.js'),
      header + '\nexport const details = ' + JSON.stringify(detailByDept.get(meta.departmentId)) + ';\n', 'utf8'
    );
    // その学科にある専修・専攻・コース。大学の階層データがそのまま出どころ。
    // 科目表の中身が同じ（＝選んでも絞り込めない）場合は sharesCourses を立て、
    // 画面でその旨を出せるようにする。
    const majors = [...new Map(
      leaves
        .filter(l => DEPARTMENT_IDS[l.departmentName] === meta.departmentId && l.majorId)
        .map(l => [l.majorId, { id: l.majorId, name: l.majorName }])
    ).values()];
    if (majors.length) {
      const sets = majors.map(mj =>
        list.filter(c => (c.openMajorIds || []).includes(mj.id)).map(c => c.courseCode).sort().join(','));
      const distinct = new Set(sets).size;
      manifestDepts.push({ ...meta, courseCount: list.length, majors, majorsShareCourses: distinct === 1 });
    } else {
      manifestDepts.push({ ...meta, courseCount: list.length });
    }
  }

  await fs.writeFile(
    path.join(outDir, 'manifest.js'),
    header + '\nexport const academicYear = ' + ACADEMIC_YEAR + ';\n'
    + 'export const sources = ' + JSON.stringify(SOURCES, null, 2) + ';\n'
    + 'export const departments = ' + JSON.stringify(manifestDepts, null, 1) + ';\n', 'utf8'
  );

  console.log('');
  console.table(manifestDepts.map(d => ({ 学部: d.faculty, 学科: d.department, 科目数: d.courseCount })));
  console.log(`合計 ${byCode.size} 科目 / シラバス未取得 ${noSyllabus} 件 / 曜限未公開 ${noSchedule} 件`);
}

main().catch(err => { console.error(err); process.exit(1); });
