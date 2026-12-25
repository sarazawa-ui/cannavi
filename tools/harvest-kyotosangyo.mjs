#!/usr/bin/env node
/**
 * 京都産業大学 授業データ ハーベスタ
 *
 * 公式公開情報のみを使用する（学外・未ログインで閲覧できるページのみ）:
 *   ・シラバス検索          syllabus.kyoto-su.ac.jp/syllabus_search/
 *       → 開講期・曜日時限・開講学部等・科目名・クラス・配当年次・教員名
 *   ・個別シラバス          syllabus.kyoto-su.ac.jp/syllabus/html/<年度>/<id>.html
 *       → 単位数・授業概要・授業内容/計画・到達目標・履修上の注意・評価方法・教材
 *   ・授業時間              www.kyoto-su.ac.jp/support/lesson/jugyo/
 *
 * ログインは不要（検索ページに認証要素が無いことを確認済み）。
 * 取得できなかった項目は null のままにし、推測で埋めない。
 *
 * 実行: node tools/harvest-kyotosangyo.mjs [--cache]
 */

import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseScheduleText, toSemesterCode } from '../js/curriculum/schedule.js';
import { summarizeGrading } from '../js/curriculum/grading-summary.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(ROOT, '.harvest-cache', 'kyotosangyo');
const USE_CACHE = process.argv.includes('--cache');

const ACADEMIC_YEAR = 2026;
const SEARCH_TOP = 'https://syllabus.kyoto-su.ac.jp/syllabus_search/';
const SYLLABUS_BASE = 'https://syllabus.kyoto-su.ac.jp/syllabus/html/' + ACADEMIC_YEAR + '/';

const SOURCES = {
  search: SEARCH_TOP,
  classPeriods: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/',
  lesson: 'https://www.kyoto-su.ac.jp/support/lesson/'
};

/**
 * 開講学部等。コードは検索フォームの kaikouGakubu の値。
 * departmentId は js/curriculum/universities.js の学科IDと対応させる。
 */
const FACULTIES = [
  { code: '001', faculty: '共通教育科目', facultyId: 'kyotsu', departmentId: 'kyotsu', scope: 'university_wide' },
  { code: '002', faculty: '教職課程科目', facultyId: 'kyoshoku', departmentId: 'kyoshoku', scope: 'university_wide' },
  { code: '003', faculty: '融合教育のための入門科目', facultyId: 'yugo', departmentId: 'yugo', scope: 'university_wide' },
  { code: '004', faculty: '経済学部', facultyId: 'keizai', departmentId: 'keizai' },
  { code: '005', faculty: '経営学部', facultyId: 'keiei', departmentId: 'keiei' },
  { code: '006', faculty: '法学部', facultyId: 'ho', departmentId: 'ho' },
  { code: '013', faculty: '現代社会学部', facultyId: 'gendai-shakai', departmentId: 'gendai-shakai' },
  { code: '015', faculty: '国際関係学部', facultyId: 'kokusai', departmentId: 'kokusai' },
  { code: '008', faculty: '外国語学部', facultyId: 'gaikokugo', departmentId: 'gaikokugo' },
  { code: '010', faculty: '文化学部', facultyId: 'bunka', departmentId: 'bunka' },
  { code: '007', faculty: '理学部', facultyId: 'rigaku', departmentId: 'rigaku' },
  { code: '009', faculty: '工学部', facultyId: 'kogaku', departmentId: 'kogaku' },
  { code: '011', faculty: 'コンピュータ理工学部', facultyId: 'computer-riko', departmentId: 'computer-riko' },
  { code: '014', faculty: '情報理工学部', facultyId: 'joho-riko', departmentId: 'joho-riko' },
  { code: '012', faculty: '総合生命科学部', facultyId: 'sogo-seimei', departmentId: 'sogo-seimei' },
  { code: '016', faculty: '生命科学部', facultyId: 'seimei', departmentId: 'seimei' },
  { code: '017', faculty: 'アントレプレナーシップ学環', facultyId: 'entre', departmentId: 'entre' }
];

// ---------- HTTP ----------

async function ensureDir(p) { await fs.mkdir(p, { recursive: true }); }

let cookie = '';

async function getText(url, cacheName, options = {}) {
  const cachePath = path.join(CACHE, cacheName);
  if (USE_CACHE && fss.existsSync(cachePath)) return fs.readFile(cachePath, 'utf8');

  const res = await fetch(url, {
    ...options,
    headers: {
      'User-Agent': 'cannavi-harvester/1.0',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(options.headers || {})
    }
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);

  const setCookie = res.headers.getSetCookie?.() || [];
  if (setCookie.length) cookie = setCookie.map(c => c.split(';')[0]).join('; ');

  const text = await res.text();
  await ensureDir(path.dirname(cachePath));
  await fs.writeFile(cachePath, text, 'utf8');
  return text;
}

// ---------- HTML ----------

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

function htmlToText(html) {
  return String(html)
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|div|tr|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, m => ENTITIES[m.toLowerCase()] ?? m)
    .split('\n').map(l => l.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 検索結果の一覧から1科目ずつ取り出す */
function parseSearchResults(html) {
  const rows = [];
  // 行は <tr> … 開講期 / 曜日時限 / 開講学部等 / 科目名(詳細リンク) / 配当年次 / 教員名
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr;
  while ((tr = trRe.exec(html))) {
    const row = tr[1];
    const link = /href="(https:\/\/syllabus\.kyoto-su\.ac\.jp\/syllabus\/html\/\d+\/(\d+)\.html)"/.exec(row);
    if (!link) continue;

    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => htmlToText(m[1]));
    if (cells.length < 4) continue;

    rows.push({
      syllabusUrl: link[1],
      syllabusId: link[2],
      semesterText: cells[0] || '',
      scheduleText: cells[1] || '',
      facultyText: cells[2] || '',
      nameCell: cells[3] || '',
      gradeText: cells[4] || '',
      teacherText: cells[5] || ''
    });
  }
  return rows;
}

/** 個別シラバスを「項目名 → 本文」にする */
function parseSyllabus(html) {
  const out = {};
  const lines = htmlToText(html).split('\n');

  // 「授業概要／Course outline」のような見出し行で区切る
  const isHeading = l => /^[^\s].*／[A-Za-z]/.test(l) || /^(科目名|開講期|開講学部等|配当年次|単位数|教員名|ナンバリング|英語科目)$/.test(l.trim());

  let current = null;
  let buffer = [];
  const flush = () => {
    if (current && buffer.length) {
      const text = buffer.join('\n').replace(/^\s+|\s+$/g, '');
      if (text && !out[current]) out[current] = text;
    }
    buffer = [];
  };

  for (const line of lines) {
    if (isHeading(line)) {
      flush();
      current = line.split('／')[0].trim();
      continue;
    }
    if (current) buffer.push(line);
  }
  flush();
  return out;
}

function splitInstructors(text) {
  if (!text) return [];
  return text
    .split(/\n|・|,|、/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    // 教員名の欄には「※履修条件，配当年次等の詳細は…」という注記が続くので落とす
    .filter(s => s && !/^※/.test(s) && !/履修要項|履修条件/.test(s));
}

/**
 * 「１年次」→ [1] / 「1・2年次」→ [1,2]
 * 「２〜４年次」は「２年次から４年次まで履修できる」意味なので間の年次も含める。
 * （2026年度の公開データは単一年次のみだが、表記が変わっても取りこぼさないようにする）
 */
function parseGrades(text) {
  if (!text) return [];
  const half = text.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const out = new Set();
  for (const m of half.matchAll(/([1-9])\s*[〜～~]\s*([1-9])/g)) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    for (let g = Math.min(from, to); g <= Math.max(from, to); g++) out.add(g);
  }
  for (const m of half.matchAll(/\d/g)) out.add(Number(m[0]));
  return [...out].filter(n => n >= 1 && n <= 6).sort();
}

function parseCredits(text) {
  if (!text) return null;
  const half = text.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const m = /(\d+(?:\.\d+)?)\s*単位/.exec(half);
  return m ? Number(m[1]) : null;
}

/** 「月曜日 ２限」→ schedule */
function parseKsuSchedule(text) {
  if (!text) return [];
  const normalized = text
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/曜日/g, '')
    .replace(/時限/g, '限');
  return parseScheduleText(normalized);
}

// ---------- メイン ----------

async function main() {
  await ensureDir(CACHE);

  console.log('[1/4] 検索フォームを取得（セッションと action を得る）');
  const formHtml = await getText(SEARCH_TOP, 'form.html');
  const action = (/action="([^"]*)"/.exec(formHtml) || [])[1];
  if (!action) throw new Error('検索フォームの action が見つかりません');
  const searchUrl = 'https://syllabus.kyoto-su.ac.jp' + action;
  console.log('  action: ' + action.replace(/;jsessionid=.*/, ';jsessionid=…'));

  console.log('[2/4] 学部ごとに検索');
  const rowsByFaculty = new Map();
  for (const f of FACULTIES) {
    const body = new URLSearchParams({
      rishuuNendo: String(ACADEMIC_YEAR),
      kaikouGakubu: f.code,
      kamokuMei: '', numbering: '', kaikouki: '', haitouNenji: '',
      youbi: '', jigen: '', tanisu: '',
      kyouinMeiRadio: 'SHIMEI', kyouinMei: '', keyword: '',
      search: '検索'
    });
    const html = await getText(searchUrl, `search/${f.code}.html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: SEARCH_TOP },
      body
    });
    const rows = parseSearchResults(html);
    rowsByFaculty.set(f.code, rows);
    console.log(`  ${f.faculty.padEnd(24)} ${String(rows.length).padStart(4)} 件`);
  }

  console.log('[3/4] 個別シラバスを取得');
  const all = [];
  for (const f of FACULTIES) all.push(...rowsByFaculty.get(f.code).map(r => ({ ...r, meta: f })));

  // 同じシラバスIDは1回だけ取る
  const uniqueIds = [...new Set(all.map(r => r.syllabusId))];
  console.log(`  ユニークなシラバスID: ${uniqueIds.length} 件`);

  const detailById = new Map();
  const queue = [...uniqueIds];
  let done = 0;
  async function worker() {
    while (queue.length) {
      const id = queue.shift();
      if (!id) break;
      try {
        const html = await getText(SYLLABUS_BASE + id + '.html', `syllabus/${id}.html`);
        detailById.set(id, parseSyllabus(html));
      } catch {
        detailById.set(id, null);
      }
      done += 1;
      if (done % 200 === 0) console.log(`  ${done}/${uniqueIds.length}`);
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  console.log(`  完了 ${done} 件`);

  console.log('[4/4] 組み立てて書き出し');
  const byDepartment = new Map();
  const report = [];

  for (const f of FACULTIES) {
    const rows = rowsByFaculty.get(f.code);
    const courses = [];

    rows.forEach(r => {
      const d = detailById.get(r.syllabusId) || {};
      const schedule = parseKsuSchedule(r.scheduleText);
      const semesterLabel = (d['開講期'] || r.semesterText || '').trim() || null;
      const gradingRaw = d['評価方法'] || null;
      const grading = summarizeGrading(gradingRaw);

      // 科目名は「科目名 <クラス>」の形で出ることがある
      const nameMatch = /^(.*?)(?:\s*[<＜]([^>＞]*)[>＞])?$/.exec(r.nameCell.replace(/\n/g, ' ').trim());
      const courseName = (d['科目名'] || nameMatch[1] || '').trim();

      courses.push({
        universityId: 'kyotoSangyo',
        facultyId: f.facultyId,
        departmentId: f.departmentId,
        majorId: null,
        academicYear: ACADEMIC_YEAR,
        admissionYear: null,
        targetGrades: parseGrades(d['配当年次'] || r.gradeText),

        courseId: 'kyotoSangyo-' + r.syllabusId,
        syllabusId: r.syllabusId,
        courseCode: null,              // 公開されている一覧に時間割コードは無い
        courseName,
        classLabel: nameMatch[2] ? nameMatch[2].trim() : null,

        requiredType: f.scope === 'university_wide'
          ? (f.code === '002' ? 'qualification' : 'common')
          : 'unknown',                 // 必修区分は履修要項にあり、公開ページからは確認できない
        category: f.faculty,
        credits: parseCredits(d['単位数']),
        semester: semesterLabel,
        semesterCode: semesterLabel ? toSemesterCode(semesterLabel) : 'unknown',

        // 担当教員は検索結果の行にあるものを優先する。
        // シラバスの「教員名」は、その科目を担当する全教員をまとめて載せているため
        // （例: 入門セミナーは26クラスあり、シラバス側には25人が並ぶ）、
        // そのまま使うとどのクラスも同じ教員一覧になり、クラスを見分けられなくなる。
        // 検索結果は1行＝1クラスで、その行の担当教員が入っている（6,946行すべてにあり）。
        instructors: splitInstructors(r.teacherText || d['教員名']),

        schedule,
        scheduleStatus: schedule.length ? 'confirmed' : 'not_published',
        scheduleSourceUrl: schedule.length ? SOURCES.search : null,

        campus: null,
        classroom: null,

        courseObjective: d['授業の到達目標'] || '',
        courseDescription: d['授業概要'] || '',
        classPlan: d['授業内容・授業計画'] || '',
        gradingMethod: gradingRaw,
        grading_method_raw: gradingRaw,
        grading_method_summary: grading.summary,
        grading_no_exam: grading.noExam,
        notes: d['履修上の注意'] || '',
        textbook: d['教　材'] || d['教材'] || '',

        syllabusUrl: r.syllabusUrl,
        curriculumSourceUrl: SOURCES.search,
        requirementSourceUrl: null,
        verified: Boolean(detailById.get(r.syllabusId))
      });
    });

    byDepartment.set(f.departmentId, courses);
    report.push({
      faculty: f.faculty,
      departmentId: f.departmentId,
      total: courses.length,
      withSchedule: courses.filter(c => c.schedule.length).length,
      withCredits: courses.filter(c => c.credits != null).length,
      withGrading: courses.filter(c => c.grading_method_raw).length,
      withGradingSummary: courses.filter(c => c.grading_method_summary).length,
      withInstructors: courses.filter(c => c.instructors.length).length
    });
  }

  await writeOutputs(byDepartment, report);
  printReport(report);
}

async function writeOutputs(byDepartment, report) {
  const outDir = path.join(ROOT, 'js', 'curriculum', 'kyotoSangyo');
  await ensureDir(path.join(outDir, 'index'));
  await ensureDir(path.join(outDir, 'detail'));

  const banner = [
    '// ===== 自動生成ファイル - 直接編集しないでください =====',
    '// 生成コマンド: node tools/harvest-kyotosangyo.mjs',
    '// 出典: 京都産業大学 シラバス検索（' + ACADEMIC_YEAR + '年度）',
    '//   ' + SOURCES.search,
    '// 授業時間の出典: ' + SOURCES.classPeriods,
    ''
  ].join('\n');

  const manifest = [];
  for (const [departmentId, courses] of byDepartment) {
    const meta = FACULTIES.find(f => f.departmentId === departmentId);

    const index = courses.map(c => ({
      courseId: c.courseId, syllabusId: c.syllabusId,
      universityId: c.universityId, facultyId: c.facultyId, departmentId: c.departmentId, majorId: c.majorId,
      academicYear: c.academicYear, admissionYear: c.admissionYear, targetGrades: c.targetGrades,
      courseCode: c.courseCode, courseName: c.courseName, classLabel: c.classLabel,
      requiredType: c.requiredType, category: c.category, credits: c.credits,
      semester: c.semester, semesterCode: c.semesterCode,
      instructors: c.instructors, schedule: c.schedule, scheduleStatus: c.scheduleStatus,
      campus: c.campus, classroom: c.classroom,
      syllabusUrl: c.syllabusUrl, requirementSourceUrl: c.requirementSourceUrl, verified: c.verified
    }));

    const details = {};
    courses.forEach(c => {
      details[c.courseId] = {
        courseObjective: c.courseObjective,
        courseDescription: c.courseDescription,
        classPlan: c.classPlan,
        gradingMethod: c.gradingMethod,
        grading_method_raw: c.grading_method_raw,
        grading_method_summary: c.grading_method_summary,
        grading_no_exam: c.grading_no_exam,
        notes: c.notes,
        textbook: c.textbook,
        curriculumSourceUrl: c.curriculumSourceUrl,
        scheduleSourceUrl: c.scheduleSourceUrl,
        requirementSourceUrl: c.requirementSourceUrl
      };
    });

    await fs.writeFile(path.join(outDir, 'index', departmentId + '.js'),
      banner + '\nexport const courses = ' + JSON.stringify(index) + ';\n', 'utf8');
    await fs.writeFile(path.join(outDir, 'detail', departmentId + '.js'),
      banner + '\nexport const details = ' + JSON.stringify(details) + ';\n', 'utf8');

    manifest.push({
      departmentId,
      facultyId: meta.facultyId,
      faculty: meta.faculty,
      department: meta.faculty,
      scope: meta.scope || 'department',
      campus: null,
      years: 4,
      count: index.length
    });
  }

  await fs.writeFile(path.join(outDir, 'manifest.js'),
    banner + '\nexport const academicYear = ' + ACADEMIC_YEAR + ';\n' +
    'export const sources = ' + JSON.stringify(SOURCES, null, 2) + ';\n' +
    'export const departments = ' + JSON.stringify(manifest, null, 2) + ';\n', 'utf8');

  await fs.writeFile(path.join(ROOT, 'tools', 'harvest-kyotosangyo-report.json'),
    JSON.stringify({ generatedAt: new Date().toISOString().slice(0, 10), academicYear: ACADEMIC_YEAR, sources: SOURCES, report }, null, 2), 'utf8');
}

function printReport(report) {
  const pad = (s, n) => String(s).padEnd(n, ' ');
  const num = (s, n) => String(s).padStart(n, ' ');
  console.log('\n===== 取得結果の検証 =====');
  console.log(pad('開講学部等', 26) + num('総数', 6) + num('曜日時限', 9) + num('単位', 6) + num('評価方法', 9) + num('要約', 6) + num('教員', 6));
  report.forEach(r => {
    console.log(pad(r.faculty, 26) + num(r.total, 6) + num(r.withSchedule, 9) + num(r.withCredits, 6) +
      num(r.withGrading, 9) + num(r.withGradingSummary, 6) + num(r.withInstructors, 6));
  });
  const sum = k => report.reduce((a, r) => a + r[k], 0);
  console.log(pad('合計', 26) + num(sum('total'), 6) + num(sum('withSchedule'), 9) + num(sum('withCredits'), 6) +
    num(sum('withGrading'), 9) + num(sum('withGradingSummary'), 6) + num(sum('withInstructors'), 6));
}

main().catch(err => { console.error(err); process.exit(1); });
