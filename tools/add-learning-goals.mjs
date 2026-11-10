// ===== シラバスの「到達目標」を detail ファイルに追記する =====
//
// 実行: node tools/add-learning-goals.mjs [--dry]
//
// 「将来の職業 → おすすめ科目」の判定は、シラバスの「到達目標」の原文だけを使う。
// そのため detail に learning_goals_raw を持たせる。
//
// 取得元は、各大学の公式シラバスを収集したときの HTML キャッシュ（.harvest-cache/）。
// 大学のサーバーに再アクセスはしない。キャッシュに無い科目は null のままにし、
// 推測で埋めることはしない。
//
// 3大学それぞれで HTML の構造が違うので、抽出規則も大学ごとに分けている。

import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DRY = process.argv.includes('--dry');

// ---------- HTML → テキスト ----------

const ENTITIES = {
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>',
  '&quot;': '"', '&#39;': "'", '&apos;': "'"
};

function htmlToText(html) {
  if (!html) return '';
  return html
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|li|tr)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z#0-9]+;/gi, m => (ENTITIES[m.toLowerCase()] ?? m))
    .replace(/\r/g, '')
    .replace(/[ \t　]+/g, ' ')
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- 大学ごとの抽出規則 ----------

/** 武庫川女子大学: <th>到達目標<br>Class Goal</th><td>…</td> */
function extractMukogawa(html) {
  const m = /到達目標\s*<br\s*\/?>\s*Class\s*Goal\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(html);
  return m ? htmlToText(m[1]) : '';
}

/** 関西大学: <p id="mokuhyo">…</p>（到達目標 / Course Objectives の本文） */
function extractKansai(html) {
  const m = /<p[^>]*\bid="mokuhyo"[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  return m ? htmlToText(m[1]) : '';
}

/** 関西大学: 時間割コード（detail のキーに使われている番号） */
function kansaiCourseCode(html) {
  const m = /<span[^>]*\bid="jikanwari"[^>]*>([\s\S]*?)<\/span>/i.exec(html);
  return m ? htmlToText(m[1]) : '';
}

/** 京都産業大学: 「授業の到達目標／Expected outcome」見出しの次の本文セル */
function extractKyotoSangyo(html) {
  const m = /授業の到達目標／Expected\s*outcome[\s\S]{0,400}?<span class="font_data line_height">([\s\S]*?)<\/span>/i.exec(html);
  return m ? htmlToText(m[1]) : '';
}

// ---------- detail ファイルの読み書き ----------

const MARKER = 'export const details =';

function readDetails(file) {
  const src = fss.readFileSync(file, 'utf8');
  const start = src.indexOf(MARKER);
  if (start < 0) throw new Error('details が見つかりません: ' + file);
  const open = src.indexOf('{', start);
  const end = src.lastIndexOf('};');
  if (open < 0 || end < 0) throw new Error('details の範囲が取れません: ' + file);
  return {
    header: src.slice(0, start),
    details: JSON.parse(src.slice(open, end + 1)),
    tail: src.slice(end + 2)
  };
}

function writeDetails(file, parts) {
  const out = parts.header + MARKER + ' ' + JSON.stringify(parts.details) + ';' + parts.tail;
  fss.writeFileSync(file, out, 'utf8');
}

// ---------- 大学ごとの設定 ----------

const UNIVERSITIES = [
  {
    id: 'mukogawa',
    name: '武庫川女子大学',
    detailDir: path.join(ROOT, 'js/curriculum/mukogawa/detail'),
    // detail キー: mukogawa-<シラバスID>, キャッシュ: .harvest-cache/detail/<シラバスID>.html
    cacheFor(key) {
      const id = key.replace(/^mukogawa-/, '');
      return path.join(ROOT, '.harvest-cache/detail', id + '.html');
    },
    extract: extractMukogawa
  },
  {
    id: 'kansai',
    name: '関西大学',
    detailDir: path.join(ROOT, 'js/curriculum/kansai/detail'),
    // detail キー: kansai-<時間割コード>。キャッシュのファイル名は ref 形式なので
    // キャッシュ側を全部読んで「時間割コード → 到達目標」の表を先に作る。
    buildIndex() {
      const dir = path.join(ROOT, '.harvest-cache/kansai/syllabus');
      const table = new Map();
      if (!fss.existsSync(dir)) return table;
      for (const name of fss.readdirSync(dir)) {
        if (!name.endsWith('.html')) continue;
        const html = fss.readFileSync(path.join(dir, name), 'utf8');
        const code = kansaiCourseCode(html);
        if (!code) continue;
        table.set('kansai-' + code, extractKansai(html));
      }
      return table;
    }
  },
  {
    id: 'kyotoSangyo',
    name: '京都産業大学',
    detailDir: path.join(ROOT, 'js/curriculum/kyotoSangyo/detail'),
    // detail キー: kyotoSangyo-<シラバスID>, キャッシュ: .harvest-cache/kyotosangyo/syllabus/<ID>.html
    cacheFor(key) {
      const id = key.replace(/^kyotoSangyo-/, '');
      return path.join(ROOT, '.harvest-cache/kyotosangyo/syllabus', id + '.html');
    },
    extract: extractKyotoSangyo
  }
];

// ---------- 実行 ----------

const report = [];

for (const uni of UNIVERSITIES) {
  if (!fss.existsSync(uni.detailDir)) {
    report.push({ 大学: uni.name, 状態: 'detail ディレクトリ無し' });
    continue;
  }

  const index = uni.buildIndex ? uni.buildIndex() : null;
  if (index) console.log(`[${uni.name}] キャッシュ索引 ${index.size} 件`);

  let total = 0, filled = 0, noCache = 0, empty = 0;

  for (const file of (await fs.readdir(uni.detailDir)).filter(f => f.endsWith('.js'))) {
    const full = path.join(uni.detailDir, file);
    const parts = readDetails(full);
    let changed = false;

    for (const [key, rec] of Object.entries(parts.details)) {
      total += 1;
      let text = '';

      if (index) {
        if (!index.has(key)) { noCache += 1; }
        else text = index.get(key) || '';
      } else {
        const cachePath = uni.cacheFor(key);
        if (!fss.existsSync(cachePath)) { noCache += 1; }
        else text = uni.extract(fss.readFileSync(cachePath, 'utf8'));
      }

      // 取れなかったものは null。推測で埋めない。
      const value = text || null;
      if (value) filled += 1; else if (!index || index.has(key)) empty += 1;

      if (rec.learning_goals_raw !== value) {
        rec.learning_goals_raw = value;
        changed = true;
      }
      // 関西大学は courseObjective に「授業種別/言語」が入ってしまっていたので、
      // 到達目標が取れた場合はそちらを正とする。
      if (uni.id === 'kansai' && value) {
        if (rec.courseObjective !== value) { rec.courseObjective = value; changed = true; }
      }
    }

    if (changed && !DRY) writeDetails(full, parts);
  }

  report.push({ 大学: uni.name, 科目数: total, 到達目標あり: filled, キャッシュ無し: noCache, 本文空: empty });
}

console.log('');
console.table(report);
if (DRY) console.log('(--dry: ファイルは書き換えていません)');
