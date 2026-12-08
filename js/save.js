import {
  SAVE_KEY, BASE_TRION, TRION_PER_PT, POWER_PER_PT, POINTS, TRIGGER_HOLDER_DEF
} from './data.js';

export const SAVE = { cleared: 0 };

export const PLAYER = {
  lv: 1,
  exp: 0,
  pts: 0,
  trionPts: 0,   // 旧 hpPts（トリオン容量振り分け）
  powerPts: 0,   // 旧 atkPts（トリオン出力振り分け）
  bonusTrion: 0, // レア討伐などの永続ボーナス
  bonusPower: 0,
  points: POINTS.start // 功績ポイント（旧 gold）
};

export const TRIGGER_SLOTS = {
  normal: 'kogetsu', // 左クリック（初期は弧月）
  skillE: null,      // Eキー
  skillQ: null,      // Q / 右クリック
  opt1: null,        // 1キー
  opt2: null,        // 2キー
  opt3: null,        // 3キー
  exs: 'ibis'        // Zキー（EXS枠）
};
// 味方隊員（僚機2名）のカスタムデータ
export const SQUAD_MEMBERS = [
  {
    id: 'ally_1',
    name: '僚機1・ユーマモデル',
    role: 'attacker', // 'attacker' | 'shooter' | 'sniper' | 'allrounder'
    pts: 0,
    trionPts: 0,
    powerPts: 0,
    slots: {
      normal: 'kogetsu',
      skillE: 'grasshopper',
      skillQ: 'shield',
      opt1: 'bagworm'
    }
  },
  {
    id: 'ally_2',
    name: '僚機2・チカモデル',
    role: 'sniper',
    pts: 0,
    trionPts: 0,
    powerPts: 0,
    slots: {
      normal: 'egret',
      skillE: 'bagworm',
      skillQ: 'grasshopper',
      opt1: 'shield'
    }
  }
];

export const state = {
  weapon: { ...TRIGGER_HOLDER_DEF },
  exsGauge: 0,
  ownedTriggers: {
    kogetsu: 1,
    scorpion: 1,
    mantis: 1,
    asteroid: 1,
    bagworm: 1,
    escudo: 1,
    shield: 1,
    egret: 1,
    ibis: 1
  }
};

// 最大トリオン量
export function maxTrion() {
  return BASE_TRION + PLAYER.trionPts * TRION_PER_PT + (PLAYER.bonusTrion || 0);
}

// トリオン出力（基礎攻撃力）
export function atkTotal() {
  return TRIGGER_HOLDER_DEF.baseAtk + PLAYER.powerPts * POWER_PER_PT + (PLAYER.bonusPower || 0);
}
// 味方隊員の個別最大トリオン量
export function allyMaxTrion(member) {
  return BASE_TRION + (member.trionPts || 0) * TRION_PER_PT;
}

// 味方隊員の個別トリオン出力
export function allyAtkTotal(member) {
  return TRIGGER_HOLDER_DEF.baseAtk + (member.powerPts || 0) * POWER_PER_PT;
}

export const spendPoints = (n) => {
  if (PLAYER.points < n) return false;
  PLAYER.points -= n;
  return true;
};

// ---- セーブ＆ロード ----
export function saveGame() {
  try {
    const data = {
      cleared: SAVE.cleared,
      player: { ...PLAYER },
      exsGauge: state.exsGauge,
      triggerSlots: { ...TRIGGER_SLOTS },
      ownedTriggers: { ...state.ownedTriggers },
      squadMembers: SQUAD_MEMBERS.map((m) => ({
        ...m,
        slots: { ...m.slots }
      }))
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    console.error('セーブ失敗:', e);
    return false;
  }
}

export function loadGame() {
  try {
    const json = localStorage.getItem(SAVE_KEY);
    if (!json) return false;
    const data = JSON.parse(json);

    SAVE.cleared = data.cleared || 0;
    if (data.player) Object.assign(PLAYER, data.player);
    if (data.triggerSlots) {
      Object.assign(TRIGGER_SLOTS, data.triggerSlots);
      Object.keys(TRIGGER_SLOTS).forEach((k) => {
        if (TRIGGER_SLOTS[k] === 'focused_shield') TRIGGER_SLOTS[k] = 'shield';
      });
    }
    if (data.ownedTriggers) {
      Object.assign(state.ownedTriggers, data.ownedTriggers);
      if (state.ownedTriggers.focused_shield) {
        state.ownedTriggers.shield = Math.max(state.ownedTriggers.shield || 1, state.ownedTriggers.focused_shield);
        delete state.ownedTriggers.focused_shield;
      }
      if (!state.ownedTriggers.bagworm) state.ownedTriggers.bagworm = 1;
    }
    if (Array.isArray(data.squadMembers)) {
      data.squadMembers.forEach((savedM, idx) => {
        if (SQUAD_MEMBERS[idx]) {
          Object.assign(SQUAD_MEMBERS[idx], savedM);
          if (savedM.slots) {
            SQUAD_MEMBERS[idx].slots = { ...SQUAD_MEMBERS[idx].slots, ...savedM.slots };
          }
        }
      });
    }
    if (data.exsGauge != null) state.exsGauge = data.exsGauge;
    return true;
  } catch (e) {
    console.error('ロード失敗:', e);
    return false;
  }
}

loadGame();
