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
const WEIGHT_RE = /^[^0-9。．【】]{0,12}?(\d+(?:\.\d+)?)\s*(点|%|割)(?:\s*×\s*(\d+)\s*回?)?/;

// 「平常点(100点) 平常点等配点内訳:…」の "平常点(100点)" は内訳の合計なので二重に数えない
const BREAKDOWN_RE = /(?:平常点等)?配点内訳\s*:/;
const CONTAINER_RE = /[^。・\s]{0,8}\(?\s*\d+(?:\.\d+)?\s*(?:点|%)\s*\)?\s*$/;

// ===== 原文から「項目名＋配点」を直接読み取る =====
// 上の ITEMS は決まった語しか拾えないため、「授業貢献度」「ミニッツペーパー」
// 「取組姿勢」のような呼び名だと配点ごと落ちて合計が100%に届かない。
// そこで原文に出てくる配点の一つ一つについて、その直前の語を項目名として読む。
// 名前を考えて付けるのではなく、原文に書かれている語をそのまま使う。

// 配点そのもの。例: 40% / 25点
const WEIGHT_TOKEN_RE = /(\d+(?:\.\d+)?)\s*(%|点)/g;
// 配点ではない数字（合格ライン）
const THRESHOLD_AFTER_RE = /^\s*(?:以上|以下|未満|を超|超え|満点|の得点|得点|を取得|を下回|に満た|に達)/;
const PASS_LINE_RE = /^.{0,24}?(?:合格(?:最低)?基準|合格点|を合格|合格とする|単位を認定)/;
// 配点の直前にあって、項目名の一部ではない文字
const CONNECTOR_RE = /[:(=\s]/;
// ここまで来たら項目名の切れ目
const BOUNDARY_RE = /[、。．;|\/※%\n【】]/;
const LEAD_NOISE_RE = /^(?:[①-⑳❶-❿]|[・\-*＊•●◆○◎■□▲△]|および|及び|ならびに|並びに|かつ|と|その|また)+/;
const TAIL_NOISE_RE = /(?:[のはがをにでと]|について|により|による)$/;
const LABEL_MAX = 10;        // 日本語の項目名
const LABEL_MAX_LATIN = 20;  // 英語の項目名（単語の切れ目で切る）
const LOOKBACK_MAX = 48;
// それだけでは何の項目か分からない語
const GENERIC_LABEL_RE = /^(?:成績|評価|割合|内訳|合計|配点|得点|点|計|分)$/;

// 「ワークシート3」のように項目名が数字で終わるときは、配点との間を空ける
function renderPart(label, weight, unit) {
  // 数字で終わる項目名や英語の項目名は、配点とくっつくと読めないので空ける
  const gap = /[0-9]$/.test(label) || /[A-Za-z…]$/.test(label) ? " " : "";
  return label + gap + weight + unit;
}

// 配点 numStart の直前にある項目名を読む
function labelBefore(text, numStart) {
  let i = numStart - 1;
  while (i >= 0 && CONNECTOR_RE.test(text[i])) i -= 1;

  // 「授業貢献度(発言の回数と質)(20%)」のように補足の括弧が挟まるときは括弧ごと飛ばす。
  // 「到達度の確認(筆記試験)の成績(85%)」のように、読めた語が「成績」だけで
  // 中身が分からないときは、さらに外側へ読み進める。
  let fallback = "";
  for (let round = 0; round < 3; round += 1) {
    while (i >= 0 && text[i] === ")") {
      let depth = 0;
      while (i >= 0) {
        if (text[i] === ")") depth += 1;
        else if (text[i] === "(") {
          depth -= 1;
          if (depth === 0) { i -= 1; break; }
        }
        i -= 1;
      }
      while (i >= 0 && CONNECTOR_RE.test(text[i])) i -= 1;
    }

    const chars = [];
    while (i >= 0 && chars.length < LOOKBACK_MAX) {
      const c = text[i];
      if (BOUNDARY_RE.test(c) || c === ")" || c === "(") break;
      if (c === "点" && i > 0 && /[0-9]/.test(text[i - 1])) break;   // 直前の配点に食い込まない
      chars.push(c);
      i -= 1;
    }

    const piece = cleanLabel(chars.reverse().join(""));
    if (piece && !GENERIC_LABEL_RE.test(piece)) return piece;
    if (piece) fallback = piece;
    if (i < 0 || text[i] !== ")") break;
  }
  return fallback;
}

// 「50%：発表」のように配点が先に書かれている形
function labelAfter(text, numEnd) {
  let i = numEnd;
  while (i < text.length && CONNECTOR_RE.test(text[i])) i += 1;
  const chars = [];
  while (i < text.length && chars.length < LOOKBACK_MAX) {
    const c = text[i];
    if (BOUNDARY_RE.test(c) || c === "(" || c === ")") break;
    chars.push(c);
    i += 1;
  }
  return cleanLabel(chars.join(""));
}

// 「定期試験(論述形式の筆記試験、60%)」のように配点が括弧の中にあるとき、
// 項目名はその括弧の手前にある。囲んでいる「(」を探して、そこから読み直す。
function labelBeforeEnclosingParen(text, numStart) {
  let depth = 0;
  for (let i = numStart - 1; i >= 0; i -= 1) {
    if (text[i] === ")") depth += 1;
    else if (text[i] === "(") {
      if (depth === 0) return labelBefore(text, i);
      depth -= 1;
    } else if (BOUNDARY_RE.test(text[i]) && text[i] !== "、") return "";
  }
  return "";
}

function cleanLabel(s) {
  let t = s.replace(/\s+/g, " ").replace(/^[\s:=(]+|[\s:=(]+$/g, "");
  t = t.replace(LEAD_NOISE_RE, "").replace(/^[のをにでとがはもや、]+/, "").replace(TAIL_NOISE_RE, "");
  t = t.replace(/[\s\-—―=~～:：]+$/, "");   // 「対面授業 ---」のような区切り記号を落とす
  return t.trim();
}

// 項目名が ITEMS の語を含むなら、そちらの短い表示名にそろえる
function canonicalLabel(label) {
  for (const [name, words] of ITEMS) {
    for (const w of words) if (label.includes(w)) return name;
  }
  return shortenLabel(label);
}

// 長い項目名を切り詰める。英語は単語の切れ目で切る。
function shortenLabel(label) {
  const latin = /^[\x20-\x7E]+$/.test(label);
  const max = latin ? LABEL_MAX_LATIN : LABEL_MAX;
  if (label.length <= max) return label;
  if (!latin) return label.slice(0, max) + "…";
  const cut = label.slice(0, max);
  if (label[max] === " ") return cut + "…";   // ちょうど単語の切れ目
  const sp = cut.lastIndexOf(" ");
  return (sp > 4 ? cut.slice(0, sp) : cut) + "…";
}

// 1つの文章から「項目名＋配点」の組をすべて読む。読めない配点が1つでもあれば諦める。
function readWeightedPhrases(section) {
  const out = [];
  WEIGHT_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = WEIGHT_TOKEN_RE.exec(section))) {
    const after = section.slice(m.index + m[0].length);
    if (THRESHOLD_AFTER_RE.test(after) || PASS_LINE_RE.test(after)) continue;

    const numEnd = m.index + m[0].length;
    const numberFirst = /^\s*[:=]/.test(section.slice(numEnd));
    const label = numberFirst
      ? labelAfter(section, numEnd) || labelBefore(section, m.index)
      : labelBefore(section, m.index) || labelBeforeEnclosingParen(section, m.index);
    if (label && GENERIC_LABEL_RE.test(label)) {
      const outer = labelBeforeEnclosingParen(section, m.index);
      if (outer && !GENERIC_LABEL_RE.test(outer)) {
        out.push({ label: canonicalLabel(outer), weight: parseFloat(m[1]), unit: m[2] });
        continue;
      }
    }
    if (!label) return null;
    out.push({ label: canonicalLabel(label), weight: parseFloat(m[1]), unit: m[2] });
  }
  return out.length ? out : null;
}

// 合計がちょうど100になったときだけ採用する。
// 100になるということは、原文の内訳を取りこぼしも二重計上もなく読めたということ。
function rescueFromRaw(text) {
  // 関西大学の「【基準・評価】」側には観点別の割合（50/30/20など）が書かれていて
  // 配点ではないため、まず「【方法】」側だけで試す。
  const sections = [];
  const marker = text.indexOf("【基準・評価】");
  if (marker > 0) sections.push(text.slice(0, marker));
  sections.push(text);

  for (const section of sections) {
    const phrases = readWeightedPhrases(section);
    if (!phrases) continue;

    const merged = new Map();
    for (const p of phrases) {
      const cur = merged.get(p.label) ?? { label: p.label, weight: 0 };
      cur.weight += p.weight;
      merged.set(p.label, cur);
    }
    const list = [...merged.values()];
    const total = list.reduce((a, b) => a + b.weight, 0);
    if (Math.abs(total - 100) >= 0.5) continue;
    if (list.length > 6) continue;

    return list
      .sort((a, b) => b.weight - a.weight)
      .map((x) => renderPart(x.label, x.weight, "%"))
      .join("・");
  }
  return null;
}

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
        // 「60点以上を合格とする」「50%の得点をした者を合格最低基準とする」のような
        // 合格ラインは配点ではない。数字のあとの言い回しと、近くに「合格」があるかで見分ける。
        const after = m ? rest.slice(m[0].length) : "";
        const isThreshold = m && (
          /^\s*(?:以上|以下|未満|を超|超え|満点|の得点|得点|を取得|を下回|に満た|に達)/.test(after) ||
          /^.{0,24}?(?:合格(?:最低)?基準|合格点|を合格|合格とする|単位を認定)/.test(after)
        );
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

  // 項目名だけを並べる表示。長くなりすぎないよう4項目までにし、残りは「ほか」とする。
  const KEYWORD_LIMIT = 4;
  const keywordSummary = () => {
    const labels = list.map((x) => x.label);
    const head = labels.slice(0, KEYWORD_LIMIT).join("・");
    const tail = labels.length > KEYWORD_LIMIT ? " ほか" : "";
    return prefix + head + tail + "で評価";
  };

  // 配点が取れた → 合計が100なら%、そうでなければ原文の単位で出す
  const total = weighted.reduce((a, b) => a + b.weight, 0);
  const percentOnly = weighted.length >= 1 && weighted.every((x) => x.unit === "%");
  const balanced = weighted.length >= 1 && Math.abs(total - 100) < 0.5;

  // まず原文から項目名と配点を読み直す。合計がちょうど100%になれば、
  // 取りこぼしも二重計上もなく読めたということなので、それを採用する。
  const rescued = rescueFromRaw(text);
  if (rescued) return { summary: prefix + rescued, noExam, mode: "weighted" };

  if (balanced) {
    const parts = [...weighted]
      .sort((a, b) => b.weight - a.weight)
      .map((x) => renderPart(x.label, x.weight, "%"));
    return { summary: prefix + parts.join("・"), noExam, mode: "weighted" };
  }

  if (weighted.length >= 1) {
    // %で書かれているのに合計が100%にならない＝内訳を出し切れていない。
    // 間違った内訳や欠けた内訳を出すより、項目名だけにして原文に譲る。
    if (percentOnly) return { summary: keywordSummary(), noExam, mode: "keywords" };

    // 「点」は100点満点とは限らないため、原文の単位のまま出す
    const parts = [...weighted]
      .sort((a, b) => b.weight - a.weight)
      .map((x) => renderPart(x.label, x.weight, "点"));
    return { summary: prefix + parts.join("・"), noExam, mode: "weighted" };
  }

  // 配点は無いが項目名が取れた → 項目名だけ並べる（配点は作らない）
  if (list.length >= 1) {
    return { summary: keywordSummary(), noExam, mode: "keywords" };
  }

  // 「定期試験を行わない」とだけ書かれ、代わりの評価方法が原文に無い場合はフォールバックへ
  if (noExam) return { summary: null, noExam, mode: "none" };

  // どれも取れない → 原文の先頭を書き換えずに切り詰める
  const cut = text.length > maxFallbackLength ? text.slice(0, maxFallbackLength) + "…" : text;
  return { summary: cut, noExam, mode: "truncated" };
}
