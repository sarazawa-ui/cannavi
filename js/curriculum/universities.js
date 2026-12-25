// ===== 大学 → 学部 → 学科 の階層 ＋ 大学別の授業時間 =====
//
// 他大学へ展開するときは、この配列に同じ形のオブジェクトを1つ足すだけでよい。
// 授業時間（classPeriods）は全国共通の値をハードコードせず、
// 必ずその大学の公式ページで確認した値と出典URLを持たせること。
//
// 年度について:
//   開講年度は各大学の manifest.js（ハーベスタが書き出す）を唯一の出どころにする。
//   ここにも画面にも年度を直書きしない。翌年度のシラバスを取り込めば
//   manifest.js の academicYear が変わり、入学年度の選択肢も在籍学年の計算も
//   自動で繰り上がる。

import { academicYear as mukogawaAcademicYear } from './mukogawa/manifest.js';
import {
  academicYear as kansaiAcademicYear,
  departments as kansaiManifestDepartments
} from './kansai/manifest.js';
import { academicYear as kyotoSangyoAcademicYear } from './kyotoSangyo/manifest.js';

// 専修・専攻・コース（学科の1つ下）。ハーベスタが大学の階層データから書き出した
// manifest.js を唯一の出どころにする。ここに名前を直書きしない。
const MAJORS = new Map();
for (const d of kansaiManifestDepartments) {
  if (d.majors && d.majors.length) {
    MAJORS.set('kansai|' + d.departmentId, {
      list: d.majors,
      // 科目表の中身がどの専修でも同じ場合は true（選んでも絞り込めない）
      shareCourses: Boolean(d.majorsShareCourses)
    });
  }
}

/**
 * University
 *   id, name, sourceUrl, days[], classPeriods[], faculties[]
 * Faculty
 *   id, universityId, name, departments[]
 * Department
 *   id, facultyId, name, curricula { 入学年度: データセットID }
 * ClassPeriod
 *   period, startTime, endTime, sourceUrl
 */
export const universities = [
  {
    id: 'mukogawa',
    name: '武庫川女子大学',
    academicYear: mukogawaAcademicYear,   // 取り込み済みシラバスの開講年度（manifest.js 由来）
    // 学部・学科の構成の出典（2026年度シラバス 学科選択ページ）
    sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/syllabus/2026/syl_2026.htm',

    // 授業が行われる曜日。土曜開講がある大学ではここに '土' を足す。
    days: ['月', '火', '水', '木', '金'],

    // 授業時間（公式）
    // 出典: 教務部「授業について > 授業時間」
    classPeriodSourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html',
    classPeriods: [
      { period: 1, startTime: '09:00', endTime: '10:30', sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html' },
      { period: 2, startTime: '10:45', endTime: '12:15', sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html' },
      { period: 3, startTime: '13:05', endTime: '14:35', sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html' },
      { period: 4, startTime: '14:50', endTime: '16:20', sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html' },
      { period: 5, startTime: '16:30', endTime: '18:00', sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html' },
      { period: 6, startTime: '18:10', endTime: '19:40', sourceUrl: 'https://www.mukogawa-u.ac.jp/~kyoumuka/class/index.html' }
    ],

    faculties: [
      {
        id: 'bungaku', name: '文学部', departments: [
          { id: 'nichibun', name: '日本語日本文学科', curricula: {} },
          { id: 'rekibun', name: '歴史文化学科', curricula: {} },
          { id: 'eigo-global', name: '英語グローバル学科', curricula: {} }
        ]
      },
      {
        id: 'kyoiku', name: '教育学部', departments: [
          { id: 'kyoiku', name: '教育学科', curricula: {} }
        ]
      },
      {
        id: 'shinri-fukushi', name: '心理・社会福祉学部', departments: [
          { id: 'shinri', name: '心理学科', curricula: {} },
          { id: 'fukushi', name: '社会福祉学科', curricula: {} }
        ]
      },
      {
        id: 'kenko-sports', name: '健康・スポーツ科学部', departments: [
          { id: 'kenko-sports', name: '健康・スポーツ科学科', curricula: {} },
          { id: 'sports-man', name: 'スポーツマネジメント学科', curricula: {} }
        ]
      },
      {
        id: 'seikatsu', name: '生活環境学部', departments: [
          { id: 'seikatsu', name: '生活環境学科', curricula: {} }
        ]
      },
      {
        id: 'shakai-joho', name: '社会情報学部', departments: [
          {
            id: 'shakai-joho', name: '社会情報学科', curricula: {},
            // 専攻の出典: 2026年度シラバス 学科選択ページ
            majors: [
              { id: 'joho-media', name: '情報メディア専攻' },
              { id: 'joho-science', name: '情報サイエンス専攻' }
            ]
          }
        ]
      },
      {
        id: 'shokumotsu', name: '食物栄養科学部', departments: [
          { id: 'shokuei', name: '食物栄養学科', curricula: {} },
          { id: 'shokuso', name: '食創造科学科', curricula: {} }
        ]
      },
      {
        id: 'kenchiku', name: '建築学部', departments: [
          // 必修データを持つ唯一の学科（2025年度入学生）
          { id: 'kenchiku', name: '建築学科', curricula: { 2025: 'mukogawa-arch-2025' } },
          { id: 'keikan', name: '景観建築学科', curricula: {} }
        ]
      },
      {
        id: 'ongaku', name: '音楽学部', departments: [
          { id: 'ensou', name: '演奏学科', curricula: {} },
          { id: 'ouyou', name: '応用音楽学科', curricula: {} }
        ]
      },
      {
        id: 'yakugaku', name: '薬学部', departments: [
          { id: 'yaku', name: '薬学科（6年制）', curricula: {} },
          { id: 'kenko-seimei', name: '健康生命薬科学科（4年制）', curricula: {} }
        ]
      },
      {
        id: 'kyosei', name: '環境共生学部', departments: [
          { id: 'kyosei', name: '環境共生学科', curricula: {} }
        ]
      },
      {
        id: 'kango', name: '看護学部', departments: [
          { id: 'kango', name: '看護学科', curricula: {} }
        ]
      },
      {
        id: 'keiei', name: '経営学部', departments: [
          { id: 'keiei', name: '経営学科', curricula: {} }
        ]
      }
    ]
  },

  {
    id: 'kansai',
    name: '関西大学',
    academicYear: kansaiAcademicYear,
    // 学部・学科の構成の出典（シラバス検索「カリキュラム検索」が公開している階層データ）
    //   https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/curri/CurriSearchJS.js
    // 2026年度・学部のみを掲載（大学院前期／後期は対象外）。
    sourceUrl: 'https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/curri/CurriSearchTop.html',

    // 出典: 教務ガイド KAN-CAN!「授業時間割」
    //   「授業は、原則として学期ごとに終了し、月曜日から土曜日の６日間にわたって行います。」
    days: ['月', '火', '水', '木', '金', '土'],
    classPeriodSourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html',
    classPeriods: [
      { period: 1, startTime: '09:00', endTime: '10:30', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' },
      { period: 2, startTime: '10:40', endTime: '12:10', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' },
      { period: 3, startTime: '13:00', endTime: '14:30', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' },
      { period: 4, startTime: '14:40', endTime: '16:10', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' },
      { period: 5, startTime: '16:20', endTime: '17:50', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' },
      { period: 6, startTime: '18:00', endTime: '19:30', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' },
      { period: 7, startTime: '19:40', endTime: '21:10', sourceUrl: 'https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html' }
    ],

    // 学部名・学科名は大学が公開している階層データの値をそのまま使っている。
    // 文学部の13専修のように学科の下にさらに専修・コースがあるが、
    // シラバスの科目は専修別に分かれていないため、学科までを選択肢にしている。
    // 複数学部に開講されている科目は「全学共通科目」として、どの学科でも読み込まれる。
    faculties: [
      {
        id: 'ho', name: '法学部', departments: [
          { id: 'hogaku-seijigaku', name: '法学政治学科', curricula: {} }
        ]
      },
      {
        id: 'bungaku', name: '文学部', departments: [
          { id: 'sogo-jinbun', name: '総合人文学科', curricula: {} }
        ]
      },
      {
        id: 'keizai', name: '経済学部', departments: [
          { id: 'keizai', name: '経済学科', curricula: {} }
        ]
      },
      {
        id: 'shogaku', name: '商学部', departments: [
          { id: 'shogaku', name: '商学科', curricula: {} }
        ]
      },
      {
        id: 'shakai', name: '社会学部', departments: [
          { id: 'shakai', name: '社会学科', curricula: {} }
        ]
      },
      {
        id: 'seisaku-sozo', name: '政策創造学部', departments: [
          { id: 'seisaku', name: '政策学科', curricula: {} },
          { id: 'kokusai-asia', name: '国際アジア学科', curricula: {} }
        ]
      },
      {
        id: 'gaikokugo', name: '外国語学部', departments: [
          { id: 'gaikokugo', name: '外国語学科', curricula: {} }
        ]
      },
      {
        id: 'ningen-kenko', name: '人間健康学部', departments: [
          { id: 'ningen-kenko', name: '人間健康学科', curricula: {} }
        ]
      },
      {
        id: 'sogo-joho', name: '総合情報学部', departments: [
          { id: 'sogo-joho', name: '総合情報学科', curricula: {} }
        ]
      },
      {
        id: 'business-ds', name: 'ビジネスデータサイエンス学部', departments: [
          { id: 'business-ds', name: 'ビジネスデータサイエンス学科', curricula: {} }
        ]
      },
      {
        id: 'shakai-anzen', name: '社会安全学部', departments: [
          { id: 'anzen-management', name: '安全マネジメント学科', curricula: {} }
        ]
      },
      {
        id: 'system-riko', name: 'システム理工学部', departments: [
          { id: 'sugaku', name: '数学科', curricula: {} },
          { id: 'butsuri', name: '物理・応用物理学科', curricula: {} },
          { id: 'kikai', name: '機械工学科', curricula: {} },
          { id: 'denki-denshi', name: '電気電子情報工学科', curricula: {} },
          { id: 'green-electronics', name: 'グリーンエレクトロニクス工学科', curricula: {} }
        ]
      },
      {
        id: 'kankyo-toshi', name: '環境都市工学部', departments: [
          { id: 'kenchiku', name: '建築学科', curricula: {} },
          { id: 'toshi-system', name: '都市システム工学科', curricula: {} },
          { id: 'energy-kankyo', name: 'エネルギー環境・化学工学科', curricula: {} }
        ]
      },
      {
        id: 'kagaku-seimei', name: '化学生命工学部', departments: [
          { id: 'kagaku-busshitsu', name: '化学・物質工学科', curricula: {} },
          { id: 'seimei-seibutsu', name: '生命・生物工学科', curricula: {} }
        ]
      },
      {
        id: 'kokusai-bu', name: '国際部', departments: [
          { id: 'ryugakusei-bekka', name: '留学生別科', curricula: {} }
        ]
      }
    ]
  },

  {
    id: 'kyotoSangyo',
    name: '京都産業大学',
    academicYear: kyotoSangyoAcademicYear,
    sourceUrl: 'https://syllabus.kyoto-su.ac.jp/syllabus_search/',

    days: ['月', '火', '水', '木', '金'],
    // 出典: 「授業・履修等について > 授業 > 1. 授業時間」
    classPeriodSourceUrl: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/',
    classPeriods: [
      { period: 1, startTime: '09:00', endTime: '10:30', sourceUrl: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/' },
      { period: 2, startTime: '10:45', endTime: '12:15', sourceUrl: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/' },
      { period: 3, startTime: '13:15', endTime: '14:45', sourceUrl: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/' },
      { period: 4, startTime: '15:00', endTime: '16:30', sourceUrl: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/' },
      { period: 5, startTime: '16:45', endTime: '18:15', sourceUrl: 'https://www.kyoto-su.ac.jp/support/lesson/jugyo/' }
    ],

    // 学科名は大学の公式サイト（学部一覧および各学部ページ）で確認した2026年度の構成。
    //   https://www.kyoto-su.ac.jp/faculty/
    // ただし京都産業大学のシラバスは「開講学部等」の単位でしか公開されておらず
    // （検索フォームに学科の欄が無い）、授業を学科に割り当てる公式の手がかりが無い。
    // そのため dataDepartmentId で学部の授業データを共有し、
    // 同じ学部の学科はどれを選んでも同じ授業一覧になる。画面にもその旨を出す。
    //
    // 2026年度に開講科目が無い学部（工学部・コンピュータ理工学部・総合生命科学部）は、
    // 改組で科目が移っているため選択肢に出さない。
    //
    // 注意: 文化学部の3学科は2026年4月開設。2025年度以前に入学した学生の旧学科名
    // （国際文化学科など）は公式ページで対応を確認できなかったため載せていない。
    // 生命科学部の産業生命科学科は2027年4月に環境生命科学科へ変わる（2026年度は現名称）。
    departmentNote: '京都産業大学のシラバスは学部単位で公開されているため、同じ学部の学科はどれを選んでも同じ授業が表示されます。',
    faculties: [
      { id: 'keizai', name: '経済学部', departments: [
        { id: 'ksu-keizai', name: '経済学科', dataDepartmentId: 'keizai', curricula: {} }
      ] },
      { id: 'keiei', name: '経営学部', departments: [
        { id: 'ksu-management', name: 'マネジメント学科', dataDepartmentId: 'keiei', curricula: {} }
      ] },
      { id: 'ho', name: '法学部', departments: [
        { id: 'ksu-horitsu', name: '法律学科', dataDepartmentId: 'ho', curricula: {} },
        { id: 'ksu-hoseisaku', name: '法政策学科', dataDepartmentId: 'ho', curricula: {} }
      ] },
      { id: 'gendai-shakai', name: '現代社会学部', departments: [
        { id: 'ksu-gendai-shakai', name: '現代社会学科', dataDepartmentId: 'gendai-shakai', curricula: {} },
        { id: 'ksu-kenko-sports', name: '健康スポーツ社会学科', dataDepartmentId: 'gendai-shakai', curricula: {} },
        { id: 'ksu-shinri', name: '心理学科', dataDepartmentId: 'gendai-shakai', curricula: {} }
      ] },
      { id: 'kokusai', name: '国際関係学部', departments: [
        { id: 'ksu-kokusai', name: '国際関係学科', dataDepartmentId: 'kokusai', curricula: {} }
      ] },
      { id: 'gaikokugo', name: '外国語学部', departments: [
        { id: 'ksu-eigo', name: '英語学科', dataDepartmentId: 'gaikokugo', curricula: {} },
        { id: 'ksu-europe', name: 'ヨーロッパ言語学科', dataDepartmentId: 'gaikokugo', curricula: {} },
        { id: 'ksu-asia', name: 'アジア言語学科', dataDepartmentId: 'gaikokugo', curricula: {} }
      ] },
      { id: 'bunka', name: '文化学部', departments: [
        { id: 'ksu-bunka-koso', name: '文化構想学科', dataDepartmentId: 'bunka', curricula: {} },
        { id: 'ksu-kyoto-bunka', name: '京都文化学科', dataDepartmentId: 'bunka', curricula: {} },
        { id: 'ksu-bunka-kanko', name: '文化観光学科', dataDepartmentId: 'bunka', curricula: {} }
      ] },
      { id: 'rigaku', name: '理学部', departments: [
        { id: 'ksu-surikagaku', name: '数理科学科', dataDepartmentId: 'rigaku', curricula: {} },
        { id: 'ksu-butsuri', name: '物理科学科', dataDepartmentId: 'rigaku', curricula: {} },
        { id: 'ksu-uchu', name: '宇宙物理・気象学科', dataDepartmentId: 'rigaku', curricula: {} }
      ] },
      { id: 'joho-riko', name: '情報理工学部', departments: [
        { id: 'ksu-joho-riko', name: '情報理工学科', dataDepartmentId: 'joho-riko', curricula: {} }
      ] },
      { id: 'seimei', name: '生命科学部', departments: [
        { id: 'ksu-sentan-seimei', name: '先端生命科学科', dataDepartmentId: 'seimei', curricula: {} },
        { id: 'ksu-sangyo-seimei', name: '産業生命科学科', dataDepartmentId: 'seimei', curricula: {} }
      ] },
      { id: 'entre', name: 'アントレプレナーシップ学環', departments: [
        { id: 'ksu-entre', name: 'アントレプレナーシップ学環', dataDepartmentId: 'entre', curricula: {} }
      ] }
    ]
  }
];

// ----- 参照ヘルパー -----

export function getUniversity(universityId) {
  return universities.find(u => u.id === universityId) || null;
}

export function getUniversityByName(name) {
  return universities.find(u => u.name === name) || null;
}

export function getFaculties(universityId) {
  return getUniversity(universityId)?.faculties || [];
}

export function getFaculty(universityId, facultyId) {
  return getFaculties(universityId).find(f => f.id === facultyId) || null;
}

export function getDepartments(universityId, facultyId) {
  return getFaculty(universityId, facultyId)?.departments || [];
}

export function getDepartment(universityId, facultyId, departmentId) {
  const list = getDepartments(universityId, facultyId);
  const hit = list.find(d => d.id === departmentId);
  if (hit) return hit;
  // 以前の保存データとの互換。京都産業大学は学部名を学科として保存していたため、
  // 古い所属（departmentId = 学部ID）は、その学部の最初の学科として扱う。
  return list.find(d => d.dataDepartmentId === departmentId) || null;
}

/**
 * 授業データ側の学科ID。
 * 京都産業大学のように、複数の学科が1つの学部ぶんの授業データを共有する場合に、
 * 画面で選んだ学科IDをデータ側のIDへ読み替える。
 */
export function getDataDepartmentId(universityId, facultyId, departmentId) {
  const d = getDepartment(universityId, facultyId, departmentId);
  return d ? (d.dataDepartmentId || d.id) : departmentId;
}

// ----- 専修・専攻・コース -----

/**
 * その学科の専修・専攻・コース。無ければ空配列。
 * データ側の学科IDで引く（京都産業大学のように学科が学部データを共有する場合に備える）。
 */
export function getMajors(universityId, facultyId, departmentId) {
  const dataId = getDataDepartmentId(universityId, facultyId, departmentId);
  return MAJORS.get(universityId + '|' + dataId)?.list || [];
}

/** その学科では、どの専修を選んでも科目表が同じか */
export function majorsShareCourses(universityId, facultyId, departmentId) {
  const dataId = getDataDepartmentId(universityId, facultyId, departmentId);
  return MAJORS.get(universityId + '|' + dataId)?.shareCourses ?? false;
}

// ----- 年度 -----

/**
 * 取り込み済みシラバスの開講年度。出どころは各大学の manifest.js だけ。
 * 翌年度ぶんを取り込めばここも自動で変わる。
 */
export function getAcademicYear(universityId) {
  return getUniversity(universityId)?.academicYear ?? null;
}

/**
 * 入学年度の選択肢。開講年度から6年ぶんさかのぼる
 * （薬学部のような6年制に合わせている）。年度を直書きしない。
 */
export function getAdmissionYearOptions(universityId) {
  const year = getAcademicYear(universityId);
  if (!year) return [];
  return Array.from({ length: 6 }, (_, i) => year - 5 + i);
}

/**
 * 入学年度から在籍学年を計算する（開講年度 − 入学年度 + 1）。
 * 休学・留年・編入があると実際とずれるため、画面では初期値として使い、
 * 学生が選び直せるようにすること。範囲外なら null。
 */
export function gradeForAdmissionYear(universityId, admissionYear) {
  const year = getAcademicYear(universityId);
  const entry = Number(admissionYear);
  if (!year || !entry) return null;
  const grade = year - entry + 1;
  return grade >= 1 && grade <= 6 ? grade : null;
}

/** その学科で必修データを持っている入学年度の一覧 */
export function getAdmissionYears(universityId, facultyId, departmentId) {
  const dept = getDepartment(universityId, facultyId, departmentId);
  if (!dept) return [];
  return Object.keys(dept.curricula || {}).map(Number).sort();
}

/** 大学の授業時間。大学を切り替えると自動的にこちらに切り替わる。 */
export function getClassPeriods(universityId) {
  return getUniversity(universityId)?.classPeriods || [];
}

export function getDays(universityId) {
  return getUniversity(universityId)?.days || ['月', '火', '水', '木', '金'];
}

/** 「1限 09:00〜10:30」の表示用 */
export function formatPeriod(classPeriod) {
  if (!classPeriod) return '';
  return `${classPeriod.startTime}〜${classPeriod.endTime}`;
}
