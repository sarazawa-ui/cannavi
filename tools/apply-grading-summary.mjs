#!/usr/bin/env node
/**
 * 取り込み済みの授業データに、成績評価の簡略表示を書き込む。
 *
 *   grading_method_raw     … 公式シラバスの原文（そのまま）
 *   grading_method_summary … 例「試験80%・平常点20%」
 *   grading_no_exam        … 「定期試験を行わない」と書かれている科目か
 *
 * 簡略はここ（取り込み時）で1回だけ行い、画面では保存済みの値を表示する。
 * 実行: node tools/apply-grading-summary.mjs
 */

import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarizeGrading } from '../js/curriculum/grading-summary.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TARGETS = [
  { university: '武庫川女子大学', dir: path.join(ROOT, 'js', 'curriculum', 'mukogawa', 'detail') },
  { university: '関西大学', dir: path.join(ROOT, 'js', 'curriculum', 'kansai', 'detail') },
  { university: '京都産業大学', dir: path.join(ROOT, 'js', 'curriculum', 'kyotoSangyo', 'detail') }
];

function bannerOf(source) {
  const end = source.indexOf('\nexport const');
  return end === -1 ? '' : source.slice(0, end + 1);
}

async function main() {
  const stats = { total: 0, withRaw: 0, weighted: 0, keywords: 0, truncated: 0, none: 0, noExam: 0 };

  for (const target of TARGETS) {
    if (!fss.existsSync(target.dir)) {
      console.log(`${target.university}: ${path.relative(ROOT, target.dir)} が無いので飛ばします`);
      continue;
    }

    for (const file of (await fs.readdir(target.dir)).filter(f => f.endsWith('.js'))) {
      const full = path.join(target.dir, file);
      const source = await fs.readFile(full, 'utf8');
      const mod = await import('file://' + full.replace(/\\/g, '/') + '?v=' + Date.now());
      const details = mod.details;

      for (const entry of Object.values(details)) {
        stats.total += 1;
        const raw = entry.gradingMethod || null;
        const result = summarizeGrading(raw);

        entry.grading_method_raw = raw;
        entry.grading_method_summary = result.summary;
        entry.grading_no_exam = result.noExam;

        if (raw) stats.withRaw += 1;
        stats[result.mode] = (stats[result.mode] || 0) + 1;
        if (result.noExam) stats.noExam += 1;
      }

      await fs.writeFile(
        full,
        bannerOf(source) + '\nexport const details = ' + JSON.stringify(details) + ';\n',
        'utf8'
      );
      process.stdout.write('.');
    }
  }

  console.log('\n\n===== 成績評価の簡略 =====');
  console.log('科目数               : ' + stats.total);
  console.log('評価方法の原文あり    : ' + stats.withRaw);
  console.log('  項目＋配点で表示    : ' + (stats.weighted || 0));
  console.log('  項目名のみで表示    : ' + (stats.keywords || 0));
  console.log('  原文を60字で切り詰め : ' + (stats.truncated || 0));
  console.log('  フォールバック表示   : ' + (stats.none || 0));
  console.log('定期試験なしと判定     : ' + stats.noExam);
}

main().catch(err => { console.error(err); process.exit(1); });
