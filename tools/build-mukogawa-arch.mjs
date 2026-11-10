#!/usr/bin/env node
/**
 * 武庫川女子大学 建築学部 建築学科 必修科目データ ビルダー
 *
 * 公式公開情報のみを使用する:
 *   SOURCE_A 履修便覧（2025年度入学生・建築学科）  … 必修判定の唯一の根拠
 *              tools/mukogawa-arch-2025-binran.json に転記済み
 *   SOURCE_B カリキュラムマップ（2025年度入学生・建築学科）… 科目番号・正式科目名・学年の照合
 *   SOURCE_C カリキュラムチャート（体系確認のみ。必修判定には使用しない）
 *   SOURCE_D 2026年度シラバス（建築学科）          … 授業詳細
 *   SOURCE_E 教務部「履修登録について」             … 参照リンク
 *
 * MUSES等のログインが必要なページは参照しない。
 *
 * 実行: node tools/build-mukogawa-arch.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchSyllabusEntries, parseCourseCode } from '../js/curriculum/normalize.js';
import { toSemesterCode, parseScheduleText, parseTermMark, countPeriods } from '../js/curriculum/schedule.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SOURCES = {
  A_binran_index: 'https://www.mukogawa-u.ac.jp/gakuin/syllabus/binran/binran-frame.htm',
  A_binran_pdf: 'https://www.mukogawa-u.ac.jp/gakuin/syllabus/binran/pdf/d_2025/d-2025_r08_01.pdf',
  B_curriculum_map: 'https://www.mukogawa-u.ac.jp/~kyoumuka/policytreemap/pdf/2025/pdf/university/map/u_kentiku_ken_map.pdf',
  C_curriculum_chart: 'https://www.mukogawa-u.ac.jp/~kyoumuka/policytreemap/pdf/2025/pdf/university/tree/u_kentiku_ken_tree.pdf',
  B_C_index: 'https://www.mukogawa-u.ac.jp/~kyoumuka/policytreemap/pdf/2025/index.html',
  D_syllabus_index: 'https://www.mukogawa-u.ac.jp/~kyoumuka/syllabus/2026/dai/kenchiku.htm',
  D_syllabus_js: 'https://www.mukogawa-u.ac.jp/~kyoumuka/syllabus/2026/dai/kenchiku.js',
  D_syllabus_detail_base: 'https://www.mukogawa-u.ac.jp/~kyoumuka/syllabus/2026/html/',
  E_registration: 'https://www.mukogawa-u.ac.jp/~kyoumuka/course/index.html'
};

const ACADEMIC_YEAR = 2026;

// カリキュラムマップ（SOURCE_B）から読み取った 科目番号下4桁 → 学年 の対照表。
// 履修便覧の科目番号付与ルール（数字①＝履修基準年次）との突合に使う。
const MAP_GRADES = {
  '1001': 1, '1002': 1, '1003': 1, '1004': 1, '2001': 2, '2002': 2, '1005': 1, '1006': 1,
  '1201': 1, '1202': 1, '2211': 2, '2212': 2, '3211': 3, '3212': 3, '4211': 4, '1203': 1,
  '1204': 1, '2201': 2, '2202': 2, '4212': 4, '1321': 1, '2321': 2, '2322': 2, '3321': 3,
  '3322': 3, '1323': 1, '1324': 1, '2323': 2, '2331': 2, '2332': 2, '2334': 2, '3332': 3,
  '3341': 3, '4341': 4, '2351': 2, '2352': 2, '4351': 4, '1361': 1, '3361': 3, '3362': 3,
  '3371': 3, '3373': 3, '3382': 3, '4381': 4, '1392': 1, '3391': 3, '2302': 2, '3302': 3,
  '4301': 4, '1401': 1, '1402': 1, '2401': 2, '2402': 2, '3401': 3, '3402': 3, '4401': 4,
  '2400': 2
};

const REQUIRED_TYPE_BY_MARK = { '必': 'required', '選必': 'required_elective', '': 'elective' };

// ---------- HTTP ----------
async function getText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'cannavi-syllabus-builder/1.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return await res.text();
}

// ---------- HTML パース ----------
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

/** シラバス詳細ページを「項目名 → 本文」の辞書にする */
function parseSyllabusDetail(html) {
  const out = {};
  const re = /<th[^>]*class="syllabus-prin"[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*class="syllabus-break-word"[^>]*>([\s\S]*?)<\/td>/gi;
  let m;
  while ((m = re.exec(html))) {
    const label = htmlToText(m[1]).split('\n')[0].trim();
    if (!label) continue;
    out[label] = htmlToText(m[2]);
  }
  return out;
}

/** 学科シラバス一覧の JS（kamoku_db[i]=",科目名,担当者,ID";）を配列にする */
function parseSyllabusIndex(js) {
  const entries = [];
  const re = /kamoku_db\[\d+\]\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(js))) {
    const parts = m[1].split(',');
    if (parts.length < 4) continue;
    const id = parts[3].trim();
    if (!/^\d+$/.test(id)) continue;
    entries.push({
      id,
      name: parts[1].trim(),
      teacherText: parts[2].trim(),
      url: SOURCES.D_syllabus_detail_base + id + '.html'
    });
  }
  return entries;
}

function splitInstructors(teacherText) {
  if (!teacherText) return [];
  return teacherText
    .replace(/　/g, ' ')
    .split(/[・,]/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// ---------- 整合性チェック ----------
function assertIntegrity(binran) {
  const req = binran.graduation_requirements;
  const sum = (division, mark) => binran.courses
    .filter(c => c.division === division && c.mark === mark)
    .reduce((a, c) => a + c.credits, 0);

  const checks = [
    ['基礎教育科目 必修単位', sum('基礎教育科目', '必'), req.kiso_required, '='],
    ['専門教育科目 必修単位', sum('専門教育科目', '必'), req.senmon_required, '='],
    ['専門教育科目 選択必修単位', sum('専門教育科目', '選必'), req.senmon_required_elective_min, '>=']
  ];

  const failed = [];
  for (const [label, actual, expected, op] of checks) {
    const ok = op === '=' ? actual === expected : actual >= expected;
    console.log('  ' + (ok ? 'OK ' : 'NG ') + label + ': ' + actual + ' (便覧の卒業要件 ' + op + ' ' + expected + ')');
    if (!ok) failed.push(label);
  }

  // 学年: 科目番号の付与ルール vs カリキュラムマップ
  let gradeMismatch = 0;
  for (const c of binran.courses) {
    const parsed = parseCourseCode(c.code);
    if (!parsed) { failed.push('科目番号を解釈できません: ' + c.code); continue; }
    const suffix = c.code.slice(-4);
    if (MAP_GRADES[suffix] !== undefined && MAP_GRADES[suffix] !== parsed.grade) {
      console.log('  NG  学年不一致 ' + c.code + ' ' + c.name + ': 番号規則=' + parsed.grade + ' / カリキュラムマップ=' + MAP_GRADES[suffix]);
      gradeMismatch++;
    }
  }
  console.log('  ' + (gradeMismatch === 0 ? 'OK ' : 'NG ') + '学年の突合（科目番号規則 vs カリキュラムマップ）: 不一致 ' + gradeMismatch + ' 件 / ' + binran.courses.length + ' 件');
  if (gradeMismatch > 0) failed.push('学年の突合');

  if (failed.length) {
    throw new Error('履修便覧データの整合性チェックに失敗しました: ' + failed.join(', '));
  }
}

// ---------- メイン ----------
async function main() {
  const binranPath = path.join(ROOT, 'tools', 'mukogawa-arch-2025-binran.json');
  const binran = JSON.parse(await fs.readFile(binranPath, 'utf8'));

  console.log('[1/4] 履修便覧データの整合性チェック');
  assertIntegrity(binran);

  console.log('[2/4] 2026年度シラバス一覧を取得');
  const indexJs = await getText(SOURCES.D_syllabus_js);
  const syllabusEntries = parseSyllabusIndex(indexJs);
  console.log('  シラバス掲載科目: ' + syllabusEntries.length + ' 件');

  console.log('[3/4] シラバス詳細を取得');
  const detailCache = new Map();
  const records = [];

  for (const c of binran.courses) {
    const parsed = parseCourseCode(c.code);
    const match = matchSyllabusEntries(c.name, syllabusEntries);

    const entries = [];
    for (const e of match.entries) {
      if (!detailCache.has(e.id)) {
        process.stdout.write('  ' + e.id + ' ' + e.name + '\n');
        detailCache.set(e.id, parseSyllabusDetail(await getText(e.url)));
      }
      const d = detailCache.get(e.id);

      // シラバスに曜日・時限の欄があればそこから自動取得する。
      // 2026年度の武庫川女子大学のシラバスには曜日・時限の欄が存在しないため、
      // 現状はどの科目も空配列（＝確定できない）になる。
      // 欄を持つ大学・年度ではそのまま自動取得される。
      const scheduleText = d['曜日・時限'] || d['曜日時限'] || d['開講曜日・時限'] || d['時間割'] || d['曜日'] || '';
      const parsedSchedule = parseScheduleText(scheduleText);

      entries.push({
        syllabus_id: e.id,
        syllabus_url: e.url,
        syllabus_course_name: e.name,
        instructors: splitInstructors(d['担当者名'] || e.teacherText),
        schedule: parsedSchedule,
        schedule_text: scheduleText,
        schedule_source_url: parsedSchedule.length ? e.url : null,
        classroom: d['教室'] || d['講義室'] || '',
        campus: d['開講キャンパス'] || d['キャンパス'] || '',
        credits_in_syllabus: d['単位'] && /^\d+$/.test(d['単位']) ? Number(d['単位']) : null,
        course_objective: d['科目目的'] || '',
        class_goal: d['到達目標'] || '',
        class_overview: d['授業内容'] || '',
        class_plan: d['授業計画'] || '',
        class_method: d['授業方法'] || '',
        preparation: d['準備学習（予習・復習等）'] || '',
        grading_method: d['評価方法'] || '',
        feedback: d['課題(試験やレポート等)に対するフィードバックの方法'] || '',
        textbook: d['教科書'] || '',
        reference_books: d['参考書'] || '',
        notes: d['受講上の注意'] || '',
        active_learning: d['アクティブ・ラーニングの形態'] || '',
        practical_experience: d['実務経験の有無（本科目と関連のある実務）'] || ''
      });
    }

    const primary = entries[0] || null;
    const warnings = [];
    if (!primary) warnings.push('2026年度シラバスに一致する科目が見つかりませんでした');
    if (primary && primary.credits_in_syllabus != null && primary.credits_in_syllabus !== c.credits) {
      warnings.push('単位数が履修便覧(' + c.credits + ')とシラバス(' + primary.credits_in_syllabus + ')で異なります。履修便覧を優先します。');
    }
    if (c.note) warnings.push(c.note);

    const instructors = [...new Set(entries.flatMap(e => e.instructors))];

    // 履修便覧の開講形態マーク（○◎⑤⑥）から週コマ数を取り出す。
    // どの曜日・時限かまでは便覧に書かれていないので、コマ数だけ。
    const termMark = parseTermMark(c.termMark);

    // クラスが1つだけで、そのクラスの曜日・時限が公式に取れていれば自動確定。
    // 複数クラスがある場合は、所属だけでは一意に決められないので確定しない。
    const uniqueClass = entries.length === 1 ? entries[0] : null;
    const autoSchedule = uniqueClass && uniqueClass.schedule.length ? uniqueClass.schedule : [];

    let scheduleStatus;
    if (autoSchedule.length) scheduleStatus = 'confirmed';
    else if (entries.length > 1) scheduleStatus = 'multiple_classes';
    else scheduleStatus = 'not_published';

    records.push({
      university: binran.university,
      faculty: binran.faculty,
      department: binran.department,
      curriculum_entry_year: binran.entry_year,
      academic_year: ACADEMIC_YEAR,
      grade: parsed.grade,
      course_code: c.code,
      course_name: c.name,
      required_type: REQUIRED_TYPE_BY_MARK[c.mark] ?? 'unknown',
      semester: parsed.semester,
      semester_code: toSemesterCode(parsed.semester),
      credits: c.credits,
      instructors,

      // --- 開講曜日・時限（1科目が複数時限・週複数回に対応する構造） ---
      // schedule: [{ dayOfWeek, day, periods: [1, 2] }, ...]
      // 空配列 = 公式情報から確定できない（推測では埋めない）
      schedule: autoSchedule,
      schedule_status: scheduleStatus,
      schedule_source_url: uniqueClass ? uniqueClass.schedule_source_url : null,
      weekly_periods: termMark ? termMark.weeklyPeriods : null,
      period_pattern: termMark ? termMark.pattern : null,
      period_pattern_label: termMark ? termMark.label : '',
      term_mark: c.termMark || '',
      campus: (uniqueClass && uniqueClass.campus) || binran.campus || '',
      campus_source_url: binran.campus_source_url || '',
      classroom: (uniqueClass && uniqueClass.classroom) || '',
      class_count: entries.length,

      course_objective: primary ? primary.course_objective : '',
      class_plan_summary: primary ? primary.class_overview : '',
      grading_method: primary ? primary.grading_method : '',
      notes: primary ? primary.notes : '',
      syllabus_url: primary ? primary.syllabus_url : '',
      requirement_source_url: binran.source_url,
      verified: Boolean(match.verified && primary),

      // --- 補助情報（表示・検証用。仕様のコア項目は上記） ---
      course_division: c.division,
      course_form: c.form,
      course_form_label: binran.course_form_legend[c.form] || '',
      requirement_mark: c.mark,
      requirement_mark_label: binran.required_legend[c.mark] ?? '不明',
      grade_source: 'course_code_rule+curriculum_map',
      semester_source: 'course_code_rule',
      weekly_periods_source: 'binran_term_mark',
      match_method: match.method,
      match_confidence: match.confidence,
      syllabus_entries: entries,
      warnings
    });
  }

  const byStatus = records.reduce((a, r) => { a[r.schedule_status] = (a[r.schedule_status] || 0) + 1; return a; }, {});
  console.log('  曜日・時限: ' + JSON.stringify(byStatus));
  const weeklySum = records.filter(r => r.required_type === 'required')
    .reduce((a, r) => a + (r.weekly_periods || 0), 0);
  console.log('  必修の週コマ数合計（便覧の開講形態マーク由来）: ' + weeklySum);

  const verifiedRequired = records.filter(r => r.required_type === 'required' && r.verified);
  const unverified = records.filter(r => !r.verified);
  console.log('  必修 かつ verified: ' + verifiedRequired.length + ' 件 / 全 ' + records.length + ' 件');
  if (unverified.length) {
    console.log('  未照合（verified=false、必修一覧には表示しません）:');
    unverified.forEach(r => console.log('    ' + r.course_code + ' ' + r.course_name + ' (' + r.match_method + ')'));
  }

  console.log('[4/4] データファイルを書き出し');
  const dataset = {
    id: 'mukogawa-arch-2025',
    university: binran.university,
    faculty: binran.faculty,
    department: binran.department,
    curriculum_entry_year: binran.entry_year,
    academic_year: ACADEMIC_YEAR,
    generated_at: new Date().toISOString().slice(0, 10),
    sources: SOURCES,
    graduation_requirements: binran.graduation_requirements,
    legend: {
      required_type: {
        required: '必修',
        required_elective: '選択必修',
        elective: '選択',
        unknown: '不明'
      }
    },
    courses: records
  };

  const outPath = path.join(ROOT, 'js', 'curriculum', 'mukogawa-arch-2025.js');
  const banner = [
    '// ===== 自動生成ファイル - 直接編集しないでください =====',
    '// 生成コマンド: node tools/build-mukogawa-arch.mjs',
    '// 必修判定の根拠: ' + binran.source_url,
    '//   （2025年度入学生用 履修便覧 / 建築学部 建築学科「科目必修欄」）',
    '// 授業詳細の出典: ' + SOURCES.D_syllabus_index + '（2026年度シラバス）',
    '// カリキュラムマップ（科目番号・正式科目名・学年の照合）: ' + SOURCES.B_curriculum_map,
    ''
  ].join('\n');
  await fs.writeFile(outPath, banner + '\nexport const mukogawaArch2025 = ' + JSON.stringify(dataset, null, 2) + ';\n', 'utf8');
  console.log('  → ' + path.relative(ROOT, outPath));
}

main().catch(err => { console.error(err); process.exit(1); });
