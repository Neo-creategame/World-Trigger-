import {
  SAVE_KEY, BASE_TRION, TRION_PER_PT, POWER_PER_PT, POINTS, TRIGGER_HOLDER_DEF
} from './data.js';

export const SAVE = { cleared: 0 };
import { RANK_CLASSES, RIVAL_SQUADS } from './data.js';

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
    assault_rifle: 1,
    submachine_gun: 1,
    shotgun: 1,
    handgun: 1,
    grenade_gun: 1,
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
      })),
      rankSeason: state.rankSeason, // ← 追加
      gunTuning: state.gunTuning,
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
    if (data.rankSeason) state.rankSeason = data.rankSeason; // ← 追加
    if (data.gunTuning) state.gunTuning = data.gunTuning;
    return true;
  } catch (e) {
    console.error('ロード失敗:', e);
    return false;
  }
}
// ==========================================
// ランク戦シーズン管理（全8戦・昇格戦・模擬戦集計）
// ==========================================
export function ensureRankSeason() {
  if (!state.rankSeason || !Array.isArray(state.rankSeason.standings) || state.rankSeason.standings.length === 0) {
    initNewRankSeason('C', 1);
  }
  return state.rankSeason;
}

export function initNewRankSeason(classId = 'C', seasonNumber = 1) {
  const pool = RIVAL_SQUADS.filter((s) => s.classId === classId);
  // クラス内の部隊数が6未満の場合は隣接クラスから補充
  const extraPool = RIVAL_SQUADS.filter((s) => s.classId !== classId);
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  while (shuffled.length < 6 && extraPool.length > 0) {
    shuffled.push(extraPool.shift());
  }
  const rivals = shuffled.slice(0, 6);

  const standings = [
    { id: 'player', name: '自部隊（プレイヤー隊）', isPlayer: true, pts: 0, kills: 0, survivals: 0 },
    ...rivals.map((r) => ({ id: r.id, name: r.name, isPlayer: false, pts: 0, kills: 0, survivals: 0 }))
  ];

  state.rankSeason = {
    seasonNumber,
    currentClass: classId,
    round: 1,         // 1〜8戦目（9になったらシーズン終了判定）
    maxRounds: 8,
    isPromotionMatch: false,
    standings
  };
  saveGame();
  return state.rankSeason;
}

export function pickMatchOpponents() {
  const rs = ensureRankSeason();
  if (rs.isPromotionMatch) {
    // 特別昇格戦：1つ上のクラスの強豪3部隊を選出
    const idx = RANK_CLASSES.findIndex((c) => c.id === rs.currentClass);
    const upperClassId = RANK_CLASSES[Math.min(RANK_CLASSES.length - 1, idx + 1)].id;
    const upperPool = RIVAL_SQUADS.filter((s) => s.classId === upperClassId).sort(() => Math.random() - 0.5);
    return upperPool.slice(0, 3);
  }
  const rivalIds = rs.standings.filter((s) => !s.isPlayer).map((s) => s.id);
  const pickedIds = [...rivalIds].sort(() => Math.random() - 0.5).slice(0, 3);
  return pickedIds.map((id) => RIVAL_SQUADS.find((s) => s.id === id)).filter(Boolean);
}

// 1試合終了時のポイント加算＋不参加3部隊の模擬戦シミュレーション
export function recordRankMatchResult(matchResults) {
  // matchResults: [{ id, kills, survived }, ...]（出場4部隊分）
  const rs = ensureRankSeason();

  if (rs.isPromotionMatch) {
    const pRes = matchResults.find((r) => r.id === 'player') || { kills: 0, survived: false };
    const earned = pRes.kills + (pRes.survived ? 2 : 0);
    const promoted = pRes.survived || earned >= 4;
    const idx = RANK_CLASSES.findIndex((c) => c.id === rs.currentClass);
    const nextClass = promoted
      ? RANK_CLASSES[Math.min(RANK_CLASSES.length - 1, idx + 1)].id
      : rs.currentClass;

    const clsInfo = RANK_CLASSES.find((c) => c.id === nextClass);
    if (promoted && clsInfo) state.chips = (state.chips || 0) + clsInfo.rewardChips;

    initNewRankSeason(nextClass, rs.seasonNumber + 1);
    return {
      type: 'promotion_result',
      promoted,
      earned,
      nextClass,
      rewardChips: promoted ? (clsInfo?.rewardChips || 0) : 0
    };
  }

  const participatedIds = new Set(matchResults.map((r) => r.id));
  for (const res of matchResults) {
    const row = rs.standings.find((s) => s.id === res.id);
    if (!row) continue;
    const pts = res.kills + (res.survived ? 2 : 0);
    row.pts += pts;
    row.kills += res.kills;
    if (res.survived) row.survivals += 1;
  }

  // 今回試合に出ていない残り3部隊同士の別会場模擬戦（合計9キル＋生存2ptを分配）
  const bench = rs.standings.filter((s) => !participatedIds.has(s.id));
  if (bench.length > 0) {
    const winnerIdx = Math.floor(Math.random() * bench.length);
    bench.forEach((b, i) => {
      const simKills = i === winnerIdx ? (2 + Math.floor(Math.random() * 3)) : Math.floor(Math.random() * 3);
      const simSurv = i === winnerIdx ? 2 : 0;
      b.pts += simKills + simSurv;
      b.kills += simKills;
      if (simSurv > 0) b.survivals += 1;
    });
  }

  // 順位ソート（同点は生存数→キル数で判定）
  rs.standings.sort((a, b) => (b.pts - a.pts) || (b.survivals - a.survivals) || (b.kills - a.kills));
  rs.round += 1;
  saveGame();

  // 全8戦終了時のシーズン決算
  if (rs.round > rs.maxRounds) {
    const playerRank = rs.standings.findIndex((s) => s.isPlayer) + 1;
    const idx = RANK_CLASSES.findIndex((c) => c.id === rs.currentClass);
    const clsInfo = RANK_CLASSES[idx] || RANK_CLASSES[0];
    const baseReward = Math.max(200, Math.round(clsInfo.rewardChips * (1.2 - playerRank * 0.12)));
    state.chips = (state.chips || 0) + baseReward;

    if (playerRank <= 2 && idx < RANK_CLASSES.length - 1) {
      const nextClass = RANK_CLASSES[idx + 1].id;
      initNewRankSeason(nextClass, rs.seasonNumber + 1);
      return { type: 'season_end', outcome: 'promoted', rank: playerRank, nextClass, rewardChips: baseReward };
    }
    if (playerRank === 3 && idx < RANK_CLASSES.length - 1) {
      rs.isPromotionMatch = true;
      saveGame();
      return { type: 'season_end', outcome: 'promotion_match', rank: playerRank, nextClass: rs.currentClass, rewardChips: baseReward };
    }
    if (playerRank >= 7 && idx > 0) {
      const nextClass = RANK_CLASSES[idx - 1].id;
      initNewRankSeason(nextClass, rs.seasonNumber + 1);
      return { type: 'season_end', outcome: 'demoted', rank: playerRank, nextClass, rewardChips: baseReward };
    }

    initNewRankSeason(rs.currentClass, rs.seasonNumber + 1);
    return { type: 'season_end', outcome: 'stayed', rank: playerRank, nextClass: rs.currentClass, rewardChips: baseReward };
  }

  return { type: 'round_end', round: rs.round - 1 };
}
// ==========================================
// 銃・狙撃トリガー カスタム調整データ（スコープ・弾速/威力配分）
// ==========================================
const DEFAULT_GUN_TUNING = {
  egret:          { scope: 'variable', powerBias: 0 },  // variable = 2x/4x/6x可変
  assault_rifle:  { scope: '2x',       powerBias: 0 },
  submachine_gun: { scope: 'none',     powerBias: -1 },
  shotgun:        { scope: 'none',     powerBias: 2 },
  handgun:        { scope: '2x',       powerBias: -1 },
  grenade_gun:    { scope: '2x',       powerBias: 1 }
};

export function getGunTuning(triggerId) {
  if (!state.gunTuning) state.gunTuning = {};
  if (!state.gunTuning[triggerId]) {
    state.gunTuning[triggerId] = { ...(DEFAULT_GUN_TUNING[triggerId] || { scope: '2x', powerBias: 0 }) };
  }
  return state.gunTuning[triggerId];
}

export function setGunTuning(triggerId, patch) {
  const cur = getGunTuning(triggerId);
  Object.assign(cur, patch);
  saveGame();
  return cur;
}

// 出力バランス（powerBias: -3〜+3）から威力倍率・弾速倍率を算出
export function getGunTuningMultipliers(triggerId) {
  const t = getGunTuning(triggerId);
  const b = Math.max(-3, Math.min(3, Number(t.powerBias) || 0));
  return {
    dmgMult: +(1 + b * 0.12).toFixed(2),    // -3: 0.64倍 ～ +3: 1.36倍
    speedMult: +(1 - b * 0.13).toFixed(2),  // -3: 1.39倍 ～ +3: 0.61倍
    rangeMult: +(1 - b * 0.08).toFixed(2),  // 弾速に振ると射程も伸びる
    scope: t.scope || '2x',
    powerBias: b
  };
}

loadGame();
