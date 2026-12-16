import * as THREE from 'three';
import { EXP_PER_KILL, expNeed, pointsFor, EXS_GAUGE_MAX } from './data.js';
import { state, SAVE, PLAYER, saveGame, SQUAD_MEMBERS, allyMaxTrion, allyAtkTotal, pickMatchOpponents, recordRankMatchResult, } from './save.js';

// ランク戦対戦相手（ボーダー隊員AIアーキタイプ）
const RIVAL_ARCHETYPES = [
  {
    role: 'attacker',
    title: '攻撃手（アタッカー）',
    names: ['C級攻撃手・荒船訓練生', 'B級攻撃手・村上鋼モデル', 'B級攻撃手・生駒達人モデル', 'A級1位・太刀川慶モデル'],
    color: 0x48bb78,
    visorColor: 0x00ffff,
    trionMult: 1.0,
    powerMult: 1.15,
    speed: 0.185,
    preferredDist: 3.4,
    aiReaction: 0.88
  },
  {
    role: 'shooter',
    title: '射手（シューター）',
    names: ['C級射手・訓練生', 'B級射手・那須玲モデル', 'B級射手・出水公平モデル', 'A級級射手・二宮匡貴モデル'],
    color: 0x38bdf8,
    visorColor: 0xffd36a,
    trionMult: 1.25,
    powerMult: 1.05,
    speed: 0.165,
    preferredDist: 14.0,
    aiReaction: 0.90
  },
  {
    role: 'sniper',
    title: '狙撃手（スナイパー）',
    names: ['C級狙撃手・千佳訓練生', 'B級狙撃手・半崎義人モデル', 'A級狙撃手・当真勇モデル', 'A級狙撃手・東春秋モデル'],
    color: 0xef4444,
    visorColor: 0xff4444,
    trionMult: 0.95,
    powerMult: 1.45,
    speed: 0.145,
    preferredDist: 34.0,
    aiReaction: 0.95
  },
  {
    role: 'allrounder',
    title: '万能手（オールラウンダー）',
    names: ['B級万能手・三雲修モデル', 'B級万能手・諏訪洸太郎モデル', 'A級万能手・嵐山准モデル', 'A級万能手・木崎レイジモデル'],
    color: 0xa855f7,
    visorColor: 0x00ffff,
    trionMult: 1.15,
    powerMult: 1.10,
    speed: 0.195,
    preferredDist: 8.5,
    aiReaction: 0.90
  }
];
// 攻略済み最高階（SAVE.cleared）の半分（50%）相当の基準ステータスを算出
function getHalfClearedBaseStats() {
  const refFloor = Math.max(1, SAVE.cleared || 1);
  const fullHp = 320 + (refFloor - 1) * 95;
  const fullAtk = 24 + (refFloor - 1) * 5;
  return {
    baseHp: Math.max(80, Math.round(fullHp * 0.5)),
    baseAtk: Math.max(8, Math.round(fullAtk * 0.5))
  };
}

// プレイヤーと同じ六角形シールド（集中パネル＋広域10枚ドーム）を生成
function createAgentShieldMeshes(root) {
  // 1. 集中シールド（正面一点・完全防御用）
  const focusedMesh = new THREE.Group();
  const hexGeo = new THREE.CylinderGeometry(0.88, 0.88, 0.06, 6);
  hexGeo.rotateX(Math.PI / 2);

  const panelMesh = new THREE.Mesh(
    hexGeo,
    new THREE.MeshBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    })
  );
  const frameMesh = new THREE.LineSegments(
    new THREE.EdgesGeometry(hexGeo),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.95 })
  );
  focusedMesh.add(panelMesh);
  focusedMesh.add(frameMesh);
  focusedMesh.position.set(0, 1.25, 1.15); // AIは+Z方向が正面
  focusedMesh.visible = false;
  root.add(focusedMesh);

  // 2. 広域シールド（全周囲10枚六角形タイル・ダメージ軽減用）
  const wideMesh = new THREE.Group();
  const tileGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.05, 6);
  tileGeo.rotateX(Math.PI / 2);
  const tileMat = new THREE.MeshBasicMaterial({
    color: 0x00ffff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false
  });
  const tileEdgeGeo = new THREE.EdgesGeometry(tileGeo);
  const tileEdgeMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85
  });

  const radius = 1.28;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const tile = new THREE.Mesh(tileGeo, tileMat);
    tile.add(new THREE.LineSegments(tileEdgeGeo, tileEdgeMat));
    tile.position.set(Math.sin(ang) * radius, 0.0, Math.cos(ang) * radius);
    tile.lookAt(0, 0, 0);
    wideMesh.add(tile);
  }
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const tile = new THREE.Mesh(tileGeo, tileMat);
    tile.add(new THREE.LineSegments(tileEdgeGeo, tileEdgeMat));
    tile.position.set(Math.sin(ang) * (radius * 0.78), 0.78, Math.cos(ang) * (radius * 0.78));
    tile.lookAt(0, 0, 0);
    wideMesh.add(tile);
  }
  wideMesh.position.y = 1.1;
  wideMesh.visible = false;
  root.add(wideMesh);

  return { focusedMesh, wideMesh };
}

export class EnemyManager {
  constructor(scene, camera, world, onToast, onDamagePopup) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.onToast = onToast || (() => {});
    this.onDamagePopup = onDamagePopup || (() => {});

    this.enemies = [];
    this.enemyProjectiles = [];
    this.hazardZones = [];
    this.activeBoss = null;
    this.enemyBeams = [];
    this.fxMeshes = [];
    // 4チームランク戦モード用状態
    this.isRankBattle = false;
    this.rankTimeLeft = 300;
    this.teams = [];
    this.killFeed = [];
    this.squadOrder = 'auto'; // 'auto'（自律） | 'regroup'（集合） | 'focus'（援護）
    this.playerFocusTarget = null;
    this.onRankMatchEnd = null;
  }

  clearAll() {
    for (const e of this.enemies) {
      if (e.laserLine) this.scene.remove(e.laserLine);
      this.scene.remove(e.root);
    }
    this.enemies = [];
    this.activeBoss = null;
    this.clearAllProjectilesAndHazards();
    this.isRankBattle = false;
    this.rankTimeLeft = 300;
    this.teams = [];
    this.killFeed = [];
    this.playerFocusTarget = null;
  }

  clearAllProjectilesAndHazards() {
    for (const p of this.enemyProjectiles) this.scene.remove(p.mesh);
    this.enemyProjectiles = [];

    for (const h of this.hazardZones) this.scene.remove(h.mesh);
    this.hazardZones = [];

    for (const b of this.enemyBeams) this.scene.remove(b.group);
    this.enemyBeams = [];

    for (const f of this.fxMeshes) this.scene.remove(f.mesh);
    this.fxMeshes = [];
  }

  spawnForFloor(floor, rivalStart) {
    this.clearAll();
    if (floor === 0 || !rivalStart) return;

    const arch = RIVAL_ARCHETYPES[(floor - 1) % RIVAL_ARCHETYPES.length];
    const tierIdx = Math.min(arch.names.length - 1, Math.floor((floor - 1) / 4));
    const rivalName = `【Rank.${floor}】${arch.names[tierIdx]}`;

    const { baseHp, baseAtk } = getHalfClearedBaseStats();
    const maxHp = Math.round(baseHp * arch.trionMult);
    const atk = Math.round(baseAtk * arch.powerMult);

    // スナイパーの場合は各マップの高所屋上からスタートさせる
    let spawnPos = rivalStart.clone();
    if (arch.role === 'sniper') {
      if (floor % 4 === 0) {
        spawnPos = new THREE.Vector3(-58, 19.5, -56); // 工業地区：北西第1工場3F屋上
      } else if (floor % 4 === 3) {
        spawnPos = new THREE.Vector3(64, 26.0, 88);   // 住宅街A：南東高層商業ビル4F屋上
      } else if (floor % 4 === 2) {
        spawnPos = new THREE.Vector3(-34, 9.2, -32);  // 夕暮れの住宅街：ランドマーク2F屋根
      } else {
        spawnPos = new THREE.Vector3(-48, 19.5, -48); // 市街地：北西ビル3F屋上
      }
    }

    const rival = this.createRivalAgent({
      name: rivalName,
      role: arch.role,
      x: spawnPos.x,
      y: spawnPos.y || 0,
      z: spawnPos.z,
      color: arch.color,
      visorColor: arch.visorColor,
      scale: 1.0,
      hp: maxHp,
      maxHp,
      aiTrion: maxHp,
      aiMaxTrion: maxHp,
      atk,
      speed: arch.speed,
      preferredDist: arch.preferredDist,
      aiReaction: Math.min(0.95, arch.aiReaction + floor * 0.015),
      floor
    });

    this.activeBoss = rival;
    this.onToast(`⚔️ ランク模擬戦開始！対戦相手：${rivalName}（${arch.title}）`);
  }

  createRivalAgent(cfg) {
    const root = new THREE.Group();
    root.position.set(cfg.x, cfg.y || 0, cfg.z);
    this.scene.add(root);

    const mat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: cfg.color,
      emissiveIntensity: 0.15,
      roughness: 0.4
    });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.9, 6, 12), mat);
    body.position.y = 0.85;
    body.castShadow = true;
    root.add(body);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3 })
    );
    head.position.y = 1.75;
    head.castShadow = true;
    root.add(head);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.12, 0.2),
      new THREE.MeshBasicMaterial({ color: cfg.visorColor })
    );
    visor.position.set(0, 1.78, 0.26);
    root.add(visor);

    // 弧月ブレード（アタッカー・オールラウンダー用）
    const swordPivot = new THREE.Group();
    swordPivot.position.set(-0.5, 1.1, 0.1);
    root.add(swordPivot);

    const bladeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 1.45, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: cfg.color, emissiveIntensity: 0.65 })
    );
    bladeMesh.position.set(0, 0.65, 0.25);
    bladeMesh.rotation.x = 0.35;
    bladeMesh.visible = cfg.role === 'attacker' || cfg.role === 'allrounder';
    swordPivot.add(bladeMesh);

    // スナイパーライフル銃身（スナイパー用）
    if (cfg.role === 'sniper') {
      const rifle = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.14, 1.9),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0xef4444, emissiveIntensity: 0.35 })
      );
      rifle.position.set(0.35, 1.35, 0.75);
      root.add(rifle);
    }

    // AIシールド（プレイヤーと同一の集中＆広域シールド）
    const { focusedMesh: focusedShieldMesh, wideMesh: wideShieldMesh } = createAgentShieldMeshes(root);
    


    // 頭上HPバー
    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 0.15),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide })
    );
    hpBg.position.y = 2.35;
    root.add(hpBg);

    const hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.34, 0.10),
      new THREE.MeshBasicMaterial({ color: cfg.color, side: THREE.DoubleSide })
    );
    hpFill.position.set(0, 2.35, 0.01);
    root.add(hpFill);
    if (this.isRankBattle) {
      hpBg.visible = false;
      hpFill.visible = false;
    }

    const agent = {
      ...cfg,
      root,
      body,
      mat,
      swordPivot,
      focusedShieldMesh,
      wideShieldMesh,
      shieldMode: 'focused', // 'focused'（集中・正面完全防御） | 'wide'（広域・全周囲45%軽減）
      shieldUntil: 0,
      cdShield: 0,
      hpBg,
      hpFill,
      hpBarWidth: 1.34,
      isBoss: !this.isRankBattle,
      isRivalAgent: true,
      teamId: cfg.teamId ?? 1,
      squadId: cfg.squadId || null,
      mainTrigger: cfg.mainTrigger || 'kogetsu',
      subTrigger: cfg.subTrigger || 'shield',
      aiLevel: cfg.aiLevel || 1.2,
      tactics: cfg.tactics || 'balanced',
      lastPos: new THREE.Vector3(cfg.x, cfg.y || 0, cfg.z),
      estVel: new THREE.Vector3(),
      customSlots: cfg.customSlots || null,
      bagwormActive: cfg.role === 'sniper' || (cfg.customSlots && Object.values(cfg.customSlots).includes('bagworm')),

      aiState: 'flank',
      aiDecisionTimer: 0.35,
      strafeSign: Math.random() < 0.5 ? 1 : -1,
      velocityY: 0,
      onGround: true,

      cdNormal: 0,
      cdSub: 0,
      cdMobility: 0,
      cdShield: 0,
      shieldUntil: 0,
      dodgeUntil: 0,
      dodgeVel: new THREE.Vector3(),
      stunUntil: 0,
      hitFlashUntil: 0,
      windupTimer: 0,
      pendingSkill: null,
      lockedAimPos: null
    };

    this.enemies.push(agent);
    return agent;
  }

  onPlayerSkillUsed(playerPos) {
    const now = performance.now();
    for (const agent of this.enemies) {
      if (!agent.isRivalAgent || agent.hp <= 0 || now < agent.stunUntil) continue;
      const dist = agent.root.position.distanceTo(playerPos);
      const reactLimit = (this.playerRef && this.playerRef.bagwormActive) ? 14 : 32;
      if (dist > reactLimit) continue;

      if (Math.random() < agent.aiReaction) {
        if (now >= agent.cdShield && agent.aiTrion >= 15) {
          this.activateAgentShield(agent, 2200);
        } else if (now >= agent.cdMobility && agent.aiTrion >= 15) {
          this.useAgentGrasshopper(agent, playerPos, 'evade');
        }
      }
    }
  }

  activateAgentShield(agent, durationMs = 3800, preferredMode = null) {
    const now = performance.now();
    if (agent.bagwormActive) agent.bagwormActive = false; // 同時起動制限
    agent.aiTrion = Math.max(0, agent.aiTrion - 15);
    agent.shieldUntil = now + durationMs;
    agent.cdShield = now + 4500;
    // 指定がなければ「狙撃・1対1は集中」「乱戦・包囲時は広域」を自動選択
    if (preferredMode) {
      agent.shieldMode = preferredMode;
    } else {
      agent.shieldMode = (this.isRankBattle && Math.random() < 0.45) ? 'wide' : 'focused';
    }
  }

  useAgentGrasshopper(agent, targetPos, mode = 'approach') {
    const now = performance.now();
    if (now < agent.cdMobility || agent.aiTrion < 10) return false;
    agent.aiTrion -= 10;
    agent.cdMobility = now + 2200;

    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 1.5, 24),
      new THREE.MeshBasicMaterial({ color: 0x48bb78, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(agent.root.position.x, agent.root.position.y + 0.1, agent.root.position.z);
    this.scene.add(pad);
    this.fxMeshes.push({ mesh: pad, life: 0.45, maxLife: 0.45 });

    const toTarget = targetPos.clone().sub(agent.root.position).setY(0).normalize();
    const right = new THREE.Vector3(-toTarget.z, 0, toTarget.x);

    if (mode === 'approach') {
      agent.dodgeVel.copy(toTarget).addScaledVector(right, agent.strafeSign * 0.55).normalize().multiplyScalar(0.42);
      agent.velocityY = 0.34;
    } else if (mode === 'highground') {
      agent.dodgeVel.copy(toTarget).multiplyScalar(0.24);
      agent.velocityY = 0.52;
    } else {
      agent.dodgeVel.copy(toTarget).multiplyScalar(-0.38).addScaledVector(right, agent.strafeSign * 0.45).normalize().multiplyScalar(0.42);
      agent.velocityY = 0.26;
    }
    agent.onGround = false;
    agent.dodgeUntil = now + 320;
    return true;
  }

  chargeAndFireAgentCube(agent, color, onFire) {
    const yaw = agent.root.rotation.y;
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const origin = agent.root.position.clone().add(new THREE.Vector3(0, 1.5, 0)).addScaledVector(forward, 0.8);

    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.42),
      new THREE.MeshBasicMaterial({ color, wireframe: true })
    );
    cube.position.copy(origin);
    this.scene.add(cube);
    this.fxMeshes.push({ mesh: cube, life: 0.35, maxLife: 0.35 });

    setTimeout(() => {
      if (agent.hp > 0) onFire(origin);
    }, 350);
  }

  clearProjectilesInRadius(centerPos, radius) {
    let removed = 0;
    this.enemyProjectiles = this.enemyProjectiles.filter((p) => {
      if (p.mesh.position.distanceTo(centerPos) <= radius) {
        this.scene.remove(p.mesh);
        removed++;
        return false;
      }
      return true;
    });
    return removed;
  }

  damageEnemy(enemy, rawDmg, opts = {}) {
    if (!enemy || enemy.hp <= 0) return false;
    const now = performance.now();
    if (opts.attackerTeamId === 0 && opts.isPlayerAttacker && enemy.teamId !== 0) {
      this.playerFocusTarget = enemy;
    }

    if (now < enemy.dodgeUntil && Math.random() < 0.45) {
      const popupPos = enemy.root.position.clone().add(new THREE.Vector3(0, 2.0, 0));
      this.onDamagePopup(popupPos, 'DODGE', false);
      return false;
    }

    let dmg = Math.round(rawDmg);

    if (now < enemy.shieldUntil && !opts.ignoreShield) {
      const attackerPos = opts.attackerPos || opts.playerPos || null;
      if (enemy.shieldMode === 'focused' && attackerPos) {
        // AIの正面ベクトル（+Z基準）
        const yaw = enemy.root.rotation.y;
        const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
        const toAttacker = attackerPos.clone().sub(enemy.root.position).setY(0).normalize();
        if (forward.dot(toAttacker) > 0.35) {
          const shieldPos = enemy.root.position.clone()
            .add(new THREE.Vector3(0, 1.25, 0))
            .addScaledVector(forward, 1.15);
          this.world.spawnHitSpark(shieldPos, 0x00ffff, 14);
          if ((opts.shieldBreakMult || 1.0) > 1.2) {
            enemy.shieldUntil -= 850 * (opts.shieldBreakMult - 1.0);
            if (performance.now() >= enemy.shieldUntil) {
              this.onDamagePopup(shieldPos, 'SHIELD BREAK!', true);
            } else {
              this.onDamagePopup(shieldPos, 'BLOCK', false);
              return false;
            }
          } else {
            this.onDamagePopup(shieldPos, 'BLOCK', false);
            return false;
          }
        }
      } else {
        // 広域シールド（全周囲ダメージ45%軽減）
        dmg = Math.max(1, Math.round(dmg * 0.55));
        this.world.spawnHitSpark(enemy.root.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x00ffff);
      }
    } else if (enemy.isRivalAgent && now >= enemy.cdShield && enemy.aiTrion >= 15 && Math.random() < enemy.aiReaction * 0.45) {
      this.activateAgentShield(enemy, 3800, 'focused');
    }
    

    enemy.hp = Math.max(0, enemy.hp - dmg);
    enemy.hitFlashUntil = now + 90;

    if (opts.stunMs) {
      enemy.stunUntil = Math.max(enemy.stunUntil, now + opts.stunMs);
      enemy.aiState = 'flank';
      if (enemy.laserLine) enemy.laserLine.visible = false;
    }

    const popupPos = enemy.root.position.clone().add(new THREE.Vector3(0, 2.0, 0));
    this.onDamagePopup(popupPos, dmg, opts.isCrit || false);
    this.world.spawnHitSpark(popupPos, opts.color || 0x00ffff);

    const ratio = Math.max(0, enemy.hp / enemy.maxHp);
    enemy.hpFill.scale.x = Math.max(0.001, ratio);
    enemy.hpFill.position.x = -(1 - ratio) * (enemy.hpBarWidth * 0.5);

    if (enemy.hp <= 0) {
      this.killEnemy(enemy, {
        attackerTeamId: opts.attackerTeamId ?? 0,
        attackerName: opts.attackerName || 'プレイヤー'
      });
      return true;
    }
    return false;
  }

  killEnemy(enemy, killerInfo = {}) {
    const pos = enemy.root.position.clone();

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 32, 16),
      new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.9 })
    );
    beam.position.set(pos.x, 16, pos.z);
    this.scene.add(beam);
    this.fxMeshes.push({ mesh: beam, life: 0.75, maxLife: 0.75 });

    this.scene.remove(enemy.root);
    this.enemies = this.enemies.filter((e) => e !== enemy);

    // 4チームランク戦のスコア加算（敵チーム撃破のみ +1PT / 味方誤射・自滅は +0PT）
    if (this.isRankBattle) {
      const victimTeamId = enemy.teamId ?? 1;
      const killerTeamId = killerInfo.attackerTeamId;
      const victimTeam = this.teams[victimTeamId];
      const killerTeam = killerTeamId != null ? this.teams[killerTeamId] : null;

      if (killerTeam && killerTeamId !== victimTeamId) {
        killerTeam.points += 1;
        killerTeam.kills = (killerTeam.kills || 0) + 1;
        this.pushKillFeed(
          `💥 [${killerTeam.name.slice(0, 2)}] ${killerInfo.attackerName} → ${enemy.name} ベイルアウト (+1 PT)`,
          killerTeam.color
        );
      } else {
        this.pushKillFeed(
          `${enemy.name} がベイルアウト`,
          victimTeam ? victimTeam.color : '#cbd5e0'
        );
      }
      this.checkRankBattleEnd(this.playerRef && this.playerRef.trion > 0);
      return;
    }
    if (this.activeBoss === enemy) {
      this.activeBoss = null;
      this.clearAllProjectilesAndHazards();
      this.world.unlockExitPortal();
    }

    const expGain = EXP_PER_KILL * 8;
    const ptsGain = pointsFor(enemy.floor, true);
    PLAYER.exp += expGain;
    PLAYER.points += ptsGain;
    state.exsGauge = Math.min(EXS_GAUGE_MAX, state.exsGauge + 40);

    while (PLAYER.exp >= expNeed(PLAYER.lv)) {
      PLAYER.exp -= expNeed(PLAYER.lv);
      PLAYER.lv++;
      PLAYER.pts += 3;
      SQUAD_MEMBERS.forEach((m) => { m.pts = (m.pts || 0) + 3; });
      this.onToast(`🎉 隊員ランクUP! Lv.${PLAYER.lv} (強化Pt +3)`);
    }

    SAVE.cleared = Math.max(SAVE.cleared, enemy.floor);
    this.onToast(`🏆 目標ベイルアウト確認！功績 +${ptsGain} PTS ＆ EXS+40%`);
    saveGame();
  }

  fireAgentOrb(agent, originPos, dir, speed = 0.52, dmgMult = 1.0, opts = {}) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(opts.radius || 0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color: opts.color || agent.color })
    );
    mesh.position.copy(originPos);
    this.scene.add(mesh);

    this.enemyProjectiles.push({
      mesh,
      vel: dir.clone().multiplyScalar(speed),
      atk: Math.round(agent.atk * dmgMult),
      life: opts.life || 2.8,
      homing: !!opts.homing,
      isExplosive: !!opts.isExplosive,
      attackerTeamId: agent.teamId ?? 1,
      attackerName: agent.name,
      shooterAgent: agent
    });
  }

  swingAgentBlade(agent) {
    agent.swordPivot.rotation.x = 1.4;
    let t = 0;
    const anim = () => {
      t += 0.2;
      if (t >= 1) {
        agent.swordPivot.rotation.x = 0;
        return;
      }
      agent.swordPivot.rotation.x = THREE.MathUtils.lerp(1.4, -1.1, t);
      requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
  }

  // ---- 人型隊員AIの戦術思考・行動ルーチン（4チーム乱戦＆味方指示対応） ----
  updateRivalAgent(agent, dt, player) {
    const gunDistMap = {
      shotgun: 9.0,
      submachine_gun: 12.5,
      handgun: 13.5,
      assault_rifle: 18.0,
      grenade_gun: 22.0
    };
    const activePrefDist = gunDistMap[agent.mainTrigger] || agent.preferredDist;
    const now = performance.now();
    const aPos = agent.root.position;
    const myTeam = agent.teamId ?? 1;

    const shieldActive = now < agent.shieldUntil;
    if (agent.focusedShieldMesh) {
      agent.focusedShieldMesh.visible = shieldActive && agent.shieldMode === 'focused';
    }
    if (agent.wideShieldMesh) {
      agent.wideShieldMesh.visible = shieldActive && agent.shieldMode === 'wide';
      if (agent.wideShieldMesh.visible) {
        agent.wideShieldMesh.rotation.y += dt * 2.2;
      }
    }

    agent.aiTrion = Math.min(agent.aiMaxTrion, agent.aiTrion + agent.aiMaxTrion * 0.015 * dt);

    if (now < agent.stunUntil) {
      return;
    }
    // スナイパーのバッグワーム自動再装着（発砲後3.5秒経過かつトリオン漏出中でなければ再装着）
    if (agent.role === 'sniper' && !agent.bagwormActive && (agent.hp / agent.maxHp) > 0.30 && now > (agent.snipeExposeUntil || 0)) {
      agent.bagwormActive = true;
    }

    // 飛来弾を検知して自動シールド（プレイヤー弾＋他チーム弾の両方を検知）
    if (now >= agent.cdShield && now >= agent.shieldUntil && agent.aiTrion >= 15) {
      const incoming = [
        ...(player ? player.projectiles : []),
        ...this.enemyProjectiles.filter((ep) => ep.attackerTeamId !== myTeam)
      ];
      for (const proj of incoming) {
        if (proj.mesh.position.distanceTo(aPos) < 6.5 && Math.random() < agent.aiReaction * 0.25) {
          this.activateAgentShield(agent, 2000);
          break;
        }
      }
    }

    // ターゲット選定（敵3チーム or 味方AIのターゲット）
    const targetInfo = this.isRankBattle
      ? this.selectTargetForAgent(agent, player)
      : (player && player.trion > 0 ? { pos: player.root.position, entity: player, isPlayer: true } : null);

    // 味方AI（teamId === 0）で「集合」指示中、または周囲に敵がいない場合はプレイヤーへ合流・随伴
    const isAllyRegroup = this.isRankBattle && myTeam === 0 && this.squadOrder === 'regroup' && player && player.trion > 0 && !player.isSpectating;
    const targetPos = (isAllyRegroup || !targetInfo)
      ? (player && player.trion > 0 && !player.isSpectating ? player.root.position : aPos.clone().add(new THREE.Vector3(Math.sin(agent.strafeSign), 0, Math.cos(agent.strafeSign))))
      : targetInfo.pos;

    const toTarget = targetPos.clone().sub(aPos);
    const horizDist = Math.hypot(toTarget.x, toTarget.z);
    const dirHoriz = horizDist > 0.01
      ? new THREE.Vector3(toTarget.x, 0, toTarget.z).normalize()
      : new THREE.Vector3(0, 0, 1);

    agent.root.rotation.y = Math.atan2(dirHoriz.x, dirHoriz.z);

    // 大技・狙撃の照準溜め中
    if (agent.aiState === 'windup') {
      agent.windupTimer -= dt;
      agent.mat.emissiveIntensity = 0.85;

      // レーザー線は出さず、裏側で静かに照準だけを合わせる
      if (agent.pendingSkill === 'snipe' && agent.windupTimer > 0.22) {
        agent.lockedAimPos = targetPos.clone().add(new THREE.Vector3(0, 1.15, 0));
      }

      if (agent.windupTimer <= 0) {
        agent.mat.emissiveIntensity = 0.15;
        agent.aiState = 'engage';
        this.executeAgentSubSkill(agent, targetPos, dirHoriz);
      }
      this.applyAgentPhysics(agent, new THREE.Vector3());
      return;
    }

    
    // 敵が見つからない（全敵バッグワーム隠密中など）の巡回・味方合流行動
    if (!targetInfo && !isAllyRegroup) {
      const patrolRight = new THREE.Vector3(-dirHoriz.z, 0, dirHoriz.x).multiplyScalar(agent.strafeSign);
      this.applyAgentPhysics(agent, patrolRight.multiplyScalar(agent.speed * 0.55));
      return;
    }

    agent.aiDecisionTimer -= dt;
    if (agent.cachedLOS === undefined || agent.aiDecisionTimer <= 0) {
      agent.cachedLOS = this.world.hasLineOfSight(aPos, targetPos);
    }
    const hasLOS = agent.cachedLOS;

    if (agent.aiDecisionTimer <= 0) {
      agent.aiDecisionTimer = 0.35 + Math.random() * 0.25;
      if (Math.random() < 0.35) agent.strafeSign *= -1;

      if (isAllyRegroup) {
        agent.aiState = horizDist > 6.0 ? 'flank' : 'engage';
      } else if (agent.role === 'sniper') {
        if (horizDist < 15.0 && now >= agent.cdMobility) {
          this.useAgentGrasshopper(agent, targetPos, 'evade');
          agent.aiState = 'evade';
        } else if (aPos.y < 10.0 && now >= agent.cdMobility) {
          this.useAgentGrasshopper(agent, targetPos, 'highground');
          agent.aiState = 'engage';
        } else if (!hasLOS) {
          agent.aiState = 'flank';
        } else {
          agent.aiState = 'engage';
        }
      } else if (!hasLOS && horizDist > 7.0) {
        agent.aiState = 'flank';
      } else if (agent.role === 'shooter' && horizDist < 8.5) {
        agent.aiState = 'evade';
        if (now >= agent.cdMobility) this.useAgentGrasshopper(agent, targetPos, 'evade');
      } else if (agent.role === 'attacker' && horizDist > 9.0 && hasLOS && now >= agent.cdMobility) {
        this.useAgentGrasshopper(agent, targetPos, 'approach');
        agent.aiState = 'engage';
      } else if (targetPos.y > aPos.y + 2.2 && now >= agent.cdMobility) {
        this.useAgentGrasshopper(agent, targetPos, 'highground');
      } else {
        agent.aiState = 'engage';
      }
    }

    let moveVec = new THREE.Vector3();
    if (now < agent.dodgeUntil) {
      moveVec.copy(agent.dodgeVel);
    } else {
      const right = new THREE.Vector3(-dirHoriz.z, 0, dirHoriz.x).multiplyScalar(agent.strafeSign);

      if (isAllyRegroup) {
        // 集合指示中：プレイヤーの半径4.5m以内に寄る
        const fFactor = horizDist > 4.5 ? 0.95 : 0;
        moveVec.copy(dirHoriz).multiplyScalar(fFactor).addScaledVector(right, 0.45).normalize().multiplyScalar(agent.speed * 1.15);
      } else if (agent.aiState === 'flank') {
        moveVec.copy(dirHoriz).multiplyScalar(0.75).addScaledVector(right, 0.65).normalize().multiplyScalar(agent.speed * 1.1);
      } else if (agent.aiState === 'evade') {
        moveVec.copy(dirHoriz).multiplyScalar(-0.85).addScaledVector(right, 0.55).normalize().multiplyScalar(agent.speed * 1.05);
      } else {
        const diff = horizDist - activePrefDist;
        const forwardFactor = Math.abs(diff) < 2.0 ? 0 : Math.sign(diff) * 0.7;
        moveVec.copy(dirHoriz).multiplyScalar(forwardFactor).addScaledVector(right, 0.85).normalize().multiplyScalar(agent.speed);
      }
    }

    this.applyAgentPhysics(agent, moveVec);

    // 攻撃実行（集合指示中でも視線が通る敵がいれば迎撃する）
    const combatTarget = targetInfo;
    if (combatTarget) {
      const cPos = combatTarget.pos;
      const cDist = Math.hypot(cPos.x - aPos.x, cPos.z - aPos.z);
      const cDir = cDist > 0.01 ? new THREE.Vector3(cPos.x - aPos.x, 0, cPos.z - aPos.z).normalize() : dirHoriz;
      if (this.world.hasLineOfSight(aPos, cPos) || cDist <= 5.0) {
        this.tryAgentAttack(agent, now, cDist, cPos, cDir, combatTarget);
      }
    }
  }

  tryAgentAttack(agent, now, dist, pPos, dirHoriz, combatTarget = null) {
    const lv = agent.aiLevel || 1.2;
    const cdMult = Math.max(0.45, 1.15 - lv * 0.26);

    // 1. スナイパー専用狙撃
    if (agent.role === 'sniper') {
      if (now >= agent.cdNormal && dist <= 78.0 && agent.aiTrion >= 15) {
        agent.aiTrion -= 15;
        agent.cdNormal = now + Math.round(3000 * cdMult);
        agent.aiState = 'windup';
        agent.windupTimer = Math.max(0.45, 0.85 * cdMult);
        agent.pendingSkill = 'snipe';
        agent.lockedAimPos = pPos.clone().add(new THREE.Vector3(0, 1.15, 0));
      }
      return;
    }

    // 2. 固有サブトリガー発動（旋空・マンティス・バイパー・ハウンド・メテオラ・エスクード）
    if (now >= agent.cdSub && agent.aiTrion >= 18) {
      const sub = agent.subTrigger;
      if (sub === 'escudo' && dist < 18 && agent.hp < agent.maxHp * 0.75) {
        agent.aiTrion -= 18;
        agent.cdSub = now + 5500;
        this.spawnAgentEscudo(agent, dirHoriz);
        return;
      }
      if ((sub === 'senku' || sub === 'mantis') && dist <= 32.0) {
        agent.aiTrion -= 18;
        agent.cdSub = now + Math.round(3400 * cdMult);
        this.executeAgentSubSkill(agent, pPos, dirHoriz);
        return;
      }
      if ((sub === 'viper' || sub === 'meteora' || sub === 'hound') && dist <= 36.0) {
        agent.aiTrion -= 18;
        agent.cdSub = now + Math.round(3200 * cdMult);
        this.executeAgentSubSkill(agent, pPos, dirHoriz);
        return;
      }
    }

    // 3. 通常攻撃（近接斬撃 or 偏差射撃バースト）
    if (now >= agent.cdNormal) {
      if (agent.role !== 'shooter' && dist <= 4.2) {
        agent.cdNormal = now + Math.round(520 * cdMult);
        this.swingAgentBlade(agent);

        const arc = new THREE.Mesh(
          new THREE.RingGeometry(1.4, 4.2, 20, 1, -Math.PI * 0.35, Math.PI * 0.7),
          new THREE.MeshBasicMaterial({ color: agent.color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
        );
        arc.position.copy(agent.root.position).add(new THREE.Vector3(0, 1.1, 0));
        arc.rotation.x = -Math.PI / 2;
        arc.rotation.z = -agent.root.rotation.y + Math.PI / 2;
        this.scene.add(arc);
        this.fxMeshes.push({ mesh: arc, life: 0.18, maxLife: 0.18 });

        if (combatTarget && combatTarget.isPlayer && this.playerRef) {
          if (this.playerRef.root.position.distanceTo(agent.root.position) <= 4.4) {
            this.playerRef.receiveEnemyAttack(agent.atk, agent.root.position);
          }
        } else if (combatTarget && combatTarget.entity && combatTarget.entity.hp > 0) {
          if (combatTarget.entity.root.position.distanceTo(agent.root.position) <= 4.4) {
            this.damageEnemy(combatTarget.entity, agent.atk, {
              color: agent.color,
              attackerTeamId: agent.teamId ?? 1,
              attackerName: agent.name
            });
          }
        }
      } else if (dist <= 38.0 && agent.aiTrion >= 5) {
        const gun = agent.mainTrigger;
        const isGun = ['assault_rifle', 'submachine_gun', 'shotgun', 'handgun', 'grenade_gun'].includes(gun);
        agent.aiTrion -= 5;

        const gunCdMap = {
          submachine_gun: 260,
          handgun: 320,
          assault_rifle: 460,
          shotgun: 720,
          grenade_gun: 950
        };
        agent.cdNormal = now + Math.round((gunCdMap[gun] || (agent.role === 'shooter' ? 620 : 920)) * cdMult);

        const fireGunNow = (origin) => {
          const liveEntity = combatTarget?.entity;
          const livePos = (combatTarget?.isPlayer ? this.playerRef?.root.position : liveEntity?.root?.position) || pPos;
          const leadOffset = liveEntity?.estVel ? liveEntity.estVel.clone().multiplyScalar(Math.min(18, dist * 0.42)) : new THREE.Vector3();
          const targetHead = livePos.clone().add(leadOffset).add(new THREE.Vector3(0, 1.15, 0));
          const aimDir = targetHead.sub(origin).normalize();

          if (gun === 'shotgun' && dist <= 18.0) {
            for (let i = 0; i < 7; i++) {
              const off = ((i - 3) / 3) * 0.16;
              const d = aimDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
              this.fireAgentOrb(agent, origin, d, 1.35, 0.34, { radius: 0.12, color: 0xfacc15, life: 0.75 });
            }
          } else if (gun === 'handgun') {
            this.fireAgentOrb(agent, origin, aimDir, 1.65, 0.88, { radius: 0.14, color: 0xf97316, life: 1.1 });
          } else if (gun === 'submachine_gun') {
            const off = (Math.random() - 0.5) * 0.08;
            const d = aimDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
            this.fireAgentOrb(agent, origin, d, 1.25, 0.48, { radius: 0.13, color: 0x00ffff, life: 1.2 });
          } else if (gun === 'grenade_gun') {
            this.fireAgentOrb(agent, origin, aimDir, 0.88, 1.05, { radius: 0.24, color: 0xff4500, isExplosive: true, life: 1.8 });
          } else {
            // 突撃銃 / シューター
            const burstCount = gun === 'assault_rifle' ? 3 : (lv >= 1.6 ? 5 : 3);
            for (let i = 0; i < burstCount; i++) {
              setTimeout(() => {
                if (agent.hp > 0) {
                  this.fireAgentOrb(agent, origin, aimDir, 1.25, 0.56, { radius: 0.14, color: agent.color, life: 1.4 });
                }
              }, i * 48);
            }
          }
        };

        if (isGun) {
          const yaw = agent.root.rotation.y;
          const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
          const muzzle = agent.root.position.clone().add(new THREE.Vector3(0, 1.42, 0)).addScaledVector(forward, 0.65);
          this.world.spawnHitSpark(muzzle, 0x38bdf8, 4);
          fireGunNow(muzzle);
        } else {
          this.chargeAndFireAgentCube(agent, agent.color, fireGunNow);
        }
      }
    }
  }

  executeAgentSubSkill(agent, pPos, dirHoriz) {
    const skill = agent.pendingSkill;
    if (skill === 'snipe') {
      const origin = agent.root.position.clone().add(new THREE.Vector3(0, 1.45, 0));
      const targetPt = agent.lockedAimPos || pPos.clone().add(new THREE.Vector3(0, 1.15, 0));
      const aimDir = targetPt.clone().sub(origin).normalize();

      // 狙撃発砲によるバッグワーム一時解除（2.0秒間レーダーに露出）
      agent.bagwormActive = false;
      agent.snipeExposeUntil = performance.now() + 2000;

      // 発砲煙＆白い弾道トレイル（2.2秒間空間に残留）
      this.world.spawnHitSpark(origin, 0xf8fafc, 10);
      this.spawnSnipeTrail(origin, origin.clone().addScaledVector(aimDir, 85));

      this.fireAgentOrb(agent, origin, aimDir, 2.2, 1.85, { radius: 0.20, color: 0xffffff, life: 2.5 });
    } else if (skill === 'senku') {
      this.swingAgentBlade(agent);
      const origin = agent.root.position.clone().add(new THREE.Vector3(0, 1.1, 0));
      this.fireAgentOrb(agent, origin, dirHoriz, 0.78, 1.55, { radius: 0.55, color: 0x48bb78, life: 1.2 });
    } else if (skill === 'mantis') {
      this.swingAgentBlade(agent);
      const origin = agent.root.position.clone().add(new THREE.Vector3(0, 1.1, 0));
      [-0.22, 0.22].forEach((off) => {
        const d = dirHoriz.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
        this.fireAgentOrb(agent, origin, d, 0.95, 1.25, { radius: 0.24, color: 0x00ffff, homing: true, life: 0.7 });
      });
    } else if (skill === 'viper') {
      this.chargeAndFireAgentCube(agent, 0x00ffff, (origin) => {
        for (let i = 0; i < 5; i++) {
          const off = (i - 2) * 0.22;
          const d = dirHoriz.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
          this.fireAgentOrb(agent, origin, d, 0.52, 0.65, { radius: 0.17, color: 0x00ffff, homing: true });
        }
      });
    } else if (skill === 'meteora') {
      this.chargeAndFireAgentCube(agent, 0xff4500, (origin) => {
        for (let i = 0; i < 3; i++) {
          const off = (i - 1) * 0.16;
          const d = dirHoriz.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
          this.fireAgentOrb(agent, origin, d, 0.56, 0.95, { radius: 0.26, color: 0xff4500, isExplosive: true });
        }
      });
    } else if (skill === 'hound') {
      this.chargeAndFireAgentCube(agent, 0x63b3ed, (origin) => {
        for (let i = 0; i < 6; i++) {
          const off = (i - 2.5) * 0.15;
          const d = dirHoriz.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), off);
          this.fireAgentOrb(agent, origin, d, 0.50, 0.55, { radius: 0.16, color: 0x63b3ed, homing: true });
        }
      });
    }
  }

  spawnAgentEscudo(agent, dirHoriz) {
    const right = new THREE.Vector3(-dirHoriz.z, 0, dirHoriz.x);
    const center = agent.root.position.clone().addScaledVector(dirHoriz, 2.6);
    [-1.6, 0, 1.6].forEach((offset) => {
      const pos = center.clone().addScaledVector(right, offset);
      if (!this.world.isBlockedForEntity(pos.x, pos.z, 0.6, agent.root.position.y)) {
        this.world.addDestructibleBlock(pos.x, agent.root.position.y + 0.8, pos.z, 0x00ffff, 70);
        this.world.addDestructibleBlock(pos.x, agent.root.position.y + 2.4, pos.z, 0x00ffff, 70);
      }
    });
  }

  applyAgentPhysics(agent, moveVec) {
    const pos = agent.root.position;
    const nextX = pos.x + moveVec.x;
    const nextZ = pos.z + moveVec.z;

    if (!this.world.isBlockedForEntity(nextX, pos.z, 0.45, pos.y)) pos.x = nextX;
    if (!this.world.isBlockedForEntity(pos.x, nextZ, 0.45, pos.y)) pos.z = nextZ;

    agent.velocityY -= 0.014;
    pos.y += agent.velocityY;
    const groundY = this.world.getGroundHeightAt(pos.x, pos.z, pos.y);
    if (pos.y <= groundY) {
      pos.y = groundY;
      agent.velocityY = 0;
      agent.onGround = true;
    } else {
      agent.onGround = false;
    }
  }

  update(dt, player) {
    if (this.isRankBattle) {
      this.rankTimeLeft = Math.max(0, this.rankTimeLeft - dt);
      this.checkRankBattleEnd(player && player.trion > 0 && !player.isSpectating);
    }
    this.playerRef = player;
    const now = performance.now();
    const pPos = player.root.position;

    for (const enemy of [...this.enemies]) {
      if (!this.isRankBattle) {
        enemy.hpBg.lookAt(this.camera.position);
        enemy.hpFill.lookAt(this.camera.position);
      }

      // AIのトリオン漏出（残HP 30%以下で毎秒2.5%減少＆バッグワーム無効化）
      if (enemy.hp > 0 && enemy.hp / enemy.maxHp <= 0.30) {
        enemy.hp = Math.max(1, enemy.hp - enemy.maxHp * 0.025 * dt);
        enemy.bagwormActive = false;
        if (Math.random() < 0.25) {
          this.world.spawnHitSpark(enemy.root.position.clone().add(new THREE.Vector3(0, 1.0, 0)), enemy.color, 1);
        }
      }

      if (now < enemy.hitFlashUntil) {
        enemy.mat.emissive.setHex(0xffffff);
        enemy.mat.emissiveIntensity = 0.85;
      } else if (enemy.aiState !== 'windup') {
        enemy.mat.emissive.setHex(enemy.color);
        enemy.mat.emissiveIntensity = 0.15;
      }

      enemy.estVel.subVectors(enemy.root.position, enemy.lastPos);
      enemy.lastPos.copy(enemy.root.position);
      if (enemy.isRivalAgent) {
        this.updateRivalAgent(enemy, dt, player);
      }
    }

    this.fxMeshes = this.fxMeshes.filter((fx) => {
      fx.life -= dt;
      if (fx.mesh.material) {
        fx.mesh.material.opacity = Math.max(0, (fx.life / fx.maxLife) * 0.85);
      }
      if (fx.life <= 0) {
        this.scene.remove(fx.mesh);
        return false;
      }
      return true;
    });

    this.enemyProjectiles = this.enemyProjectiles.filter((p) => {
      p.life -= dt;
      if (p.homing) {
        let bestTargetPos = null;
        let minD = 999;
        // 敵チームの弾ならプレイヤーも候補に入れる
        if (p.attackerTeamId !== 0 && player && player.trion > 0 && !player.isSpectating) {
          const dp = pPos.distanceTo(p.mesh.position);
          if (dp < minD) { minD = dp; bestTargetPos = pPos; }
        }
        for (const e of this.enemies) {
          if (e.hp <= 0 || (e.teamId ?? 1) === p.attackerTeamId) continue;
          const de = e.root.position.distanceTo(p.mesh.position);
          if (de < minD) { minD = de; bestTargetPos = e.root.position; }
        }
        if (bestTargetPos) {
          const target = bestTargetPos.clone().add(new THREE.Vector3(0, 1.1, 0));
          const toT = target.sub(p.mesh.position).normalize();
          const spd = p.vel.length();
          p.vel.lerp(toT.multiplyScalar(spd), 0.12).normalize().multiplyScalar(spd);
        }
      }
      p.mesh.position.add(p.vel);

      // プレイヤーへの命中判定（自軍AIの弾はプレイヤーに当たらない）
      if (p.attackerTeamId !== 0 && !player.isSpectating) {
        const dPlayer = p.mesh.position.distanceTo(pPos.clone().add(new THREE.Vector3(0, 1.1, 0)));
        if (dPlayer < (p.isExplosive ? 2.4 : 0.85)) {
          if (p.isExplosive) {
            this.world.spawnHitSpark(p.mesh.position, 0xff4500);
          }
          player.receiveEnemyAttack(p.atk, p.mesh.position);
          this.scene.remove(p.mesh);
          return false;
        }
      }

      // AIエージェントへの命中判定（同チームは貫通）
      let hitAgent = false;
      for (const targetAgent of [...this.enemies]) {
        if (targetAgent === p.shooterAgent || targetAgent.hp <= 0) continue;
        if ((targetAgent.teamId ?? 1) === p.attackerTeamId) continue;
        const dAgent = p.mesh.position.distanceTo(targetAgent.root.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
        if (dAgent < (p.isExplosive ? 2.4 : 0.85)) {
          if (p.isExplosive) this.world.spawnHitSpark(p.mesh.position, 0xff4500);
          this.damageEnemy(targetAgent, p.atk, {
            color: p.attackerTeamId === 0 ? 0x00ffff : 0xff4466,
            attackerTeamId: p.attackerTeamId,
            attackerName: p.attackerName
          });
          this.scene.remove(p.mesh);
          hitAgent = true;
          break;
        }
      }
      if (hitAgent) return false;

      // 破壊可能オブジェクト（車・自販機・エスクード等）への着弾判定（周辺グリッドのみ検索）
      const nearbyWalls = this.world.queryNearbyWalls(p.mesh.position.x, p.mesh.position.z, 2.5);
      for (const wall of nearbyWalls) {
        const hx = wall.userData.halfX || 0.8;
        const hy = wall.userData.halfY || 0.8;
        const hz = wall.userData.halfZ || 0.8;
        if (
          Math.abs(p.mesh.position.x - wall.position.x) < hx + 0.2 &&
          Math.abs(p.mesh.position.y - wall.position.y) < hy + 0.2 &&
          Math.abs(p.mesh.position.z - wall.position.z) < hz + 0.2
        ) {
          if (wall.userData.destructible) {
            this.world.damageBlock(wall, p.atk, p.mesh.position);
          } else {
            this.world.spawnHitSpark(p.mesh.position, 0x00ffff, 5);
          }
          if (p.isExplosive && p.attackerTeamId !== 0 && p.mesh.position.distanceTo(pPos) <= 3.5) {
            player.receiveEnemyAttack(Math.round(p.atk * 0.7), p.mesh.position);
          }
          this.scene.remove(p.mesh);
          return false;
        }
      }

      if (p.life <= 0 || p.mesh.position.y <= 0) {
        this.scene.remove(p.mesh);
        return false;
      }
      return true;
    });
  }
  // 訓練室（模擬戦）用のカスタム敵スポーン（1〜4人チーム戦対応）
  spawnTrainingMatch(enemySpawns, count = 2, rankTier = 2) {
    this.clearAll();

    const spawns = (enemySpawns && enemySpawns.length > 0)
      ? enemySpawns
      : [new THREE.Vector3(0, 0, -40)];

    for (let i = 0; i < count; i++) {
      const arch = RIVAL_ARCHETYPES[(rankTier - 1 + i) % RIVAL_ARCHETYPES.length];
      const tierIdx = Math.min(arch.names.length - 1, Math.floor((rankTier - 1) / 4));
      const rivalName = `【模擬.${i + 1}】${arch.names[tierIdx]}`;
      const pos = spawns[i % spawns.length].clone();
      pos.x += (i - (count - 1) / 2) * 3.5;

      const baseTrion = 300 + (rankTier - 1) * 90;
      const maxHp = Math.round(baseTrion * arch.trionMult);
      const atk = Math.round((22 + (rankTier - 1) * 5) * arch.powerMult);

      const agent = this.createRivalAgent({
        name: rivalName,
        role: arch.role,
        x: pos.x,
        y: pos.y || 0,
        z: pos.z,
        color: arch.color,
        visorColor: arch.visorColor,
        scale: 1.0,
        hp: maxHp,
        maxHp,
        aiTrion: maxHp,
        aiMaxTrion: maxHp,
        atk,
        speed: arch.speed,
        preferredDist: arch.preferredDist,
        aiReaction: Math.min(0.95, arch.aiReaction + rankTier * 0.015),
        floor: rankTier
      });
      if (i === 0) this.activeBoss = agent;
    }
  }
  setSquadOrder(order) {
    this.squadOrder = order;
    const labels = {
      auto: '🧭 部隊指示：【自律行動】（ポジション別セオリー連携）',
      regroup: '🛡️ 部隊指示：【集合】（プレイヤー周囲へ合流・随伴）',
      focus: '🎯 部隊指示：【集中援護】（プレイヤーの攻撃対象に火力集中）'
    };
    this.onToast(labels[order] || order);
  }

  cycleSquadOrder() {
    const orderList = ['auto', 'regroup', 'focus'];
    const next = orderList[(orderList.indexOf(this.squadOrder) + 1) % orderList.length];
    this.setSquadOrder(next);
  }

  pushKillFeed(text, color = '#00ffff') {
    this.killFeed.unshift({ text, color, time: performance.now() });
    if (this.killFeed.length > 5) this.killFeed.pop();
  }

  // 4チームランク戦（3人×4チーム＝計12人）の開始セットアップ
  spawnFourTeamRankMatch(enemySpawns, playerStart, rankTier = 3, onRankMatchEnd = null) {
    this.clearAll();
    this.isRankBattle = true;
    this.rankTimeLeft = 300;
    this.squadOrder = 'auto';
    this.playerFocusTarget = null;
    this.onRankMatchEnd = onRankMatchEnd;

    const rivals = pickMatchOpponents();
    this.teams = [
      { id: 0, squadId: 'player', name: '自部隊（プレイヤー隊）', color: '#00ffff', hex: 0x00ffff, points: 0, kills: 0, alive: 3 },
      ...rivals.map((sq, idx) => ({
        id: idx + 1,
        squadId: sq.id,
        name: sq.name,
        color: '#' + sq.color.toString(16).padStart(6, '0'),
        hex: sq.color,
        points: 0,
        kills: 0,
        alive: sq.members.length
      }))
    ];

    let spawnCursor = 0;
    const takeNextSpawn = () => {
      const pt = enemySpawns[spawnCursor % enemySpawns.length] || new THREE.Vector3(0, 0, 0);
      spawnCursor++;
      return pt;
    };

    const { baseHp, baseAtk } = getHalfClearedBaseStats();
    SQUAD_MEMBERS.forEach((m) => {
      const arch = RIVAL_ARCHETYPES.find((a) => a.role === m.role) || RIVAL_ARCHETYPES[0];
      const maxHp = Math.max(allyMaxTrion(m), Math.round(baseHp * arch.trionMult));
      const atk = Math.max(Math.round(allyAtkTotal(m) * 0.72), Math.round(baseAtk * arch.powerMult));
      const sp = takeNextSpawn();

      this.createRivalAgent({
        name: m.name,
        role: m.role,
        teamId: 0,
        squadId: 'player',
        teamColorHex: 0x00ffff,
        customSlots: { ...m.slots },
        x: sp.x, y: sp.y || 0, z: sp.z,
        color: 0x00ffff, visorColor: 0x00ffff, scale: 1.0,
        hp: maxHp, maxHp, aiTrion: maxHp, aiMaxTrion: maxHp,
        atk, speed: arch.speed, preferredDist: arch.preferredDist,
        aiReaction: 0.94, aiLevel: 1.45, floor: rankTier
      });
    });

    rivals.forEach((squad, sIdx) => {
      const tId = sIdx + 1;
      squad.members.forEach((m) => {
        const arch = RIVAL_ARCHETYPES.find((a) => a.role === m.role) || RIVAL_ARCHETYPES[0];
        const maxHp = Math.round(baseHp * (m.hpMult || 1.0) * (0.85 + squad.aiLevel * 0.25));
        const atk = Math.round(baseAtk * arch.powerMult * (0.85 + squad.aiLevel * 0.22));
        const sp = takeNextSpawn();

        this.createRivalAgent({
          name: `${squad.name.split('（')[0]}・${m.name}`,
          role: m.role,
          teamId: tId,
          squadId: squad.id,
          teamColorHex: squad.color,
          mainTrigger: m.main,
          subTrigger: m.sub,
          aiLevel: squad.aiLevel,
          tactics: squad.tactics,
          x: sp.x, y: sp.y || 0, z: sp.z,
          color: squad.color, visorColor: arch.visorColor, scale: 1.0,
          hp: maxHp, maxHp, aiTrion: maxHp, aiMaxTrion: maxHp,
          atk,
          speed: arch.speed * (0.92 + squad.aiLevel * 0.08),
          preferredDist: arch.preferredDist,
          aiReaction: Math.min(0.98, 0.86 + squad.aiLevel * 0.05),
          floor: rankTier
        });
      });
    });

    this.activeBoss = null;
    this.onToast(`⚔️ ランク戦開始！対戦：${rivals.map((r) => r.name).join(' / ')}`);
  }
  checkRankBattleEnd(playerAlive) {
    if (!this.isRankBattle) return;
    const aliveCounts = [0, 0, 0, 0];
    if (playerAlive) aliveCounts[0]++;
    for (const e of this.enemies) {
      if (e.hp > 0 && e.teamId >= 0 && e.teamId <= 3) aliveCounts[e.teamId]++;
    }
    this.teams.forEach((t, idx) => { t.alive = aliveCounts[idx]; });

    const survivingTeams = this.teams.filter((t) => t.alive > 0);
    if (survivingTeams.length <= 1 || this.rankTimeLeft <= 0) {
      this.isRankBattle = false;
      // 残り1チーム決着なら最終生存ボーナス +2PT
      if (survivingTeams.length === 1 && this.rankTimeLeft > 0) {
        survivingTeams[0].points += 2;
        this.pushKillFeed(`🏆 ${survivingTeams[0].name} が最終生存ボーナス +2 PT 獲得！`, survivingTeams[0].color);
      }
      const matchPayload = this.teams.map((t) => ({
        id: t.squadId || (t.id === 0 ? 'player' : `team_${t.id}`),
        kills: t.kills || 0,
        survived: survivingTeams.length === 1 && survivingTeams[0].id === t.id && this.rankTimeLeft > 0
      }));
      const summary = recordRankMatchResult(matchPayload);
      if (summary?.type === 'season_end') {
        const msgMap = {
          promoted: `🎉 シーズン最終${summary.rank}位！上位クラスへ昇格（+${summary.rewardChips} Chips）`,
          promotion_match: `🔥 シーズン最終3位！次戦は【特別昇格戦】に挑戦！`,
          stayed: `📊 シーズン最終${summary.rank}位：現クラス残留（+${summary.rewardChips} Chips）`,
          demoted: `📉 シーズン最終${summary.rank}位：下位クラスへ降格`
        };
        this.pushKillFeed(msgMap[summary.outcome], '#facc15');
      } else if (summary?.type === 'promotion_result') {
        this.pushKillFeed(
          summary.promoted ? `🏆 特別昇格戦突破！上位クラス昇格（+${summary.rewardChips} Chips）` : '💀 特別昇格戦敗退…現クラス残留',
          summary.promoted ? '#48bb78' : '#ef4444'
        );
      }
      const sorted = [...this.teams].sort((a, b) => b.points - a.points || b.alive - a.alive);
      if (this.onRankMatchEnd) this.onRankMatchEnd(sorted, this.rankTimeLeft <= 0);
    }
  }
  // ---- 4チーム乱戦用：AIのターゲット優先度選定（視線LOS・距離・残トリオン・集中援護指示） ----
  selectTargetForAgent(agent, player) {
    const aPos = agent.root.position;
    const myTeam = agent.teamId ?? 1;
    const candidates = [];

    // 1. プレイヤー（敵チームから見たターゲット）
    if (myTeam !== 0 && player && player.trion > 0 && !player.isSpectating) {
      candidates.push({
        pos: player.root.position,
        entity: player,
        isPlayer: true,
        hpRatio: player.trion / Math.max(1, player.maxTrion || 300),
        bagworm: !!player.bagwormActive
      });
    }

    // 2. 他の全AIエージェント（別チームのみ）
    for (const other of this.enemies) {
      if (other === agent || other.hp <= 0) continue;
      if ((other.teamId ?? 1) === myTeam) continue;
      candidates.push({
        pos: other.root.position,
        entity: other,
        isPlayer: false,
        hpRatio: other.hp / Math.max(1, other.maxHp || 300),
        bagworm: !!other.bagwormActive
      });
    }

    if (candidates.length === 0) return null;

    // 味方AI（teamId === 0）に「集中援護（focus）」指示が出ている場合、プレイヤーに一番近い敵を最優先
    if (myTeam === 0 && this.squadOrder === 'focus' && player && player.trion > 0 && !player.isSpectating) {
      let focusTarget = null;
      let minPlayerDist = Infinity;
      for (const c of candidates) {
        const dFromPlayer = c.pos.distanceTo(player.root.position);
        if (dFromPlayer < minPlayerDist && dFromPlayer < 65) {
          minPlayerDist = dFromPlayer;
          focusTarget = c;
        }
      }
      if (focusTarget) return focusTarget;
    }

    // スコアリング（視線が通っている敵・近距離・残トリオンが少ない敵を優先）
    let best = null;
    let bestScore = -Infinity;

   
    const visionMult = this.world.envVisionMult || 1.0;
    for (const c of candidates) {
      const dist = aPos.distanceTo(c.pos);
      const hasLOS = this.world.hasLineOfSight(aPos, c.pos);

      // 夜間・濃霧・雨天による最大視認距離制限
      const maxDetectDist = (c.bagworm ? 14 : 85) * visionMult;
      if (!hasLOS && dist > maxDetectDist * 0.5) continue;
      if (dist > maxDetectDist) continue;
      

      // バッグワーム展開中かつ視線が通っていない遠距離の敵は索敵しにくい
      if (c.bagworm && !hasLOS && dist > 14) continue;

      let score = 100 - dist * 1.1;
      if (hasLOS) score += 45;
      score += (1 - c.hpRatio) * 30; // 手負いの敵を優先して落とす
      if (agent.role === 'sniper' && dist >= 18 && dist <= 75 && hasLOS) score += 35;

      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }

    return best || candidates[0];
  }
  spawnSnipeTrail(startPos, endPos) {
    const geo = new THREE.BufferGeometry().setFromPoints([startPos, endPos]);
    const mat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.fxMeshes.push({ mesh: line, life: 2.2, maxLife: 2.2 });
  }
  
}
