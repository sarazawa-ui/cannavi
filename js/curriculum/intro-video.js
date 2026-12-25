// 授業の紹介動画。
//
// 大学は科目ごとの紹介動画を公開していないため、ここで割り当てているのは
// デモ用に用意したサンプル動画。どの科目にどれを出すかは科目コードから
// 機械的に決めているので、同じ科目にはいつも同じ動画が出る。
//
// 公式の動画が手に入ったら、ここを差し替えるのではなく、各科目のデータに
// videoUrl を持たせてそちらを優先させること。

export const INTRO_VIDEOS = [
  { url: 'videos/lecture-01.mp4', orientation: 'landscape' },
  { url: 'videos/lecture-02.mp4', orientation: 'portrait' }
];

// これはサンプルであって、その科目の公式動画ではない
export const INTRO_VIDEO_IS_SAMPLE = true;

// 文字列から安定した数値を作る（FNV-1a）
function hashKey(key) {
  let h = 0x811c9dc5;
  const s = String(key ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** 科目コードなどのキーから、その科目に出す紹介動画を1つ選ぶ */
export function introVideoFor(key) {
  return INTRO_VIDEOS[hashKey(key) % INTRO_VIDEOS.length];
}
