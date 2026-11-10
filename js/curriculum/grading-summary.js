// 公式シラバスの「評価方法」原文を、ルールベースで短く整形する（v2）。
// AIによる要約・推測は使わない。原文に書かれている項目名と数字だけを機械的に取り出す。
//
// 表示例
//   期末試験60%、中間試験20%、出席20%                 → 試験80%・平常点20%
//   定期試験（筆記）80％　平常点20％                   → 試験80%・平常点20%
//   平常点(100点) 配点内訳:確認課題(10点×3回) …        → レポート50%・課題30%・平常点20%
//   定期試験は実施しない。レポート70%、授業参加30%      → 定期試験なし：レポート70%・平常点30%

// [表示名, 原文に出てくる語（長い語を先に）]
// 「試験」「平常点」はまとめる。それ以外はそのままの項目名で出す。
const ITEMS = [
  ["平常試験", ["平常試験"]],
  ["小テスト", ["小テスト", "確認テスト", "ミニテスト"]],
  ["レポート", ["レポート", "小論文", "論文"]],
  ["課題", ["確認課題", "提出課題", "課題提出", "課題", "提出物", "宿題"]],
  ["発表", ["プレゼンテーション", "プレゼン", "発表", "ディスカッション"]],
  ["実技", ["実技試験", "実技", "実習", "作品", "制作"]],
  ["試験", ["定期試験", "期末試験", "学期末試験", "最終試験", "中間試験", "筆記試験", "中間テスト", "期末テスト", "試験", "テスト"]],
  ["平常点", ["平常点", "授業への積極的参加度", "授業への参加度", "授業参加", "積極的参加", "授業態度", "受講態度", "出席点", "出席状況", "出席"]],
];

const toHalf = (s) =>
  s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[（]/g, "(").replace(/[）]/g, ")")
    .replace(/[％]/g, "%").replace(/[×✕]/g, "×")
    .replace(/[：]/g, ":").replace(/[、，]/g, "、");

// 「定期試験を行わない」系の記載
const NO_EXAM_RE = /(定期試験|期末試験|筆記試験|試験)\s*(?:は|を)?\s*(?:行わ(?:ない|ず|ありません)|実施し(?:ない|ません)|おこなわ(?:ない|ず)|課さ(?:ない|ず)|行いま?せん|実施せず|なし)/;

// 項目名の直後(最大12文字)にある配点。例: レポート(50点) / レポート 30% / 確認課題(10点×3回)
const NEGATION_RE = /^(?:は|を)?\s*(?:行わ|実施しな|おこなわ|課さ|課しな|行いま?せん|なし|無し|実施せず)/;
const WEIGHT_RE = /^[^0-9]{0,12}?(\d+(?:\.\d+)?)\s*(点|%|割)(?:\s*×\s*(\d+)\s*回?)?/;

// 「平常点(100点) 平常点等配点内訳:…」の "平常点(100点)" は内訳の合計なので二重に数えない
const BREAKDOWN_RE = /(?:平常点等)?配点内訳\s*:/;
const CONTAINER_RE = /[^。・\s]{0,8}\(?\s*\d+(?:\.\d+)?\s*(?:点|%)\s*\)?\s*$/;

/**
 * @returns {{summary: string|null, noExam: boolean, mode: 'weighted'|'keywords'|'truncated'|'none'}}
 */
export function summarizeGrading(rawText, { maxFallbackLength = 60 } = {}) {
  if (!rawText || !rawText.trim()) return { summary: null, noExam: false, mode: "none" };

  let text = toHalf(rawText).replace(/\s+/g, " ").trim();
  const noExam = NO_EXAM_RE.test(text);

  // 内訳がある場合、その直前にある合計（例「平常点(100点)」）を取り除く。
  // 「平常点(100点) 配点内訳:平常点等(100点) 配点内訳:…」のように入れ子になることがあるため繰り返す。
  for (let guard = 0; guard < 5; guard += 1) {
    const marker = BREAKDOWN_RE.exec(text);
    if (!marker) break;
    const head = text.slice(0, marker.index).replace(/\s+$/, "");
    const body = text.slice(marker.index + marker[0].length);
    text = (head.replace(CONTAINER_RE, " ") + " " + body).replace(/\s+/g, " ").trim();
  }

  // 項目と配点を取り出す
  const found = [];
  const used = new Array(text.length).fill(false);
  // 同じ数字を2つの項目に二重計上しないための印
  // 例「レポート・提出課題 20点」は2語に当たるが、20点は1つしかない
  const weightUsed = new Array(text.length).fill(false);

  // 「テスト40点（中間テスト20点、最終テスト20点）」のように、
  // 配点の直後の括弧はその内訳なので、中の項目を二重に数えない。
  const breakdownParen = /\d+(?:\.\d+)?\s*(?:点|%)\s*[(（]([^)）]*)[)）]/g;
  let bp;
  while ((bp = breakdownParen.exec(text))) {
    if (!/\d/.test(bp[1])) continue;              // 数字が無い注記は対象外
    const start = bp.index + bp[0].indexOf(bp[1]);
    for (let k = start; k < start + bp[1].length; k++) used[k] = true;
  }

  for (const [label, words] of ITEMS) {
    for (const w of words) {
      let from = 0;
      for (;;) {
        const i = text.indexOf(w, from);
        if (i === -1) break;
        from = i + w.length;
        if (used.slice(i, i + w.length).some(Boolean)) continue;
        for (let k = i; k < i + w.length; k++) used[k] = true;
        // 「定期試験を行わず」のように否定されている項目は評価項目に含めない
        if (NEGATION_RE.test(text.slice(i + w.length, i + w.length + 12))) continue;

        const rest = text.slice(i + w.length);
        const m = rest.match(WEIGHT_RE);
        let weight = null, unit = null;
        // 「60点以上を合格とする」のような合格ラインは配点ではない
        const isThreshold = m && /^\s*(?:以上|以下|未満|を超|超え|満点)/.test(rest.slice(m[0].length));
        if (m && !isThreshold) {
          const start = i + w.length + m.index;
          const end = start + m[0].length;
          if (!weightUsed.slice(start, end).some(Boolean)) {
            for (let k = start; k < end; k++) weightUsed[k] = true;
            weight = parseFloat(m[1]) * (m[3] ? parseInt(m[3], 10) : 1);
            unit = m[2] === "割" ? "%" : m[2];
            if (m[2] === "割") weight *= 10;
          }
        }
        found.push({ label, weight, unit, pos: i });
      }
    }
  }

  // 同じ項目名にまとまる配点は足す（例: 期末試験60 + 中間試験20 = 試験80）。
  // ただし同じ項目に同じ数字が複数回出てくる場合は、原文での言い直し
  //（例「レポート(70点)…レポート(70点)は1回の点数とする」）とみなして1回だけ数える。
  const merged = new Map();
  const seenWeights = new Map();
  for (const it of found) {
    const cur = merged.get(it.label) ?? { label: it.label, weight: null, unit: it.unit, pos: it.pos };
    if (it.weight !== null) {
      if (!seenWeights.has(it.label)) seenWeights.set(it.label, new Set());
      const seen = seenWeights.get(it.label);
      if (!seen.has(it.weight)) {
        seen.add(it.weight);
        cur.weight = (cur.weight ?? 0) + it.weight;
        if (it.unit) cur.unit = it.unit;
      }
    }
    cur.pos = Math.min(cur.pos, it.pos);
    merged.set(it.label, cur);
  }

  // ITEMS に出てくる順（表示順）で並べる
  const order = ITEMS.map(([label]) => label);
  const list = [...merged.values()].sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  const weighted = list.filter((x) => x.weight !== null);

  const prefix = noExam ? "定期試験なし：" : "";

  // 配点が取れた → 合計が100なら%、そうでなければ原文の単位で出す
  if (weighted.length >= 1) {
    const total = weighted.reduce((a, b) => a + b.weight, 0);
    const asPercent = Math.abs(total - 100) < 0.5;
    const parts = [...weighted]
      .sort((a, b) => b.weight - a.weight)
      .map((x) => `${x.label}${x.weight}${asPercent ? "%" : x.unit === "%" ? "%" : "点"}`);
    return { summary: prefix + parts.join("・"), noExam, mode: "weighted" };
  }

  // 配点は無いが項目名が取れた → 項目名だけ並べる（配点は作らない）
  if (list.length >= 1) {
    return { summary: prefix + `${list.map((x) => x.label).join("・")}で評価`, noExam, mode: "keywords" };
  }

  // 「定期試験を行わない」とだけ書かれ、代わりの評価方法が原文に無い場合はフォールバックへ
  if (noExam) return { summary: null, noExam, mode: "none" };

  // どれも取れない → 原文の先頭を書き換えずに切り詰める
  const cut = text.length > maxFallbackLength ? text.slice(0, maxFallbackLength) + "…" : text;
  return { summary: cut, noExam, mode: "truncated" };
}
