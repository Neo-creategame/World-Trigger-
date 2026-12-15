// ---- ワールドトリガー 3D マスターデータ ----

export const SAVE_KEY = 'wt_3d_save_data_v1';

// 隊員・トリオン体基礎定数
export const BASE_TRION = 200;
export const TRION_PER_PT = 25;
export const POWER_PER_PT = 5;
export const EXP_PER_KILL = 30;
export const expNeed = (lv) => 50 + 25 * (lv - 1);

// 功績ポイント（旧GOLD）
export const POINTS = { start: 1000, perKill: 30, perFloor: 20, bossMult: 10 };
export const pointsFor = (floor, boss) => (POINTS.perKill + POINTS.perFloor * floor) * (boss ? POINTS.bossMult : 1);

export const EXS_GAUGE_MAX = 100;

// トリガーホルダー基本スペック
export const TRIGGER_HOLDER_DEF = {
  type: 'trigger_holder',
  name: 'ボーダー標準トリガーホルダー',
  baseAtk: 100,
  cd: 300,
  range: 4.5,
  speedMult: 1.15
};

// 開発室倉庫用トリガー一覧（重複でLvUP）
export const TRIGGER_LIST = {
  // --- 通常攻撃枠（normal） ---
  kogetsu: {
    id: 'kogetsu', slotType: 'normal', name: '弧月',
    cd: 300, cost: 0,
    desc: '素早い3段斬撃コンボ（消費トリオン: 0 / LvUPで威力+20%）'
  },
  asteroid: {
    id: 'asteroid', slotType: 'normal', name: 'アステロイド',
    cd: 340, cost: 10,
    desc: 'トリオン弾を連射する標準射手トリガー（消費トリオン: 10 / LvUPで威力+20%）'
  },
  raygust: {
    id: 'raygust', slotType: 'normal', name: 'レイガスト',
    cd: 420, cost: 5,
    desc: '広範囲を薙ぎ払い敵弾をかき消す重厚ブレード（消費トリオン: 5 / LvUPで威力+20%）'
  },
  egret: {
    id: 'egret', slotType: 'normal', name: 'イーグレット',
    cd: 950, cost: 25,
    desc: '超長射程・高速スナイパーライフル。[C]キーでスコープ倍率ズーム切替（消費: 25）'
  },
  scorpion: {
    id: 'scorpion', slotType: 'normal', name: 'スコーピオン',
    cd: 190, cost: 0,
    desc: '超軽量・高速連撃ブレード。装備中は移動速度+18%（消費トリオン: 0）'
  },

  // --- スキル枠（skill: E / Q / 1 / 2 / 3 にセット可） ---
  viper: {
    id: 'viper', slotType: 'skill', name: 'バイパー',
    cd: 3800, cost: 50,
    desc: '大きく蛇行しながら死角から追尾する変化軌道弾（消費: 50）'
  },
  hound: {
    id: 'hound', slotType: 'skill', name: 'ハウンド',
    cd: 3500, cost: 75,
    desc: '敵を執拗に追尾する誘導弾を一斉発射（消費: 75）'
  },
  meteora: {
    id: 'meteora', slotType: 'skill', name: 'メテオラ',
    cd: 4800, cost: 100,
    desc: '着弾地点で大爆発を起こし周囲を吹き飛ばす炸裂弾（消費: 100）'
  },
  senku: {
    id: 'senku', slotType: 'skill', name: '旋空弧月',
    cd: 4200, cost: 100,
    desc: '刀身を伸ばし前方の敵と障害物を薙ぎ払う長距離貫通斬撃波（消費: 100）'
  },
  grasshopper: {
    id: 'grasshopper', slotType: 'skill', name: 'グラスホッパー',
    cd: 1500, cost: 10,
    desc: '緑の反発パッドを生成し入力方向（未入力時は上空）へ高速跳躍（消費: 10）'
  },
  escudo: {
    id: 'escudo', slotType: 'skill', name: 'エスクード',
    cd: 5500, cost: 75,
    desc: '前方に破壊可能な盾壁を3枚せり上げ敵の突進やレーザーを遮蔽（消費: 75）'
  },
  shield: {
    id: 'shield', slotType: 'skill', name: 'シールド',
    cd: 4200, cost: 15,
    desc: '可変トリオン障壁。[V]キーで【集中（正面完全防御）】と【広域（全周囲軽減）】を切替（消費: 15）'
  },
  bagworm: {
    id: 'bagworm', slotType: 'skill', name: 'バッグワーム',
    cd: 600, cost: 5,
    desc: '着脱式隠密マント。レーダーから反応を消去し敵AIの索敵範囲を大幅縮小（維持: 2/秒）'
  },
  teleporter: {
    id: 'teleporter', slotType: 'skill', name: 'テレポーター',
    cd: 3200, cost: 150,
    desc: '視線・入力方向へ障害物をすり抜けて瞬間移動（消費: 150）'
  },
  radar: {
    id: 'radar', slotType: 'skill', name: 'レーダー',
    cd: 8000, cost: 5,
    desc: '8秒間攻撃力UP＆全エリアの敵・障害物をミニマップに完全探知（消費: 5）'
  },
  mantis: {
    id: 'mantis', slotType: 'skill', name: 'マンティス',
    cd: 3400, cost: 45,
    desc: '【スコーピオン技】2本の刃を連結し、壁や遮蔽物の裏へ曲がり込む変則長距離斬撃（消費: 45）'
  },

  // --- EXS / 必殺枠（exs: ZキーでEXSゲージ100%消費） ---
  ibis: {
    id: 'ibis', slotType: 'exs', name: 'アイビス',
    cd: 1000, cost: 150,
    desc: '【EXS】超威力・壁＆敵貫通の狙撃砲撃＋着弾大爆発（EXS100% + トリオン150）'
  },
  full_attack: {
    id: 'full_attack', slotType: 'exs', name: 'フルアタック',
    cd: 1000, cost: 300,
    desc: '【EXS】E/Q/1/2/3にセット中の全スキルトリガーをノータイム一斉同時発動（EXS100% + トリオン300）'
  },
  assault_rifle: {
    id: 'assault_rifle', slotType: 'normal', isGun: true, name: '突撃銃（アサルト）',
    cd: 210, cost: 5,
    desc: '【ガンナー】中距離制圧用ライフル。3点高速バースト射撃（消費: 5 / [C]で2倍照準）'
  },
  submachine_gun: {
    id: 'submachine_gun', slotType: 'normal', isGun: true, name: '短機関銃（SMG）',
    cd: 110, cost: 5,
    desc: '【ガンナー】超連射型の軽量銃。移動しながら弾幕を張る（消費: 5 / [C]で2倍照準）'
  },
  shotgun: {
    id: 'shotgun', slotType: 'normal', isGun: true, name: '散弾銃（ショットガン）',
    cd: 420, cost: 5,
    desc: '【ガンナー】近距離8発同時拡散。対シールド破壊力1.8倍（消費: 5 / [C]で2倍照準）'
  },
  handgun: {
    id: 'handgun', slotType: 'normal', isGun: true, name: '拳銃（マグナム）',
    cd: 160, cost: 5,
    desc: '【ガンナー】早撃ち特化の超高速単発弾。隙が極めて少ない（消費: 5 / [C]で2倍照準）'
  },
  grenade_gun: {
    id: 'grenade_gun', slotType: 'normal', isGun: true, name: '擲弾銃（グレネード）',
    cd: 520, cost: 5,
    desc: '【ガンナー】放物線の爆発弾（半径4.5m）で遮蔽物裏を爆撃（消費: 5 / [C]で2倍照準）'
  },
};
// ==========================================
// ランク戦シーズン・全26ライバル部隊マスターデータ
// ==========================================
export const RANK_CLASSES = [
  { id: 'C',      name: 'C級ランク戦',   tier: 1, rewardChips: 450,  badgeColor: '#94a3b8' },
  { id: 'B_LOW',  name: 'B級・下位',     tier: 2, rewardChips: 900,  badgeColor: '#38bdf8' },
  { id: 'B_MID',  name: 'B級・中位',     tier: 3, rewardChips: 1600, badgeColor: '#48bb78' },
  { id: 'B_HIGH', name: 'B級・上位',     tier: 4, rewardChips: 2800, badgeColor: '#f59e0b' },
  { id: 'A',      name: 'A級防衛戦',     tier: 5, rewardChips: 5000, badgeColor: '#ef4444' }
];

export const RIVAL_SQUADS = [
  // --- C級〜B級下位 帯 ---
  {
    id: 'chiyano', name: '茶野隊', classId: 'C', color: 0x94a3b8, aiLevel: 1.0,
    tactics: 'balanced',
    members: [
      { name: '茶野 真', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.0 },
      { name: '藤沢 樹', role: 'gunner', main: 'asteroid', sub: 'hound', hpMult: 1.0 },
      { name: '訓練生C', role: 'attacker', main: 'kogetsu', sub: 'shield', hpMult: 0.9 }
    ]
  },
  {
    id: 'tokiwa', name: '常盤隊', classId: 'C', color: 0x64748b, aiLevel: 1.05,
    tactics: 'rush',
    members: [
      { name: '常盤 守', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 1.05 },
      { name: '尾崎 健', role: 'gunner', main: 'asteroid', sub: 'meteora', hpMult: 1.0 },
      { name: '黒田 翔', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 0.95 }
    ]
  },
  {
    id: 'hayakawa', name: '早川隊', classId: 'C', color: 0x78716c, aiLevel: 1.05,
    tactics: 'flank',
    members: [
      { name: '早川 悟', role: 'attacker', main: 'scorpion', sub: 'grasshopper', hpMult: 1.0 },
      { name: '船橋 誠', role: 'shooter', main: 'hound', sub: 'shield', hpMult: 1.0 },
      { name: '丸井 仁', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.0 }
    ]
  },
  {
    id: 'matsushiro', name: '松代隊', classId: 'B_LOW', color: 0x0ea5e9, aiLevel: 1.15,
    tactics: 'balanced',
    members: [
      { name: '松代 仁', role: 'attacker', main: 'raygust', sub: 'shield', hpMult: 1.15 },
      { name: '土屋 隆', role: 'shooter', main: 'meteora', sub: 'hound', hpMult: 1.05 },
      { name: '羽矢 怜', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.0 }
    ]
  },
  {
    id: 'kairen', name: '海連隊', classId: 'B_LOW', color: 0x0284c7, aiLevel: 1.18,
    tactics: 'focus',
    members: [
      { name: '海連 剛', role: 'attacker', main: 'kogetsu', sub: 'escudo', hpMult: 1.15 },
      { name: '古川 薫', role: 'shooter', main: 'viper', sub: 'shield', hpMult: 1.05 },
      { name: '野村 勇', role: 'gunner', main: 'asteroid', sub: 'hound', hpMult: 1.05 }
    ]
  },
  {
    id: 'kakizaki', name: '柿崎隊', classId: 'B_LOW', color: 0x2563eb, aiLevel: 1.22,
    tactics: 'focus',
    members: [
      { name: '柿崎 国治', role: 'allrounder', main: 'asteroid', sub: 'kogetsu', hpMult: 1.2 },
      { name: '照屋 文香', role: 'allrounder', main: 'asteroid', sub: 'hound', hpMult: 1.15 },
      { name: '巴 虎太郎', role: 'gunner', main: 'asteroid', sub: 'meteora', hpMult: 1.1 }
    ]
  },
  {
    id: 'suwa', name: '諏訪隊', classId: 'B_LOW', color: 0x3b82f6, aiLevel: 1.24,
    tactics: 'rush',
    members: [
      { name: '諏訪 洸太郎', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.25 },
      { name: '堤 大地', role: 'gunner', main: 'asteroid', sub: 'hound', hpMult: 1.2 },
      { name: '笹森 日佐人', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 1.15 }
    ]
  },

  // --- B級中位 帯 ---
  {
    id: 'arafune', name: '荒船隊', classId: 'B_MID', color: 0x10b981, aiLevel: 1.32,
    tactics: 'sniper_switch',
    members: [
      { name: '荒船 哲次', role: 'allrounder', main: 'egret', sub: 'kogetsu', hpMult: 1.25 },
      { name: '穂刈 篤', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.15 },
      { name: '半崎 義人', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.15 }
    ]
  },
  {
    id: 'nasu', name: '那須隊', classId: 'B_MID', color: 0x14b8a6, aiLevel: 1.36,
    tactics: 'barrage',
    members: [
      { name: '那須 玲', role: 'shooter', main: 'viper', sub: 'meteora', hpMult: 1.2 },
      { name: '熊谷 友子', role: 'attacker', main: 'kogetsu', sub: 'meteora', hpMult: 1.25 },
      { name: '日浦 茜', role: 'sniper', main: 'ibis', sub: 'bagworm', hpMult: 1.1 }
    ]
  },
  {
    id: 'kuruma', name: '鈴鳴第一（来馬隊）', classId: 'B_MID', color: 0x059669, aiLevel: 1.38,
    tactics: 'fortress',
    members: [
      { name: '村上 鋼', role: 'attacker', main: 'kogetsu', sub: 'raygust', hpMult: 1.45 },
      { name: '来馬 辰也', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.2 },
      { name: '別役 太一', role: 'sniper', main: 'egret', sub: 'meteora', hpMult: 1.15 }
    ]
  },
  {
    id: 'urushima', name: '漆間隊', classId: 'B_MID', color: 0x6366f1, aiLevel: 1.42,
    tactics: 'stealth_solo',
    members: [
      { name: '漆間 恒', role: 'gunner', main: 'asteroid', sub: 'bagworm', hpMult: 2.35 }
    ]
  },
  {
    id: 'katori', name: '香取隊', classId: 'B_MID', color: 0xec4899, aiLevel: 1.40,
    tactics: 'flank',
    members: [
      { name: '香取 葉子', role: 'allrounder', main: 'scorpion', sub: 'hound', hpMult: 1.3 },
      { name: '三浦 雄太', role: 'attacker', main: 'kogetsu', sub: 'grasshopper', hpMult: 1.2 },
      { name: '若村 麓郎', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.15 }
    ]
  },

  // --- B級上位 帯 ---
  {
    id: 'azuma', name: '東隊', classId: 'B_HIGH', color: 0x8b5cf6, aiLevel: 1.52,
    tactics: 'sniper_trap',
    members: [
      { name: '東 春秋', role: 'sniper', main: 'ibis', sub: 'bagworm', hpMult: 1.35 },
      { name: '小荒井 登', role: 'attacker', main: 'kogetsu', sub: 'grasshopper', hpMult: 1.3 },
      { name: '奥寺 常幸', role: 'attacker', main: 'scorpion', sub: 'grasshopper', hpMult: 1.3 }
    ]
  },
  {
    id: 'oji', name: '王子隊', classId: 'B_HIGH', color: 0xa855f7, aiLevel: 1.55,
    tactics: 'flank',
    members: [
      { name: '王子 一彰', role: 'allrounder', main: 'scorpion', sub: 'hound', hpMult: 1.4 },
      { name: '蔵内 和紀', role: 'shooter', main: 'hound', sub: 'meteora', hpMult: 1.3 },
      { name: '樫尾 由多嘉', role: 'attacker', main: 'scorpion', sub: 'grasshopper', hpMult: 1.3 }
    ]
  },
  {
    id: 'yuba', name: '弓場隊', classId: 'B_HIGH', color: 0xf97316, aiLevel: 1.60,
    tactics: 'rush',
    members: [
      { name: '弓場 拓磨', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.5 },
      { name: '帯島 ユカリ', role: 'allrounder', main: 'kogetsu', sub: 'asteroid', hpMult: 1.35 },
      { name: '外岡 一斗', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.25 }
    ]
  },
  {
    id: 'ikoma', name: '生駒隊', classId: 'B_HIGH', color: 0xeab308, aiLevel: 1.64,
    tactics: 'senku_ace',
    members: [
      { name: '生駒 達人', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 1.55 },
      { name: '水上 敏志', role: 'shooter', main: 'hound', sub: 'meteora', hpMult: 1.35 },
      { name: '隠岐 孝二', role: 'sniper', main: 'egret', sub: 'grasshopper', hpMult: 1.3 }
    ]
  },
  {
    id: 'kageura', name: '影浦隊', classId: 'B_HIGH', color: 0xf43f5e, aiLevel: 1.68,
    tactics: 'mantis_ace',
    members: [
      { name: '影浦 雅人', role: 'attacker', main: 'scorpion', sub: 'mantis', hpMult: 1.6 },
      { name: '北添 尋', role: 'gunner', main: 'meteora', sub: 'hound', hpMult: 1.55 },
      { name: '絵馬 ユズル', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.35 }
    ]
  },
  {
    id: 'ninomiya', name: '二宮隊', classId: 'B_HIGH', color: 0x38bdf8, aiLevel: 1.75,
    tactics: 'barrage',
    members: [
      { name: '二宮 匡貴', role: 'shooter', main: 'asteroid', sub: 'meteora', hpMult: 1.7 },
      { name: '犬飼 澄晴', role: 'gunner', main: 'asteroid', sub: 'hound', hpMult: 1.45 },
      { name: '辻 新之助', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 1.45 }
    ]
  },

  // --- A級 帯（全8部隊） ---
  {
    id: 'katagiri', name: '片桐隊（A級8位）', classId: 'A', color: 0xfbbf24, aiLevel: 1.82,
    tactics: 'focus',
    members: [
      { name: '片桐 隆明', role: 'gunner', main: 'asteroid', sub: 'hound', hpMult: 1.55 },
      { name: '一条 雪丸', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 1.55 },
      { name: '桃園 昭', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.45 }
    ]
  },
  {
    id: 'miwa', name: '三輪隊（A級7位）', classId: 'A', color: 0x60a5fa, aiLevel: 1.88,
    tactics: 'focus',
    members: [
      { name: '三輪 秀次', role: 'allrounder', main: 'kogetsu', sub: 'viper', hpMult: 1.65 },
      { name: '米屋 陽介', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 1.6 },
      { name: '奈良坂 透', role: 'sniper', main: 'egret', sub: 'bagworm', hpMult: 1.5 }
    ]
  },
  {
    id: 'kako', name: '加古隊（A級6位）', classId: 'A', color: 0xf472b6, aiLevel: 1.92,
    tactics: 'barrage',
    members: [
      { name: '加古 望', role: 'shooter', main: 'hound', sub: 'meteora', hpMult: 1.65 },
      { name: '黒江 双葉', role: 'attacker', main: 'scorpion', sub: 'grasshopper', hpMult: 1.6 },
      { name: '喜多川 真衣', role: 'shooter', main: 'viper', sub: 'shield', hpMult: 1.5 }
    ]
  },
  {
    id: 'arashiyama', name: '嵐山隊（A級5位）', classId: 'A', color: 0xef4444, aiLevel: 1.96,
    tactics: 'focus',
    members: [
      { name: '嵐山 准', role: 'allrounder', main: 'asteroid', sub: 'meteora', hpMult: 1.7 },
      { name: '木虎 藍', role: 'allrounder', main: 'scorpion', sub: 'asteroid', hpMult: 1.6 },
      { name: '時枝 充', role: 'allrounder', main: 'asteroid', sub: 'hound', hpMult: 1.6 }
    ]
  },
  {
    id: 'kusakabe', name: '草壁隊（A級4位）', classId: 'A', color: 0x34d399, aiLevel: 2.00,
    tactics: 'flank',
    members: [
      { name: '緑川 駿', role: 'attacker', main: 'scorpion', sub: 'grasshopper', hpMult: 1.65 },
      { name: '里見 一馬', role: 'gunner', main: 'asteroid', sub: 'hound', hpMult: 1.7 },
      { name: '佐伯 竜司', role: 'allrounder', main: 'kogetsu', sub: 'asteroid', hpMult: 1.6 }
    ]
  },
  {
    id: 'kazama', name: '風間隊（A級3位）', classId: 'A', color: 0x38bdf8, aiLevel: 2.08,
    tactics: 'stealth_solo',
    members: [
      { name: '風間 蒼也', role: 'attacker', main: 'scorpion', sub: 'bagworm', hpMult: 1.8 },
      { name: '歌川 遼', role: 'allrounder', main: 'scorpion', sub: 'bagworm', hpMult: 1.65 },
      { name: '菊地原 士郎', role: 'attacker', main: 'scorpion', sub: 'bagworm', hpMult: 1.65 }
    ]
  },
  {
    id: 'fuyushima', name: '冬島隊（A級2位）', classId: 'A', color: 0xc084fc, aiLevel: 2.12,
    tactics: 'sniper_trap',
    members: [
      { name: '当真 勇', role: 'sniper', main: 'ibis', sub: 'bagworm', hpMult: 1.85 },
      { name: '冬島 慎次', role: 'trapper', main: 'hound', sub: 'escudo', hpMult: 1.75 }
    ]
  },
  {
    id: 'tachikawa', name: '太刀川隊（A級1位）', classId: 'A', color: 0xfacc15, aiLevel: 2.25,
    tactics: 'senku_ace',
    members: [
      { name: '太刀川 慶', role: 'attacker', main: 'kogetsu', sub: 'senku', hpMult: 2.05 },
      { name: '出水 公平', role: 'shooter', main: 'meteora', sub: 'viper', hpMult: 1.85 },
      { name: '唯我 尊', role: 'gunner', main: 'asteroid', sub: 'shield', hpMult: 1.45 }
    ]
  }
];
