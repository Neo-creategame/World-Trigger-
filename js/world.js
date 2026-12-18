import * as THREE from 'three';

const BOX_SIZE = 1.6;
const HALF = BOX_SIZE / 2;
const GRID_CELL_SIZE = 12.0; // 空間ハッシュグリッドの1セルサイズ（12m × 12m）

export class World {
  constructor(scene, onToast) {
    this.scene = scene;
    this.onToast = onToast || (() => {});

    // 論理コライダー配列（互換性維持）＆ 空間ハッシュグリッド
    this.walls = [];
    this.destructibles = [];
    this.spatialGrid = new Map();

    // InstancedMesh バッチ管理用
    this.instancedBatches = [];
    this.pendingInstances = new Map();

    this.sparks = [];
    this.dungeonMeshes = [];
    this.interactables = [];
    this.jumpPads = [];
    this.escudoWalls = [];

    this.portalMesh = null;
    this.portalRing = null;
    this.portalPos = new THREE.Vector3();
    this.portalLocked = false;

    this.wallTex = this.createModernPanelTexture('#cbd5e1', '#94a3b8', '#0ea5e9');
    this.floorSlabTex = this.createGridTexture('#475569', '#64748b');
    this.buildingTex = this.createModernPanelTexture('#e2e8f0', '#94a3b8', '#38bdf8');
    this.roadTex = this.createRoadTexture('#1e293b', '#334155');
    this.boxTex = this.createGridTexture('#0284c7', '#7dd3fc');
    this.initSharedMaterials();
    this.timeOfDay = 'day';   // 'day' | 'evening' | 'night'
    this.weather = 'clear';   // 'clear' | 'fog' | 'rain'
    this.envVisionMult = 1.0; // AI索敵距離倍率
    this.rainSystem = null;
    this.isRiverDugMap = false;
  }

  initSharedMaterials() {
    this.sharedMats = {
      wall: new THREE.MeshStandardMaterial({ map: this.buildingTex, roughness: 0.55 }),
      floor: new THREE.MeshStandardMaterial({ map: this.floorSlabTex, roughness: 0.7 }),
      stair: new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5 }),
      rail: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4 }),
      glassRail: new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.42,
        roughness: 0.2
      }),
      destructibleBox: new THREE.MeshStandardMaterial({
        map: this.boxTex,
        color: 0x38bdf8,
        roughness: 0.4
      }),
      destructibleProp: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.45
      }),
      destructibleWall: new THREE.MeshStandardMaterial({
        map: this.buildingTex,
        color: 0xf1f5f9,
        roughness: 0.52
      }),
    };
    this.unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  }

  // ==========================================
  // 空間ハッシュグリッド（Spatial Hash Grid）管理
  // ==========================================
  getCellKey(cx, cz) {
    return `${cx},${cz}`;
  }

  registerWallToGrid(wall) {
    const hx = wall.userData.halfX || HALF;
    const hz = wall.userData.halfZ || HALF;
    const minX = Math.floor((wall.position.x - hx) / GRID_CELL_SIZE);
    const maxX = Math.floor((wall.position.x + hx) / GRID_CELL_SIZE);
    const minZ = Math.floor((wall.position.z - hz) / GRID_CELL_SIZE);
    const maxZ = Math.floor((wall.position.z + hz) / GRID_CELL_SIZE);

    wall.userData._gridKeys = [];
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const key = this.getCellKey(cx, cz);
        let bucket = this.spatialGrid.get(key);
        if (!bucket) {
          bucket = [];
          this.spatialGrid.set(key, bucket);
        }
        bucket.push(wall);
        wall.userData._gridKeys.push(key);
      }
    }
  }

  unregisterWallFromGrid(wall) {
    if (!wall.userData._gridKeys) return;
    for (const key of wall.userData._gridKeys) {
      const bucket = this.spatialGrid.get(key);
      if (bucket) {
        const idx = bucket.indexOf(wall);
        if (idx !== -1) bucket.splice(idx, 1);
      }
    }
    wall.userData._gridKeys = [];
  }

  // 指定座標＋半径範囲の壁だけを高速取得（O(1)）
  queryNearbyWalls(x, z, radius = 2.0) {
    const minX = Math.floor((x - radius) / GRID_CELL_SIZE);
    const maxX = Math.floor((x + radius) / GRID_CELL_SIZE);
    const minZ = Math.floor((z - radius) / GRID_CELL_SIZE);
    const maxZ = Math.floor((z + radius) / GRID_CELL_SIZE);

    const results = [];
    const seen = new Set();
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const bucket = this.spatialGrid.get(this.getCellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const w = bucket[i];
          if (!seen.has(w)) {
            seen.add(w);
            results.push(w);
          }
        }
      }
    }
    return results;
  }

  // ==========================================
  // InstancedMesh 一括描画バッチ化システム
  // ==========================================
  queueInstance(batchKey, mat, cx, cy, cz, w, h, d, colorHex = null, castShadow = false) {
    if (!this.pendingInstances.has(batchKey)) {
      this.pendingInstances.set(batchKey, {
        mat,
        castShadow,
        items: []
      });
    }
    const batch = this.pendingInstances.get(batchKey);
    const index = batch.items.length;
    batch.items.push({ cx, cy, cz, w, h, d, colorHex });
    return { batchKey, index };
  }

  flushInstances() {
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();

    for (const [batchKey, data] of this.pendingInstances.entries()) {
      const count = data.items.length;
      if (count === 0) continue;

      const instMesh = new THREE.InstancedMesh(this.unitBoxGeo, data.mat, count);
      instMesh.castShadow = data.castShadow;
      instMesh.receiveShadow = true;

      let hasCustomColors = false;
      for (let i = 0; i < count; i++) {
        const it = data.items[i];
        dummy.position.set(it.cx, it.cy, it.cz);
        dummy.scale.set(it.w, it.h, it.d);
        dummy.updateMatrix();
        instMesh.setMatrixAt(i, dummy.matrix);

        if (it.colorHex !== null) {
          tmpColor.setHex(it.colorHex);
          instMesh.setColorAt(i, tmpColor);
          hasCustomColors = true;
        }
      }

      instMesh.instanceMatrix.needsUpdate = true;
      if (hasCustomColors && instMesh.instanceColor) {
        instMesh.instanceColor.needsUpdate = true;
      }

      this.scene.add(instMesh);
      this.instancedBatches.push(instMesh);
      this.dungeonMeshes.push(instMesh);
      data.instMesh = instMesh;
    }
  }

  hideInstance(batchKey, index) {
    const data = this.pendingInstances.get(batchKey);
    if (!data || !data.instMesh) return;
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    data.instMesh.setMatrixAt(index, zeroMat);
    data.instMesh.instanceMatrix.needsUpdate = true;
  }

  createGridTexture(bg, line) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = line;
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 124, 124);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  createModernPanelTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
  // ベース：コンクリートグレー
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 256, 256);
  // 縦横の目地
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.beginPath();
    ctx.moveTo(0, 128); ctx.lineTo(256, 128);
    ctx.moveTo(128, 0); ctx.lineTo(128, 256);
    ctx.stroke();

  // 窓枠（暗いネイビー＋斜めハイライト）
    const drawWin = (x, y, w, h, lit) => {
      ctx.fillStyle = lit ? '#fef08a' : '#0f172a';
      ctx.fillRect(x, y, w, h);
      if (!lit) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.beginPath();
        ctx.moveTo(x, y + h); ctx.lineTo(x + w * 0.6, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w * 0.4, y + h);
        ctx.fill();
      }
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
    };
    drawWin(18, 18, 92, 82, false);
    drawWin(146, 18, 92, 82, true);
    drawWin(18, 146, 92, 82, false);
    drawWin(146, 146, 92, 82, false);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  createDestructibleWallTexture() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
  // 壊せない柱より少し明るいグレー
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, 128, 128);
  // 薄い水色のトリオンライン（壊せる目印）
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, 116, 116);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, 6); ctx.lineTo(122, 122);
    ctx.moveTo(122, 6); ctx.lineTo(6, 122);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  createRoadTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 256, 256);
  // アスファルト粒感
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  // 薄い白破線
    ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
    for (let y = 0; y < 256; y += 64) {
      ctx.fillRect(124, y + 8, 8, 32);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
}

createContainerTexture(baseHex = '#b45309') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 12) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x, 0, 4, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 4, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

  clearDungeon() {
    this.isRiverDugMap = false;
    if (this.scene) {
      this.scene.background = new THREE.Color(0x0b1120);
      if (this.scene.fog) this.scene.fog.color.setHex(0x0b1120);
    }

    for (const m of this.dungeonMeshes) {
      this.scene.remove(m);
      if (m.isInstancedMesh) m.dispose();
    }
    this.dungeonMeshes = [];
    this.instancedBatches = [];
    this.pendingInstances.clear();

    for (const w of this.walls) {
      if (!w.userData.isInstancedProxy && w.parent) {
        this.scene.remove(w);
      }
    }
    this.walls = [];
    this.destructibles = [];
    this.spatialGrid.clear();
    this.interactables = [];
    this.jumpPads = [];
    this.escudoWalls = [];

    if (this.portalMesh) {
      this.scene.remove(this.portalMesh);
      this.portalMesh = null;
    }
    if (this.portalRing) {
      this.scene.remove(this.portalRing);
      this.portalRing = null;
    }
  }

  buildFloor(floor, mapOverride = null) {
    this.clearDungeon();

    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(520, 520),
      new THREE.MeshStandardMaterial({ map: this.roadTex, roughness: 0.85 })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);
    this.dungeonMeshes.push(floorMesh);

    let layout;
    if (mapOverride === 'city') {
      layout = this.buildCityArena(floor);
    } else if (mapOverride === 'residential') {
      layout = this.buildResidentialArena(floor);
    } else if (mapOverride === 'residential_a') {
      layout = this.buildResidentialAArena(floor);
    } else if (mapOverride === 'industrial') {
      layout = this.buildIndustrialArena(floor);
    } else if (floor === 0) {
      layout = this.buildBase();
    } else if (floor % 4 === 0) {
      layout = this.buildIndustrialArena(floor);
    } else if (floor % 3 === 0) {
      layout = this.buildResidentialAArena(floor);
    } else if (floor % 2 === 0) {
      layout = this.buildResidentialArena(floor);
    } else if (mapOverride === 'mall') {
      layout = this.buildMallArena(floor);
    } else {
      layout = this.buildCityArena(floor);
    }

    this.flushInstances();
    return layout;
  }

  // ---- 軽量コライダープロキシ生成 + InstancedMesh 登録 ----
  addSolidBox(cx, cy, cz, w, h, d, mat, extraData = {}, castShadow = false) {
    const isTransparent = !!(mat && mat.transparent);
    const batchKey = mat === this.sharedMats.wall ? 'wall'
      : mat === this.sharedMats.floor ? 'floor'
      : mat === this.sharedMats.stair ? 'stair'
      : mat === this.sharedMats.rail ? 'rail'
      : mat === this.sharedMats.glassRail ? 'glassRail'
      : `custom_${mat.uuid}`;

    const ref = this.queueInstance(batchKey, mat, cx, cy, cz, w, h, d, null, castShadow);

    const collider = {
      position: new THREE.Vector3(cx, cy, cz),
      material: { transparent: isTransparent },
      userData: {
        isInstancedProxy: true,
        batchKey: ref.batchKey,
        instanceIndex: ref.index,
        halfX: w / 2,
        halfY: h / 2,
        halfZ: d / 2,
        destructible: false,
        ...extraData
      }
    };

    this.walls.push(collider);
    this.registerWallToGrid(collider);
    return collider;
  }

  addDestructibleBlock(cx, cy, cz, colorHex = 0x38bdf8, hp = 50) {
    const ref = this.queueInstance(
      'destructibleBox',
      this.sharedMats.destructibleBox,
      cx, cy, cz,
      BOX_SIZE, BOX_SIZE, BOX_SIZE,
      colorHex,
      false
    );

    const collider = {
      position: new THREE.Vector3(cx, cy, cz),
      material: { transparent: false },
      userData: {
        isInstancedProxy: true,
        batchKey: ref.batchKey,
        instanceIndex: ref.index,
        halfX: HALF,
        halfY: HALF,
        halfZ: HALF,
        destructible: true,
        hp,
        maxHp: hp
      }
    };

    this.walls.push(collider);
    this.destructibles.push(collider);
    this.registerWallToGrid(collider);
    return collider;
  }
  addDestructibleGlass(x, y, z, w, h, d, hp = 18) {
    const collider = this.addSolidBox(x, y, z, w, h, d, this.sharedMats.glassRail, {
      destructible: true,
      isGlass: true,
      hp,
      maxHp: hp
    }, false);
    this.destructibles.push(collider);
    return collider;
  }

  addDestructibleProp(cx, cy, cz, w, h, d, colorHex, hp = 55) {
    const ref = this.queueInstance(
      'destructibleProp',
      this.sharedMats.destructibleProp,
      cx, cy, cz,
      w, h, d,
      colorHex,
      false
    );

    const collider = {
      position: new THREE.Vector3(cx, cy, cz),
      material: { transparent: false },
      userData: {
        isInstancedProxy: true,
        batchKey: ref.batchKey,
        instanceIndex: ref.index,
        halfX: w / 2,
        halfY: h / 2,
        halfZ: d / 2,
        destructible: true,
        hp,
        maxHp: hp
      }
    };

    this.walls.push(collider);
    this.destructibles.push(collider);
    this.registerWallToGrid(collider);
    return collider;
  }
  // ---- エスクード（Vキー：任意角度・幅4.2m × 高さ3.6m × 厚み0.65m の瞬間盾壁） ----
  spawnEscudoWall(x, groundY, z, yaw, hp = 260) {
    const width = 4.2;
    const height = 3.6;
    const depth = 0.65;

    // 空間グリッド・破壊・着地判定用の水平バウンディング半径を回転角から算出
    const cos = Math.abs(Math.cos(yaw));
    const sin = Math.abs(Math.sin(yaw));
    const halfX = (width * cos + depth * sin) * 0.5;
    const halfZ = (width * sin + depth * cos) * 0.5;
    const halfY = height * 0.5;

    const geo = new THREE.BoxGeometry(width, height, depth);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.1
    });

    const mesh = new THREE.Mesh(geo, mat);
    // 最初は地面下に埋まった状態から瞬時に隆起させる
    mesh.position.set(x, groundY - halfY, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // 輪郭発光エッジ
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0x00ffff })
    );
    mesh.add(edges);

    mesh.userData = {
      isInstancedProxy: false,
      isEscudo: true,
      halfX,
      halfY,
      halfZ,
      destructible: true,
      hp,
      maxHp: hp,
      targetY: groundY + halfY,
      riseProgress: 0
    };

    this.scene.add(mesh);
    this.walls.push(mesh);
    this.destructibles.push(mesh);
    this.dungeonMeshes.push(mesh);
    this.escudoWalls.push(mesh);
    this.registerWallToGrid(mesh);

    this.spawnHitSpark(new THREE.Vector3(x, groundY + 0.3, z), 0x00ffff, 12);
    return mesh;
  }
  // ---- 建物の外壁・仕切り壁を約2m×2mの破壊可能パネル単位に分割して配置 ----
  addDestructibleWallGrid(cx, cy, cz, w, h, d, hp = 65, colorHex = 0xe2e8f0) {
    const panelTarget = 2.8;
    const alongX = w >= d;
    const span = alongX ? w : d;
    const thick = alongX ? d : w;

    const cols = Math.max(1, Math.round(span / panelTarget));
    const rows = Math.max(1, Math.round(h / panelTarget));
    const cellSpan = span / cols;
    const cellH = h / rows;

    const startSpan = -span / 2 + cellSpan / 2;
    const startY = cy - h / 2 + cellH / 2;

    for (let r = 0; r < rows; r++) {
      const py = startY + r * cellH;
      for (let c = 0; c < cols; c++) {
        const offset = startSpan + c * cellSpan;
        const px = alongX ? cx + offset : cx;
        const pz = alongX ? cz : cz + offset;
        const pw = alongX ? cellSpan - 0.03 : thick;
        const pd = alongX ? thick : cellSpan - 0.03;

        const ref = this.queueInstance(
          'destructibleWall',
          this.sharedMats.destructibleWall,
          px, py, pz,
          pw, cellH - 0.03, pd,
          colorHex,
          false
        );

        const collider = {
          position: new THREE.Vector3(px, py, pz),
          material: { transparent: false },
          userData: {
            isInstancedProxy: true,
            batchKey: ref.batchKey,
            instanceIndex: ref.index,
            halfX: pw / 2,
            halfY: cellH / 2,
            halfZ: pd / 2,
            destructible: true,
            hp,
            maxHp: hp
          }
        };

        this.walls.push(collider);
        this.destructibles.push(collider);
        this.registerWallToGrid(collider);
      }
    }
  }

  // ---- ボーダー本部基地（エリア0） ----
  buildBase() {
    this.portalLocked = false;
    const wallMat = new THREE.MeshStandardMaterial({ map: this.wallTex, roughness: 0.5 });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.6
    });

    const size = 40;
    const half = size / 2;
    const wallH = 6.5;
    this.addSolidBox(0, wallH / 2, -half, size, wallH, 1.2, wallMat);
    this.addSolidBox(0, wallH / 2, half, size, wallH, 1.2, wallMat);
    this.addSolidBox(-half, wallH / 2, 0, 1.2, wallH, size, wallMat);
    this.addSolidBox(half, wallH / 2, 0, 1.2, wallH, size, wallMat);

    [-12, 12].forEach((px) => {
      [-12, 12].forEach((pz) => {
        this.addSolidBox(px, wallH / 2, pz, 1.4, wallH, 1.4, wallMat);
        this.addSolidBox(px, 2.2, pz, 1.5, 0.25, 1.5, trimMat, {}, false);
      });
    });

    this.addDestructibleBlock(-6, HALF, -6, 0x38bdf8, 60);
    this.addDestructibleBlock(-6, HALF + BOX_SIZE, -6, 0x38bdf8, 60);
    this.addDestructibleBlock(6, HALF, -6, 0x38bdf8, 60);
    this.addDestructibleCar(-11, -6, false, 0x64748b);

    this.addSolidBox(-13, 1.6, 8, 5.5, 3.2, 5.5, wallMat);
    this.addSolidBox(-13, 3.3, 8, 5.7, 0.2, 5.7, trimMat, {}, false);

    this.createTerminalMesh(6, 8, 0x38bdf8);
    this.interactables.push({
      type: 'trigger_terminal',
      pos: new THREE.Vector3(6, 1.0, 8),
      radius: 3.0,
      label: '[F] トリガー構成端末'
    });

    this.createTerminalMesh(-6, 8, 0x48bb78);
    this.interactables.push({
      type: 'supply_terminal',
      pos: new THREE.Vector3(-6, 1.0, 8),
      radius: 3.0,
      label: '[F] トリオン供給端末（全充填）'
    });
    this.createTerminalMesh(0, 8, 0xf59e0b);
    this.interactables.push({
      type: 'training_terminal',
      pos: new THREE.Vector3(0, 1.0, 8),
      radius: 3.0,
      label: '[F] 訓練室（マップ・対戦相手選択）'
    });

    this.createPortal(0, 1.8, -14, false);

    const playerStart = new THREE.Vector3(0, 0, 12);
    return {
      playerStart,
      rivalStart: null,
      spawnPos: playerStart,
      enemySpawns: []
    };
  }

  createTerminalMesh(x, z, screenColor) {
    const termGroup = new THREE.Group();
    const baseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 1.2, 1.2),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4 })
    );
    baseMesh.position.y = 0.6;
    termGroup.add(baseMesh);

    const screenMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.85, 0.1),
      new THREE.MeshStandardMaterial({
        color: screenColor,
        emissive: screenColor,
        emissiveIntensity: 0.9
      })
    );
    screenMesh.position.set(0, 1.45, 0.25);
    screenMesh.rotation.x = -0.35;
    termGroup.add(screenMesh);

    termGroup.position.set(x, 0, z);
    this.scene.add(termGroup);
    this.dungeonMeshes.push(termGroup);
  }

  addDestructibleCar(cx, cz, rotateZ = false, bodyColor = 0x475569, baseY = 0) {
    const w = rotateZ ? 2.1 : 4.2;
    const d = rotateZ ? 4.2 : 2.1;
    this.addDestructibleProp(cx, baseY + 0.55, cz, w, 1.1, d, bodyColor, 85);
    this.addDestructibleProp(cx, baseY + 1.4, cz, w * 0.58, 0.65, d * 0.85, 0x94a3b8, 45);
  }

  addVendingMachine(cx, cz, colorHex = 0x0ea5e9, baseY = 0) {
    this.addDestructibleProp(cx, baseY + 1.1, cz, 1.2, 2.2, 0.9, colorHex, 50);
  }

  addGuardRail(cx, cz, alongX = true, baseY = 0) {
    const w = alongX ? 4.4 : 0.35;
    const d = alongX ? 0.35 : 4.4;
    this.addDestructibleProp(cx, baseY + 0.45, cz, w, 0.9, d, 0xcbd5e1, 35);
  }

  buildSkyBridge(x1, z1, x2, z2, deckY, width = 3.6) {
    const floorMat = this.sharedMats.floor;
    const glassRailMat = this.sharedMats.glassRail;
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const dx = Math.abs(x2 - x1);
    const dz = Math.abs(z2 - z1);

    if (dx > dz) {
      this.addSolidBox(cx, deckY - 0.25, cz, dx, 0.5, width, floorMat, {}, false);
      this.addSolidBox(cx, deckY + 0.55, cz - width / 2 + 0.15, dx, 1.1, 0.25, glassRailMat, {}, false);
      this.addSolidBox(cx, deckY + 0.55, cz + width / 2 - 0.15, dx, 1.1, 0.25, glassRailMat, {}, false);
    } else {
      this.addSolidBox(cx, deckY - 0.25, cz, width, 0.5, dz, floorMat, {}, false);
      this.addSolidBox(cx - width / 2 + 0.15, deckY + 0.55, cz, 0.25, 1.1, dz, glassRailMat, {}, false);
      this.addSolidBox(cx + width / 2 - 0.15, deckY + 0.55, cz, 0.25, 1.1, dz, glassRailMat, {}, false);
    }
  }

  // ---- 超広大・高密度：市街地ランク戦フィールド（商業ビル9棟） ----
  buildCityArena(floor) {
    this.portalLocked = true;
    const arenaHalf = 92; // 184m × 184m
    const wallH = 14;
    const wallMat = this.sharedMats.wall;

    // 外周バリア壁
    this.addSolidBox(0, wallH / 2, -arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(0, wallH / 2, arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(-arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);
    this.addSolidBox(arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);

    // 3×3 グリッド配置の進入可能ビル群（計9棟）
    // 中央：大型3階建て吹き抜けモール
    this.buildEnterableBuilding(0, 0, 3, 28, true);

    // 東西南北の幹線道路沿いビル（4棟）
    this.buildEnterableBuilding(0, -48, 3, 24, false);
    this.buildEnterableBuilding(0, 48, 2, 24, false);
    this.buildEnterableBuilding(-48, 0, 3, 24, false);
    this.buildEnterableBuilding(48, 0, 2, 24, false);

    // 四隅の高層・中層オフィスビル（4棟）
    this.buildEnterableBuilding(-48, -48, 3, 24, false);
    this.buildEnterableBuilding(48, -48, 3, 24, false);
    this.buildEnterableBuilding(-48, 48, 2, 24, false);
    this.buildEnterableBuilding(48, 48, 3, 24, false);

    // ビル同士をつなぐ8本のスカイブリッジ（地上13m・3階高さ）
    this.buildSkyBridge(-36, -48, -12, -48, 13.0, 3.8);
    this.buildSkyBridge(12, -48, 36, -48, 13.0, 3.8);
    this.buildSkyBridge(-36, 48, -12, 48, 13.0, 3.8);
    this.buildSkyBridge(12, 48, 36, 48, 13.0, 3.8);

    this.buildSkyBridge(-48, -36, -48, -12, 13.0, 3.8);
    this.buildSkyBridge(-48, 12, -48, 36, 13.0, 3.8);
    this.buildSkyBridge(48, -36, 48, -12, 13.0, 3.8);
    this.buildSkyBridge(48, 12, 48, 36, 13.0, 3.8);

    // 大通り＆交差点の車両・自販機・ガードレール遮蔽物
    const carSpots = [
      { x: -24, z: -24, rot: true, col: 0x334155 },
      { x: 24, z: 24, rot: true, col: 0x1e3a8a },
      { x: -24, z: 24, rot: false, col: 0x475569 },
      { x: 24, z: -24, rot: false, col: 0x0f172a },
      { x: -20, z: -66, rot: true, col: 0x334155 },
      { x: 20, z: -66, rot: true, col: 0x1e293b },
      { x: -20, z: 66, rot: true, col: 0x475569 },
      { x: 20, z: 66, rot: true, col: 0x1e3a8a },
      { x: -68, z: -22, rot: false, col: 0x334155 },
      { x: 68, z: 22, rot: false, col: 0x0f172a }
    ];
    carSpots.forEach((c) => this.addDestructibleCar(c.x, c.z, c.rot, c.col));

    // 角地の自動販売機
    [
      [-16, -16, 0x0ea5e9], [16, -16, 0xef4444],
      [-16, 16, 0x38bdf8], [16, 16, 0x0ea5e9],
      [-34, -34, 0xef4444], [34, 34, 0x38bdf8]
    ].forEach(([vx, vz, vc]) => this.addVendingMachine(vx, vz, vc));

    // 道路沿いガードレール
    [-26, 26].forEach((gx) => {
      this.addGuardRail(gx, -48, false);
      this.addGuardRail(gx, 48, false);
    });

    this.createPortal(0, 1.8, -80, true);

    const playerStart = new THREE.Vector3(0, 0, 78);
    const candidateSpawns = [
      new THREE.Vector3(0, 0, -72),
      new THREE.Vector3(-72, 0, -72),
      new THREE.Vector3(72, 0, -72),
      new THREE.Vector3(-72, 0, 0),
      new THREE.Vector3(72, 0, 0),
      new THREE.Vector3(-48, 19.5, -48), // 北西ビル屋上
      new THREE.Vector3(48, 19.5, 48),   // 南東ビル屋上
      new THREE.Vector3(0, 19.5, -48)    // 北中央ビル屋上
    ];
    const rivalStart = candidateSpawns[(floor - 1) % candidateSpawns.length].clone();

    return {
      playerStart,
      rivalStart,
      spawnPos: playerStart,
      enemySpawns: candidateSpawns
    };
  }

  // ---- 進入不可の戸建て住宅（屋根の上にグラスホッパーで登れる） ----
  buildClosedHouse(cx, cz, w = 8.5, d = 7.5, stories = 2, wallColor = 0xe2e8f0, roofColor = 0x334155, baseY = 0) {
    const wallH = stories === 2 ? 9.2 : 4.6;
    const houseWallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.5 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 });

    // 本体（必ず baseY + wallH / 2 にする）
    this.addSolidBox(cx, baseY + wallH / 2, cz, w, wallH, d, houseWallMat);
    // 屋根
    this.addSolidBox(cx, baseY + wallH + 0.18, cz, w + 0.6, 0.36, d + 0.6, roofMat);

    // 2階建ての場合は屋上パラペット＆ペントハウスを追加
    if (stories === 2) {
      const pY = baseY + wallH + 0.55;
      this.addSolidBox(cx, pY, cz - d / 2 - 0.15, w + 0.6, 0.4, 0.25, trimMat, {}, false);
      this.addSolidBox(cx, pY, cz + d / 2 + 0.15, w + 0.6, 0.4, 0.25, trimMat, {}, false);
      this.addSolidBox(cx - w * 0.25, baseY + wallH + 0.8, cz, 1.4, 0.9, 1.0, trimMat, {}, false);
    }

    // 庭のブロック塀（破壊可能プロップ）
    const fenceOffsetZ = d / 2 + 1.1;
    this.addDestructibleProp(cx - w * 0.28, baseY + 0.65, cz + fenceOffsetZ, w * 0.42, 1.3, 0.3, 0x94a3b8, 45);
    this.addDestructibleProp(cx + w * 0.28, baseY + 0.65, cz + fenceOffsetZ, w * 0.42, 1.3, 0.3, 0x94a3b8, 45);
  }

  // ---- 超広大・高密度：B級ランク戦最終マッチ風「夕暮れの住宅街＆河川敷（52棟）」 ----
  buildResidentialArena(floor) {
    this.portalLocked = true;

    const duskColor = 0x2b1d38;
    this.scene.background = new THREE.Color(duskColor);
    if (this.scene.fog) {
      this.scene.fog.color.setHex(duskColor);
    }

    const arenaHalf = 92; // 184m × 184m
    const wallH = 12;
    const wallMat = this.sharedMats.wall;

    // 外周バリア壁
    this.addSolidBox(0, wallH / 2, -arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(0, wallH / 2, arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(-arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);
    this.addSolidBox(arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);

    // 1. 南側エリア（z = +44 ~ +84）：広大な河川敷＆水路・4本の橋
    this.isRiverDugMap = true;
    const bankH = 2.4; // 住宅街と河川敷の地盤高さ（川底 y=0 より 2.4m 高い）
    const bankMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
    const grassSlabMat = new THREE.MeshStandardMaterial({ color: 0x263829, roughness: 0.85 });
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0f2942,
      emissive: 0x0284c7,
      emissiveIntensity: 0.25,
      roughness: 0.2
    });
    const bridgeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55 });

    // 北側地盤（住宅街エリア z = -92 ~ +51）を高さ 2.4m で構築
    this.addSolidBox(0, bankH / 2, -20.5, 184, bankH, 143, bankMat, {}, false);
    // 北側河川敷の芝生上面（z = 39 ~ 51）
    this.addSolidBox(0, bankH + 0.02, 45, 182, 0.06, 12, grassSlabMat, {}, false);

    // 南側地盤（南側河川敷＆道路 z = +65 ~ +92）を高さ 2.4m で構築
    this.addSolidBox(0, bankH / 2, 78.5, 184, bankH, 27, grassSlabMat, {}, false);

    // 1段掘り下げられた川底（y = 0m, z = 51 ~ 65, 幅14m）
    const riverMesh = new THREE.Mesh(new THREE.PlaneGeometry(182, 14), waterMat);
    riverMesh.rotation.x = -Math.PI / 2;
    riverMesh.position.set(0, 0.05, 58);
    this.scene.add(riverMesh);
    this.dungeonMeshes.push(riverMesh);

    // 護岸の階段（川底 y=0 から河川敷 y=2.4m へ上がれる階段を4箇所設置）
    [-40, 0, 40].forEach((sx) => {
      for (let st = 0; st < 6; st++) {
        const stepH = (bankH / 6) * (st + 1);
        this.addSolidBox(sx, stepH / 2, 51.4 - st * 0.45, 3.6, stepH, 0.5, bridgeMat, {}, false);
        this.addSolidBox(sx, stepH / 2, 64.6 + st * 0.45, 3.6, stepH, 0.5, bridgeMat, {}, false);
      }
    });

    // 河川に架かる4本のコンクリート橋（高さ y = 2.4m で両岸を接続）
    [-58, -20, 20, 58].forEach((bx) => {
      this.addSolidBox(bx, bankH - 0.2, 58, 6.5, 0.5, 15.0, bridgeMat, {}, false);
      this.addGuardRail(bx - 3.0, 54.0, false, bankH);
      this.addGuardRail(bx - 3.0, 62.0, false, bankH);
      this.addGuardRail(bx + 3.0, 54.0, false, bankH);
      this.addGuardRail(bx + 3.0, 62.0, false, bankH);
    });

    // 2. 北〜中央エリア（z = -82 ~ +34）：52棟の密集戸建て住宅街区画
    const housePalette = [0xe2e8f0, 0xcbd5e1, 0xd6d3d1, 0x94a3b8];
    const roofPalette = [0x1e293b, 0x334155, 0x3f2e3e, 0x1e3a5f];

    // 6ブロック × 各8〜9棟 ＝ 計52棟の住宅を自動レイアウト配置
    const blockOrigins = [
      { bx: -76, bz: -74 }, // 北西ブロック
      { bx: 14,  bz: -74 }, // 北東ブロック
      { bx: -76, bz: -34 }, // 中央北西ブロック
      { bx: 14,  bz: -34 }, // 中央北東ブロック
      { bx: -76, bz: 6 },   // 南西ブロック（河川敷手前）
      { bx: 14,  bz: 6 }    // 南東ブロック（河川敷手前）
    ];

    let houseIdx = 0;
    blockOrigins.forEach((blk, bIdx) => {
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const hx = blk.bx + col * 16.5;
          const hz = blk.bz + row * 15.5;
          // 所々に2階建て高台拠点と平屋を織り交ぜる
          const stories = (row + col + bIdx) % 2 === 0 ? 2 : 1;
          const w = stories === 2 ? 9.2 : 8.4;
          const d = stories === 2 ? 8.2 : 7.5;
          const wc = housePalette[houseIdx % housePalette.length];
          const rc = roofPalette[(houseIdx + bIdx) % roofPalette.length];
          this.buildClosedHouse(hx, hz, w, d, stories, wc, rc, bankH);
          houseIdx++;
        }
      }
    });

    // 中央大通り（x = 0）＆ 東西幹線道路沿いの4棟のランドマーク2階建て住宅
    this.buildClosedHouse(-34, -32, 9.8, 8.8, 2, 0xe2e8f0, 0x1e3a5f, bankH);
    this.buildClosedHouse(34, -32, 9.8, 8.8, 2, 0xe2e8f0, 0x1e3a5f, bankH);
    this.buildClosedHouse(-18, 24, 9.2, 8.2, 2, 0xcbd5e1, 0x334155, bankH);
    this.buildClosedHouse(18, 24, 9.2, 8.2, 2, 0xcbd5e1, 0x334155, bankH);

    // 3. 幹線道路の路上駐車車両・自販機・ガードレール遮蔽物
    const resCars = [
      { x: -6.5, z: -64, rot: true, col: 0x334155 },
      { x: 6.5, z: -46, rot: true, col: 0x1e3a8a },
      { x: -6.5, z: -22, rot: true, col: 0x475569 },
      { x: 6.5, z: 2, rot: true, col: 0x0f172a },
      { x: -6.5, z: 26, rot: true, col: 0x334155 },
      { x: -45, z: -48, rot: false, col: 0x1e293b },
      { x: 45, z: -48, rot: false, col: 0x334155 },
      { x: -45, z: -8, rot: false, col: 0x475569 },
      { x: 45, z: -8, rot: false, col: 0x1e3a8a }
    ];
    resCars.forEach((c) => this.addDestructibleCar(c.x, c.z, c.rot, c.col));

    // 角地の自動販売機
    [
      [-11, -50, 0x0ea5e9], [11, -50, 0xef4444],
      [-11, -10, 0x38bdf8], [11, -10, 0x0ea5e9],
      [-11, 30, 0xef4444], [11, 30, 0x38bdf8]
    ].forEach(([vx, vz, vc]) => this.addVendingMachine(vx, vz, vc));

    // 河川敷沿いのガードレール
    [-72, -40, -10, 10, 40, 72].forEach((gx) => {
      this.addGuardRail(gx, 38.5, true);
    });

    this.createPortal(0, 1.8, -82, true);

    const playerStart = new THREE.Vector3(0, 0, 78);
    const candidateSpawns = [
      new THREE.Vector3(0, bankH, -72),
      new THREE.Vector3(-68, bankH, -48),
      new THREE.Vector3(68, bankH, -48),
      new THREE.Vector3(-68, bankH, -8),
      new THREE.Vector3(68, bankH, -8),
      new THREE.Vector3(-34, bankH + 9.2, -32), // 北西高台2階屋根上
      new THREE.Vector3(34, bankH + 9.2, -32),  // 北東高台2階屋根上
      new THREE.Vector3(18, bankH + 9.2, 24)    // 南東高台2階屋根上
    ];
    const rivalStart = candidateSpawns[(floor - 1) % candidateSpawns.length].clone();

    return {
      playerStart,
      rivalStart,
      spawnPos: playerStart,
      enemySpawns: candidateSpawns
    };
  }
  // ---- チーム戦対応・超広大「工業地区」マップ（220m × 220m） ----
  buildIndustrialArena(floor) {
    this.portalLocked = true;

    // 工業地帯らしいスモッグがかった重厚な空色
    const indSky = 0x16202a;
    this.scene.background = new THREE.Color(indSky);
    if (this.scene.fog) {
      this.scene.fog.color.setHex(indSky);
    }

    const arenaHalf = 110; // 220m × 220m のチーム戦スケール
    const wallH = 16;
    const wallMat = this.sharedMats.wall;
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.4, roughness: 0.5 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.35, roughness: 0.4 });
    const pipeMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.2,
      roughness: 0.4
    });

    // 外周バリア壁
    this.addSolidBox(0, wallH / 2, -arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(0, wallH / 2, arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(-arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);
    this.addSolidBox(arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);

    // 1. 進入可能な大型工場・プラント建屋（計5棟）
    this.buildEnterableBuilding(0, 0, 2, 32, true);       // 中央メインプラント（2層吹き抜け・32m四方）
    this.buildEnterableBuilding(-58, -56, 3, 26, false);  // 北西第1工場棟（3層・狙撃高台）
    this.buildEnterableBuilding(58, -56, 2, 26, false);   // 北東第2工場棟（2層）
    this.buildEnterableBuilding(-58, 56, 2, 26, false);   // 南西物流倉庫（2層）
    this.buildEnterableBuilding(58, 56, 3, 26, false);    // 南東管制プラント（3層）

    // 2. プラント同士を結ぶ高架キャットウォーク（地上13m・立体機動＆チーム進軍ルート）
    this.buildSkyBridge(-45, -56, 45, -56, 13.0, 4.0);
    this.buildSkyBridge(-45, 56, 45, 56, 13.0, 4.0);
    this.buildSkyBridge(-58, -43, -58, 43, 13.0, 4.0);
    this.buildSkyBridge(58, -43, 58, 43, 13.0, 4.0);
    this.buildSkyBridge(-45, 0, -16, 0, 13.0, 3.6);
    this.buildSkyBridge(16, 0, 45, 0, 13.0, 3.6);

    // 3. 巨大燃料タンク群（スナイパーの拠点＆視線遮蔽）
    const tankPositions = [
      { x: -30, z: -30, h: 11 }, { x: -20, z: -30, h: 11 },
      { x: 30, z: -30, h: 11 },  { x: 20, z: -30, h: 11 },
      { x: -30, z: 30, h: 11 },  { x: -20, z: 30, h: 11 },
      { x: 30, z: 30, h: 11 },   { x: 20, z: 30, h: 11 }
    ];
    tankPositions.forEach((t) => {
      this.addSolidBox(t.x, t.h / 2, t.z, 7.2, t.h, 7.2, tankMat);
      this.addSolidBox(t.x, t.h + 0.3, t.z, 7.6, 0.4, 7.6, pipeMat, {}, false);
    });

    // 4. 東西南北に走る高架パイプライン（グラスホッパーで上に乗れる狙撃レール）
    this.addSolidBox(0, 7.2, -32, 180, 1.4, 1.4, pipeMat, {}, false);
    this.addSolidBox(0, 7.2, 32, 180, 1.4, 1.4, pipeMat, {}, false);
    this.addSolidBox(-32, 7.2, 0, 1.4, 1.4, 180, pipeMat, {}, false);
    this.addSolidBox(32, 7.2, 0, 1.4, 1.4, 180, pipeMat, {}, false);

    // 5. 貨物コンテナヤード（破壊可能な大型コンテナ遮蔽物）
    const containerCoords = [
      { x: -84, z: -16, rot: false, col: 0x0284c7 },
      { x: -84, z: -8,  rot: false, col: 0xd97706 },
      { x: -84, z: 12,  rot: false, col: 0x334155 },
      { x: 84, z: -16,  rot: false, col: 0xdc2626 },
      { x: 84, z: -8,   rot: false, col: 0x0284c7 },
      { x: 84, z: 12,   rot: false, col: 0x475569 },
      { x: -14, z: -84, rot: true,  col: 0xd97706 },
      { x: 14, z: -84,  rot: true,  col: 0x0284c7 },
      { x: -14, z: 84,  rot: true,  col: 0x334155 },
      { x: 14, z: 84,   rot: true,  col: 0xdc2626 }
    ];
    containerCoords.forEach((c) => {
      const w = c.rot ? 3.2 : 8.5;
      const d = c.rot ? 8.5 : 3.2;
      this.addDestructibleProp(c.x, 1.6, c.z, w, 3.2, d, c.col, 130);
    });

    // トリオン供給コンテナ＆作業車両
    [
      [-18, -18, 0x334155], [18, 18, 0x1e3a8a],
      [-45, 22, 0x475569], [45, -22, 0x0f172a]
    ].forEach(([cx, cz, cc]) => this.addDestructibleCar(cx, cz, true, cc));

    this.createPortal(0, 1.8, -96, true);

    // チーム戦想定の広域スポーン（南側チーム拠点 vs 北側・東西チーム拠点）
    const playerStart = new THREE.Vector3(0, 0, 94);
    const candidateSpawns = [
      new THREE.Vector3(0, 0, -88),       // 北側チーム拠点
      new THREE.Vector3(-86, 0, -56),     // 北西コンテナヤード
      new THREE.Vector3(86, 0, -56),      // 北東コンテナヤード
      new THREE.Vector3(-86, 0, 24),      // 南西ヤード
      new THREE.Vector3(86, 0, 24),       // 南東ヤード
      new THREE.Vector3(-58, 19.5, -56),  // 北西工場3階屋上（スナイパー高台）
      new THREE.Vector3(58, 19.5, 56),    // 南東プラント3階屋上
      new THREE.Vector3(0, 13.0, 0)       // 中央プラント2階デッキ
    ];
    const rivalStart = candidateSpawns[(floor - 1) % candidateSpawns.length].clone();

    return {
      playerStart,
      rivalStart,
      spawnPos: playerStart,
      enemySpawns: candidateSpawns
    };
  }
  // ---- 新規マップ：住宅街A（220m × 220m 拡張・団地＆高層ビル隣接版） ----
  buildResidentialAArena(floor) {
    this.portalLocked = true;

    // 昼下がり〜クリアな市街地スカイ
    const clearSky = 0x162235;
    this.scene.background = new THREE.Color(clearSky);
    if (this.scene.fog) {
      this.scene.fog.color.setHex(clearSky);
    }

    const arenaHalf = 110; // 220m × 220m（工業地区と同サイズ）
    const wallH = 16;
    const wallMat = this.sharedMats.wall;
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.35, roughness: 0.45 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 });
    const parkGrassMat = new THREE.MeshStandardMaterial({ color: 0x263829, roughness: 0.85 });

    // 外周バリア壁
    this.addSolidBox(0, wallH / 2, -arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(0, wallH / 2, arenaHalf, arenaHalf * 2, wallH, 1.5, wallMat);
    this.addSolidBox(-arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);
    this.addSolidBox(arenaHalf, wallH / 2, 0, 1.5, wallH, arenaHalf * 2, wallMat);

    // =========================================================
    // 1. 北〜中央エリア（z = -96m ～ +22m）：密集戸建て住宅街（計64棟）＋コンビニ1棟
    // =========================================================
    const housePalette = [0xe2e8f0, 0xcbd5e1, 0xd6d3d1, 0x94a3b8];
    const roofPalette = [0x1e293b, 0x334155, 0x3f2e3e, 0x1e3a5f];

    // 6ブロック × 各10棟（5列 × 2行）＝ 計60棟
    const blockOrigins = [
      { bx: -92, bz: -88 }, // 北西ブロック
      { bx: 16,  bz: -88 }, // 北東ブロック
      { bx: -92, bz: -44 }, // 中北西ブロック
      { bx: 16,  bz: -44 }, // 中北東ブロック
      { bx: -92, bz: 0 },   // 南西ブロック
      { bx: 16,  bz: 0 }    // 南東ブロック
    ];

    let houseIdx = 0;
    blockOrigins.forEach((blk, bIdx) => {
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 5; col++) {
          const hx = blk.bx + col * 16.5;
          const hz = blk.bz + row * 15.5;
          // 北中央コンビニ (0, -76) と干渉する位置を回避
          if (Math.abs(hx) < 13 && hz < -60) continue;

          const stories = (row + col + bIdx) % 2 === 0 ? 2 : 1;
          const w = stories === 2 ? 9.2 : 8.4;
          const d = stories === 2 ? 8.2 : 7.5;
          const wc = housePalette[houseIdx % housePalette.length];
          const rc = roofPalette[(houseIdx + bIdx) % roofPalette.length];
          this.buildClosedHouse(hx, hz, w, d, stories, wc, rc);
          houseIdx++;
        }
      }
    });

    // 中央大通り沿いランドマーク2階建て住宅（4棟）
    this.buildClosedHouse(-36, -38, 9.8, 8.8, 2, 0xe2e8f0, 0x1e3a5f);
    this.buildClosedHouse(36, -38, 9.8, 8.8, 2, 0xe2e8f0, 0x1e3a5f);
    this.buildClosedHouse(-20, 18, 9.2, 8.2, 2, 0xcbd5e1, 0x334155);
    this.buildClosedHouse(20, 18, 9.2, 8.2, 2, 0xcbd5e1, 0x334155);

    // 北中央・角地コンビニ店舗（進入可能2階建て：13.0m）
    this.buildEnterableBuilding(0, -76, 2, 20, false);

    // =========================================================
    // 2. 南側中段エリア（z = +54m）：中層団地3棟＆連絡橋ネットワーク
    // =========================================================
    this.buildEnterableBuilding(-64, 54, 3, 24, false); // 西側・中層団地A棟（3F: 19.5m）
    this.buildEnterableBuilding(0, 54, 3, 24, false);   // 中央・中層団地B棟（3F: 19.5m）
    this.buildEnterableBuilding(64, 54, 3, 24, false);  // 東側・中層団地C棟（3F: 19.5m）

    // 団地A・B・C棟を東西に結ぶ高架連絡橋（地上13.0m）
    this.buildSkyBridge(-52, 54, -12, 54, 13.0, 3.8);
    this.buildSkyBridge(12, 54, 52, 54, 13.0, 3.8);

    // =========================================================
    // 3. 南端エリア（z = +88m）：高層ビル2棟＆南北連絡橋・ポケットパーク
    // =========================================================
    this.buildEnterableBuilding(-64, 88, 4, 26, false); // 南西・高層オフィスビル（4F: 26.0m）
    this.buildEnterableBuilding(64, 88, 4, 26, true);   // 南東・高層商業ビル（4F吹き抜け: 26.0m）

    // 中層団地（z=54）と高層ビル（z=88）を南北に結ぶ連絡橋（地上13.0m）
    this.buildSkyBridge(-64, 66, -64, 75, 13.0, 3.8);
    this.buildSkyBridge(64, 66, 64, 75, 13.0, 3.8);

    // 団地前ポケットパーク＆給水塔（(-32, 74) / (32, 74)）
    [-32, 32].forEach((px) => {
      const parkLawn = new THREE.Mesh(new THREE.PlaneGeometry(24, 16), parkGrassMat);
      parkLawn.rotation.x = -Math.PI / 2;
      parkLawn.position.set(px, 0.03, 74);
      this.scene.add(parkLawn);
      this.dungeonMeshes.push(parkLawn);

      // 給水塔（鉄骨脚＋貯水タンク：高さ10.5m）
      this.addSolidBox(px, 3.8, 74, 3.6, 7.6, 3.6, towerMat);
      this.addSolidBox(px, 9.1, 74, 4.8, 3.0, 4.8, tankMat);

      // 公園周囲の生垣・ベンチ（破壊可能遮蔽物）
      this.addDestructibleProp(px - 7, 0.7, 68, 5.0, 1.4, 0.8, 0x3f6212, 45);
      this.addDestructibleProp(px + 7, 0.7, 80, 5.0, 1.4, 0.8, 0x3f6212, 45);
    });

    // =========================================================
    // 4. 幹線道路の路上駐車車両・自販機・ガードレール遮蔽物
    // =========================================================
    const roadCars = [
      { x: -7.0, z: -52, rot: true,  col: 0x334155 },
      { x: 7.0,  z: -32, rot: true,  col: 0x1e3a8a },
      { x: -7.0, z: -8,  rot: true,  col: 0x475569 },
      { x: 7.0,  z: 14,  rot: true,  col: 0x0f172a },
      { x: -55,  z: -58, rot: false, col: 0x1e293b },
      { x: 55,   z: -58, rot: false, col: 0x334155 },
      { x: -55,  z: -14, rot: false, col: 0x475569 },
      { x: 55,   z: -14, rot: false, col: 0x1e3a8a },
      { x: -34,  z: 30,  rot: false, col: 0x334155 },
      { x: 34,   z: 30,  rot: false, col: 0x0f172a }
    ];
    roadCars.forEach((c) => this.addDestructibleCar(c.x, c.z, c.rot, c.col));

    // 角地の自動販売機
    [
      [-12, -58, 0x0ea5e9], [12, -58, 0xef4444],
      [-12, -14, 0x38bdf8], [12, -14, 0x0ea5e9],
      [-18, 34,  0xef4444], [18, 34,  0x38bdf8],
      [-46, 72,  0x0ea5e9], [46, 72,  0xef4444]
    ].forEach(([vx, vz, vc]) => this.addVendingMachine(vx, vz, vc));

    // 南側幹線道路沿いガードレール
    [-82, -46, -16, 16, 46, 82].forEach((gx) => {
      this.addGuardRail(gx, 36.5, true);
    });

    this.createPortal(0, 1.8, -98, true);

    const playerStart = new THREE.Vector3(0, 0, 94);
    const candidateSpawns = [
      new THREE.Vector3(0, 0, -88),       // 北側大通り最奥
      new THREE.Vector3(-84, 0, -58),     // 北西住宅街
      new THREE.Vector3(84, 0, -58),      // 北東住宅街
      new THREE.Vector3(-84, 0, -14),     // 中央西住宅街
      new THREE.Vector3(84, 0, -14),      // 中央東住宅街
      new THREE.Vector3(-64, 19.5, 54),   // 西側中層団地A棟屋上
      new THREE.Vector3(64, 19.5, 54),    // 東側中層団地C棟屋上
      new THREE.Vector3(64, 26.0, 88)     // 南東高層商業ビル4F屋上（スナイパー高台）
    ];
    const rivalStart = candidateSpawns[(floor - 1) % candidateSpawns.length].clone();

    return {
      playerStart,
      rivalStart,
      spawnPos: playerStart,
      enemySpawns: candidateSpawns
    };
  }
  buildMallArena(floor = 1) {
    this.portalLocked = true;
    const W = 160, D = 120;
    const floorH = 6.5;

    // 1. 1F床 & 外周の不壊壁（天井は中央吹き抜けのため開放）
    this.addSolidBox(0, -0.5, 0, W, 1, D, this.sharedMats.floor);
    this.addSolidBox(0, 7, -D / 2, W, 14, 2, this.sharedMats.wall);
    this.addSolidBox(0, 7, D / 2, W, 14, 2, this.sharedMats.wall);
    this.addSolidBox(-W / 2, 7, 0, 2, 14, D, this.sharedMats.wall);
    this.addSolidBox(W / 2, 7, 0, 2, 14, D, this.sharedMats.wall);

    // 2. 中央アトリウム（吹き抜け広場）
    this.addSolidBox(0, 0.8, 0, 12, 1.6, 12, this.sharedMats.wall);
    this.addSolidBox(0, 6.5, 0, 3.2, 13, 3.2, this.sharedMats.wall);

    // 2Fへ上がるエスカレーター（既存 buildMallEscalator の引数に合わせる）
    this.buildMallEscalator(-18, 0, 0, floorH, 10, this.sharedMats.stair, this.sharedMats.glassRail);
    this.buildMallEscalator(18, 0, 0, floorH, 10, this.sharedMats.stair, this.sharedMats.glassRail);

    // 3. 2Fフロア（左右ウイング＋奥のフードコート、中央は吹き抜け）
    this.addSolidBox(-52, floorH, 0, 52, 0.8, D - 16, this.sharedMats.floor);
    this.addSolidBox(52, floorH, 0, 52, 0.8, D - 16, this.sharedMats.floor);
    this.addSolidBox(0, floorH, -40, 54, 0.8, 32, this.sharedMats.floor);

    // 2F吹き抜け手すり（半透明ガラス・破壊可能）
    this.addDestructibleGlass(-26, floorH + 1.1, 0, 0.3, 1.8, 52, 15);
    this.addDestructibleGlass(26, floorH + 1.1, 0, 0.3, 1.8, 52, 15);
    this.addDestructibleGlass(0, floorH + 1.1, -24, 52, 1.8, 0.3, 15);

    // 4. 専門店街（左右1F：外壁は不壊、フロントは壊せる半透明ガラス）
    for (const side of [-1, 1]) {
      const sx = side * 52;
      for (let z = -36; z <= 36; z += 24) {
        this.addSolidBox(sx, 3.2, z - 11, 22, 6.4, 1.2, this.sharedMats.wall);
        this.addDestructibleGlass(sx - side * 11, 2.2, z, 0.35, 4.2, 18, 18);
        this.addDestructibleWallGrid(sx + side * 4, 0.8, z - 3, 1.4, 1.6, 6, 45);
      }
      this.addSolidBox(side * 68, 3.2, 0, 1.2, 6.4, 96, this.sharedMats.wall);
    }

    // 5. 2Fフードコート（壊せるテーブル・遮蔽物）
    for (let x = -18; x <= 18; x += 9) {
      for (let z = -48; z <= -32; z += 8) {
        this.addDestructibleWallGrid(x, floorH + 0.9, z, 2.8, 1.4, 1.4, 25);
      }
    }

    this.createPortal(0, 1.8, -52, true);

    const playerStart = new THREE.Vector3(0, 0, 48);
    const candidateSpawns = [
      new THREE.Vector3(0, 0, -48),
      new THREE.Vector3(-42, 0, -24),
      new THREE.Vector3(42, 0, -24),
      new THREE.Vector3(-42, 0, 24),
      new THREE.Vector3(42, 0, 24),
      new THREE.Vector3(-46, floorH + 0.5, -20), // 2F西ウイング
      new THREE.Vector3(46, floorH + 0.5, -20),  // 2F東ウイング
      new THREE.Vector3(0, floorH + 0.5, -40)    // 2Fフードコート
    ];
    const rivalStart = candidateSpawns[(floor - 1) % candidateSpawns.length].clone();

    return {
      playerStart,
      rivalStart,
      spawnPos: playerStart,
      enemySpawns: candidateSpawns
    };
  }

  buildSwitchbackStaircase(cx, cz, baseY, floorH, stairMat, railMat) {
    const totalW = 6.4;
    const flightW = 3.0;
    const totalLen = 10.0;
    const landingD = 2.8;
    const runLen = totalLen - landingD;
    const midY = baseY + floorH * 0.5;

    const landingZ = cz - totalLen / 2 + landingD / 2;
    this.addSolidBox(cx, midY - 0.25, landingZ, totalW, 0.5, landingD, stairMat, {}, false);

    const leftX = cx - totalW / 2 + flightW / 2;
    const steps1 = 12;
    const stepH1 = (floorH * 0.5) / steps1;
    const stepD1 = runLen / steps1;
    const startZ1 = cz + totalLen / 2;

    for (let i = 0; i < steps1; i++) {
      const topY = baseY + stepH1 * (i + 1);
      const sz = startZ1 - stepD1 * (i + 0.5);
      this.addSolidBox(leftX, topY - 0.25, sz, flightW, 0.5, stepD1 + 0.16, stairMat, {}, false);
    }

    const rightX = cx + totalW / 2 - flightW / 2;
    const steps2 = 12;
    const stepH2 = (floorH * 0.5) / steps2;
    const stepD2 = runLen / steps2;
    const startZ2 = cz - totalLen / 2 + landingD;

    for (let i = 0; i < steps2; i++) {
      const topY = midY + stepH2 * (i + 1);
      const sz = startZ2 + stepD2 * (i + 0.5);
      this.addSolidBox(rightX, topY - 0.25, sz, flightW, 0.5, stepD2 + 0.16, stairMat, {}, false);
    }

    this.addSolidBox(cx, midY + 0.35, cz + 1.0, 0.25, 0.75, runLen - 1.2, railMat, {}, false);
  }

  buildMallEscalator(cx, cz, baseY, floorH, atriumHalf, stairMat, glassRailMat) {
    const width = 3.6;
    const length = atriumHalf * 2;
    const steps = 18;
    const stepH = floorH / steps;
    const stepD = length / steps;

    for (let i = 0; i < steps; i++) {
      const topY = baseY + stepH * (i + 1);
      const offsetZ = (length / 2) - stepD * (i + 0.5);
      const blockH = Math.min(1.8, topY - baseY);
      this.addSolidBox(cx, topY - blockH / 2, cz + offsetZ, width, blockH, stepD + 0.16, stairMat, {}, false);
    }

    [-1, 1].forEach((side) => {
      const rx = cx + side * (width / 2 + 0.16);
      for (let i = 0; i < 4; i++) {
        const segY = baseY + floorH * ((i + 0.5) / 4) + 0.55;
        const segZ = cz + (length / 2) - (length * (i + 0.5)) / 4;
        this.addSolidBox(rx, segY, segZ, 0.22, 1.0, length / 4, glassRailMat, {}, false);
      }
    });
  }

  buildEnterableBuilding(cx, cz, floors = 2, size = 24, isCentralMall = false) {
    const wallMat = this.sharedMats.wall;
    const floorMat = this.sharedMats.floor;
    const stairMat = this.sharedMats.stair;
    const railMat = this.sharedMats.rail;
    const glassRailMat = this.sharedMats.glassRail;

    const floorH = 6.5;
    const slabThick = 0.5;
    const wallThick = 0.75;
    const halfS = size / 2;
    const doorW = 5.6;

    const stairWellW = 7.2;
    const stairCenterX = cx + halfS - wallThick - stairWellW / 2;
    const stairTotalLen = 10.0;
    const rimW = 7.5;
    const atriumHalf = halfS - rimW;

    for (let f = 0; f < floors; f++) {
      const baseY = f * floorH;
      const wallCenterY = baseY + floorH / 2;
      const wallH = floorH - slabThick;

      if (f > 0) {
        if (isCentralMall) {
          this.addSolidBox(cx, baseY - slabThick / 2, cz - halfS + rimW / 2, size, slabThick, rimW, floorMat);
          this.addSolidBox(cx, baseY - slabThick / 2, cz + halfS - rimW / 2, size, slabThick, rimW, floorMat);
          this.addSolidBox(cx - halfS + rimW / 2, baseY - slabThick / 2, cz, rimW, slabThick, size - rimW * 2, floorMat);
          this.addSolidBox(cx + halfS - rimW / 2, baseY - slabThick / 2, cz, rimW, slabThick, size - rimW * 2, floorMat);

          const gateHalfW = 2.2;
          const railSideW = atriumHalf - gateHalfW;
          const railCenterOffset = gateHalfW + railSideW / 2;
          this.addSolidBox(cx - railCenterOffset, baseY + 0.55, cz - atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
          this.addSolidBox(cx + railCenterOffset, baseY + 0.55, cz - atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
          this.addSolidBox(cx - railCenterOffset, baseY + 0.55, cz + atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
          this.addSolidBox(cx + railCenterOffset, baseY + 0.55, cz + atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
          this.addSolidBox(cx - atriumHalf, baseY + 0.55, cz, 0.25, 1.1, atriumHalf * 2, glassRailMat, {}, false);
          this.addSolidBox(cx + atriumHalf, baseY + 0.55, cz, 0.25, 1.1, atriumHalf * 2, glassRailMat, {}, false);
        } else {
          const mainSlabW = size - stairWellW - wallThick;
          const mainCenterX = cx - halfS + mainSlabW / 2;
          this.addSolidBox(mainCenterX, baseY - slabThick / 2, cz, mainSlabW, slabThick, size, floorMat);

          const endSlabD = (size - stairTotalLen) / 2;
          this.addSolidBox(stairCenterX, baseY - slabThick / 2, cz - halfS + endSlabD / 2, stairWellW, slabThick, endSlabD, floorMat);
          this.addSolidBox(stairCenterX, baseY - slabThick / 2, cz + halfS - endSlabD / 2, stairWellW, slabThick, endSlabD, floorMat);

          this.addSolidBox(stairCenterX - stairWellW / 2, baseY + 0.55, cz, 0.25, 1.1, stairTotalLen, glassRailMat, {}, false);
        }
      }

      // 四隅の構造柱（不壊：壁が破壊されても建物の骨格が残る）
      const cornerPillar = 1.1;
      [-1, 1].forEach((sx) => {
        [-1, 1].forEach((sz) => {
          this.addSolidBox(
            cx + sx * (halfS - cornerPillar / 2),
            wallCenterY,
            cz + sz * (halfS - cornerPillar / 2),
            cornerPillar, wallH, cornerPillar, wallMat
          );
        });
      });

      // 南北の外壁（2mパネル単位で破壊可能）
      const sideSeg = (size - doorW) / 2 - cornerPillar;
      const sideOffset = doorW / 2 + sideSeg / 2;
      [-1, 1].forEach((zSign) => {
        const wz = cz + zSign * (halfS - wallThick / 2);
        this.addDestructibleWallGrid(cx - sideOffset, wallCenterY, wz, sideSeg, wallH, wallThick, 70, 0xe2e8f0);
        this.addDestructibleWallGrid(cx + sideOffset, wallCenterY, wz, sideSeg, wallH, wallThick, 70, 0xe2e8f0);
        this.addSolidBox(cx, baseY + wallH - 0.75, wz, doorW, 1.5, wallThick, wallMat);

        if (f > 0) {
          this.addSolidBox(cx, baseY + 0.55, wz, doorW, 1.1, wallThick * 0.8, glassRailMat, {}, false);
        }
      });

      // 東西の外壁（2mパネル単位で破壊可能）
      [-1, 1].forEach((xSign) => {
        const wx = cx + xSign * (halfS - wallThick / 2);
        this.addDestructibleWallGrid(wx, wallCenterY, cz - sideOffset, wallThick, wallH, sideSeg, 70, 0xe2e8f0);
        this.addDestructibleWallGrid(wx, wallCenterY, cz + sideOffset, wallThick, wallH, sideSeg, 70, 0xe2e8f0);

        if (f === 0) {
          this.addSolidBox(wx, baseY + wallH - 0.75, cz, wallThick, 1.5, doorW, wallMat);
        } else {
          this.addDestructibleWallGrid(wx, wallCenterY, cz, wallThick, wallH, doorW, 55, 0xbae6fd);
        }
      });

      // 室内の破壊可能な仕切り壁（通常ビルの1・2階に戦術パーティション配置）
      if (!isCentralMall) {
        this.addDestructibleWallGrid(cx - 3.5, baseY + 2.0, cz - 2.5, 6.0, 4.0, 0.45, 50, 0xcbd5e1);
        this.addDestructibleWallGrid(cx - 3.5, baseY + 2.0, cz + 2.5, 6.0, 4.0, 0.45, 50, 0xcbd5e1);
      }

      const colOff = isCentralMall ? 9.5 : 4.8;
      this.addSolidBox(cx - colOff, wallCenterY, cz - colOff, 1.1, wallH, 1.1, wallMat);
      this.addSolidBox(cx - colOff, wallCenterY, cz + colOff, 1.1, wallH, 1.1, wallMat);
      if (isCentralMall) {
        this.addSolidBox(cx + colOff, wallCenterY, cz - colOff, 1.1, wallH, 1.1, wallMat);
        this.addSolidBox(cx + colOff, wallCenterY, cz + colOff, 1.1, wallH, 1.1, wallMat);
      }

      if (isCentralMall) {
        if (f < floors - 1) {
          this.buildMallEscalator(cx, cz, baseY, floorH, atriumHalf, stairMat, glassRailMat);
        }
      } else {
        this.buildSwitchbackStaircase(stairCenterX, cz, baseY, floorH, stairMat, railMat);
      }
    }

    const roofY = floors * floorH;
    if (isCentralMall) {
      this.addSolidBox(cx, roofY - slabThick / 2, cz - halfS + rimW / 2, size, slabThick, rimW, floorMat);
      this.addSolidBox(cx, roofY - slabThick / 2, cz + halfS - rimW / 2, size, slabThick, rimW, floorMat);
      this.addSolidBox(cx - halfS + rimW / 2, roofY - slabThick / 2, cz, rimW, slabThick, size - rimW * 2, floorMat);
      this.addSolidBox(cx + halfS - rimW / 2, roofY - slabThick / 2, cz, rimW, slabThick, size - rimW * 2, floorMat);

      const gateHalfW = 2.2;
      const railSideW = atriumHalf - gateHalfW;
      const railCenterOffset = gateHalfW + railSideW / 2;
      this.addSolidBox(cx - railCenterOffset, roofY + 0.55, cz - atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
      this.addSolidBox(cx + railCenterOffset, roofY + 0.55, cz - atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
      this.addSolidBox(cx - railCenterOffset, roofY + 0.55, cz + atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
      this.addSolidBox(cx + railCenterOffset, roofY + 0.55, cz + atriumHalf, railSideW, 1.1, 0.25, glassRailMat, {}, false);
      this.addSolidBox(cx - atriumHalf, roofY + 0.55, cz, 0.25, 1.1, atriumHalf * 2, glassRailMat, {}, false);
      this.addSolidBox(cx + atriumHalf, roofY + 0.55, cz, 0.25, 1.1, atriumHalf * 2, glassRailMat, {}, false);
    } else {
      const mainSlabW = size - stairWellW - wallThick;
      const mainCenterX = cx - halfS + mainSlabW / 2;
      this.addSolidBox(mainCenterX, roofY - slabThick / 2, cz, mainSlabW, slabThick, size, floorMat);

      const endSlabD = (size - stairTotalLen) / 2;
      this.addSolidBox(stairCenterX, roofY - slabThick / 2, cz - halfS + endSlabD / 2, stairWellW, slabThick, endSlabD, floorMat);
      this.addSolidBox(stairCenterX, roofY - slabThick / 2, cz + halfS - endSlabD / 2, stairWellW, slabThick, endSlabD, floorMat);

      this.addSolidBox(stairCenterX - stairWellW / 2, roofY + 0.55, cz, 0.25, 1.1, stairTotalLen, glassRailMat, {}, false);
    }

    // 屋上パラペット（手すり壁も2mパネルで破壊可能にして狙撃窓を作れる）
    const paraH = 1.2;
    this.addDestructibleWallGrid(cx, roofY + paraH / 2, cz - halfS + 0.35, size, paraH, 0.7, 50, 0x94a3b8);
    this.addDestructibleWallGrid(cx, roofY + paraH / 2, cz + halfS - 0.35, size, paraH, 0.7, 50, 0x94a3b8);
    this.addDestructibleWallGrid(cx - halfS + 0.35, roofY + paraH / 2, cz, 0.7, paraH, size - 1.4, 50, 0x94a3b8);
    this.addDestructibleWallGrid(cx + halfS - 0.35, roofY + paraH / 2, cz, 0.7, paraH, size - 1.4, 50, 0x94a3b8);

    this.addSolidBox(cx - halfS + 3.5, roofY + 1.1, cz - halfS + 3.5, 2.8, 2.2, 2.2, railMat);
    this.addDestructibleBlock(cx - halfS + 3.5, roofY + HALF, cz + halfS - 3.5, 0x38bdf8, 55);
  }

  getNearbyInteractable(playerPos) {
    if (!playerPos) return null;
    for (const item of this.interactables) {
      if (playerPos.distanceTo(item.pos) <= item.radius) {
        return item;
      }
    }
    return null;
  }

  triggerInteractable(item, player, maxTrionVal) {
    if (!item) return;
    if (item.type === 'trigger_terminal') {
      window.dispatchEvent(new CustomEvent('open-town-tab', { detail: 'trigger' }));
    } else if (item.type === 'supply_terminal') {
      if (player) player.trion = maxTrionVal;
      this.onToast('⚡ トリオン体を100%まで急速充填しました！');
    } else if (item.type === 'training_terminal') {
      window.dispatchEvent(new CustomEvent('open-training-room'));
    }
  }

  createPortal(x, y, z, locked = false) {
    this.portalPos.set(x, y, z);
    this.portalLocked = locked;

    const coreColor = locked ? 0xef4444 : 0x38bdf8;
    const coreGeo = new THREE.OctahedronGeometry(0.95, 1);
    const coreMat = new THREE.MeshStandardMaterial({
      color: coreColor,
      emissive: coreColor,
      emissiveIntensity: 0.9
    });
    this.portalMesh = new THREE.Mesh(coreGeo, coreMat);
    this.portalMesh.position.copy(this.portalPos);
    this.scene.add(this.portalMesh);

    const ringGeo = new THREE.TorusGeometry(1.65, 0.1, 10, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: coreColor });
    this.portalRing = new THREE.Mesh(ringGeo, ringMat);
    this.portalRing.position.copy(this.portalPos);
    this.scene.add(this.portalRing);
  }

  unlockPortal() {
    if (!this.portalLocked) return;
    this.portalLocked = false;
    if (this.portalMesh) {
      this.portalMesh.material.color.setHex(0x38bdf8);
      this.portalMesh.material.emissive.setHex(0x38bdf8);
    }
    if (this.portalRing) {
      this.portalRing.material.color.setHex(0x38bdf8);
    }
    this.onToast('全敵部隊ベイルアウト！北側転送ゲートが起動しました');
  }

  unlockExitPortal() {
    this.unlockPortal();
  }

  // ---- 破壊可能パーツのダメージ・破壊処理（InstancedMesh＆空間グリッド即座更新） ----
  damageBlock(wallObj, dmg, hitPoint) {
    if (!wallObj || !wallObj.userData || !wallObj.userData.destructible) return;
    wallObj.userData.hp -= dmg;

    // 損傷カラー変化（HPに応じて色を暗くする）
    if (wallObj.userData.isInstancedProxy && wallObj.userData.maxHp > 0) {
      const data = this.pendingInstances.get(wallObj.userData.batchKey);
      if (data && data.instMesh) {
        const ratio = Math.max(0.2, wallObj.userData.hp / wallObj.userData.maxHp);
        const col = new THREE.Color(0x94a3b8).multiplyScalar(0.35 + ratio * 0.65);
        data.instMesh.setColorAt(wallObj.userData.instanceIndex, col);
        if (data.instMesh.instanceColor) data.instMesh.instanceColor.needsUpdate = true;
      }
    }

    this.spawnHitSpark(hitPoint || wallObj.position, 0x38bdf8, 5);

    if (wallObj.userData.hp <= 0) {
      const debrisColor = wallObj.userData.batchKey === 'destructibleWall' ? 0xcbd5e1 : 0x7dd3fc;
      this.spawnHitSpark(wallObj.position, debrisColor, 14);
      if (wallObj.userData.isInstancedProxy) {
        this.hideInstance(wallObj.userData.batchKey, wallObj.userData.instanceIndex);
      } else {
        this.scene.remove(wallObj);
      }
      this.unregisterWallFromGrid(wallObj);
      this.walls = this.walls.filter((w) => w !== wallObj);
      this.destructibles = this.destructibles.filter((w) => w !== wallObj);
      this.dungeonMeshes = this.dungeonMeshes.filter((w) => w !== wallObj);
    }
  }

  damageWall(wallObj, dmg, hitPoint) {
    this.damageBlock(wallObj, dmg, hitPoint);
  }

  spawnHitSpark(pos, colorHex = 0x38bdf8, count = 7) {
    for (let i = 0; i < count; i++) {
      const p = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.16, 0.16),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      p.position.copy(pos);
      this.scene.add(p);
      this.sparks.push({
        mesh: p,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          Math.random() * 6 + 2,
          (Math.random() - 0.5) * 8
        ),
        life: 0.45
      });
    }
  }

  spawnWallSparks(pos, colorHex = 0x38bdf8, count = 7) {
    this.spawnHitSpark(pos, colorHex, count);
  }

  update(dt, player) {
    for (let i = this.escudoWalls.length - 1; i >= 0; i--) {
    const ew = this.escudoWalls[i];
    if (!ew.parent || ew.userData.hp <= 0) {
      this.escudoWalls.splice(i, 1);
      continue;
    }
    if (ew.userData.riseProgress < 1) {
      ew.userData.riseProgress = Math.min(1, ew.userData.riseProgress + dt * 7.5); // 約0.13秒で完全隆起
      const ease = 1 - Math.pow(1 - ew.userData.riseProgress, 3);
      const startY = ew.userData.targetY - ew.userData.halfY * 2;
      ew.position.y = THREE.MathUtils.lerp(startY, ew.userData.targetY, ease);
    }
  }
    if (this.rainSystem && player && player.root) {
      this.rainSystem.position.x = player.root.position.x;
      this.rainSystem.position.z = player.root.position.z;
      const posAttr = this.rainSystem.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - 36 * dt;
        if (y < 0) y = 45;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }
    if (this.portalMesh) {
      this.portalMesh.rotation.y += dt * 1.8;
      this.portalMesh.rotation.x += dt * 0.9;
    }
    if (this.portalRing) {
      this.portalRing.rotation.z -= dt * 1.4;
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.vel.y -= 18 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        this.sparks.splice(i, 1);
      }
    }

    const playerPos = player && player.root ? player.root.position : player;
    const nearInteractable = this.getNearbyInteractable(playerPos);

    let enteredPortal = false;
    if (this.portalMesh && !this.portalLocked && playerPos) {
      const dx = playerPos.x - this.portalPos.x;
      const dz = playerPos.z - this.portalPos.z;
      const dy = Math.abs(playerPos.y - (this.portalPos.y - 1.5));
      if (Math.hypot(dx, dz) < 2.2 && dy < 2.5) {
        enteredPortal = true;
      }
    }

    return { nearInteractable, enteredPortal };
  }

  hasLineOfSight(posA, posB) {
    const startX = posA.x, startY = posA.y + 1.3, startZ = posA.z;
    const dx = posB.x - startX;
    const dy = (posB.y + 1.3) - startY;
    const dz = posB.z - startZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.5) return true;

    const steps = Math.ceil(dist / 2.2); // 1.4m → 2.2m刻みで負荷軽減
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = startX + dx * t;
      const py = startY + dy * t;
      const pz = startZ + dz * t;
      const nearby = this.queryNearbyWalls(px, pz, 1.5);
      for (let j = 0; j < nearby.length; j++) {
        const wall = nearby[j];
        if (wall.material?.transparent) continue;
        const hx = wall.userData.halfX || HALF;
        const hy = wall.userData.halfY || HALF;
        const hz = wall.userData.halfZ || HALF;
        if (
          Math.abs(px - wall.position.x) < hx &&
          Math.abs(py - wall.position.y) < hy &&
          Math.abs(pz - wall.position.z) < hz
        ) {
          return false;
        }
      }
    }
    return true;
  }

  // ---- 高速衝突判定（周辺グリッドセルのみチェック） ----
  isBlockedForEntity(x, z, radius = 0.5, entityY = 0) {
    const stepUpAllowance = 0.72;
    const feet = entityY + stepUpAllowance;
    const head = entityY + 2.0;
    const nearby = this.queryNearbyWalls(x, z, radius + 2.0);
    for (let i = 0; i < nearby.length; i++) {
      const wall = nearby[i];
      const hx = wall.userData.halfX || HALF;
      const hy = wall.userData.halfY || HALF;
      const hz = wall.userData.halfZ || HALF;
      if (
        x > wall.position.x - hx - radius &&
        x < wall.position.x + hx + radius &&
        z > wall.position.z - hz - radius &&
        z < wall.position.z + hz + radius
      ) {
        if (feet < wall.position.y + hy && head > wall.position.y - hy) {
          return true;
        }
      }
    }
    return false;
  }

  getGroundHeightAt(x, z, currentY = 0) {
    let groundY = 0;
    const nearby = this.queryNearbyWalls(x, z, 2.0);
    for (let i = 0; i < nearby.length; i++) {
      const wall = nearby[i];
      const hx = wall.userData.halfX || HALF;
      const hy = wall.userData.halfY || HALF;
      const hz = wall.userData.halfZ || HALF;
      if (
        x > wall.position.x - hx - 0.45 &&
        x < wall.position.x + hx + 0.45 &&
        z > wall.position.z - hz - 0.45 &&
        z < wall.position.z + hz + 0.45
      ) {
        const top = wall.position.y + hy;
        if (currentY >= top - 0.75) {
          groundY = Math.max(groundY, top);
        }
      }
    }
    return groundY;
  }
  // 原作ランク戦風：12人全員をマップ全域にランダム分散配置するための転送座標リスト生成
  generateRandomTransferPoints(count = 12, mapId = 'industrial') {
    const isLarge = mapId === 'industrial' || mapId === 'residential_a';
    const limit = mapId === 'mall' ? 52 : (isLarge ? 96 : 80);
    const points = [];

    // 候補として各マップの屋上・2Fポイントも混ぜる
    const rooftopCandidates = mapId === 'industrial'
      ? [new THREE.Vector3(-58, 19.5, -56), new THREE.Vector3(58, 19.5, 56), new THREE.Vector3(0, 13.0, 0)]
      : mapId === 'residential_a'
      ? [new THREE.Vector3(-64, 19.5, 54), new THREE.Vector3(64, 19.5, 54), new THREE.Vector3(64, 26.0, 88)]
      : mapId === 'residential'
      ? [new THREE.Vector3(-34, 9.2, -32), new THREE.Vector3(34, 9.2, -32)]
      : mapId === 'mall'
      ? [new THREE.Vector3(-46, 7.0, -20), new THREE.Vector3(46, 7.0, -20), new THREE.Vector3(0, 7.0, -40)]
      : [new THREE.Vector3(-48, 19.5, -48), new THREE.Vector3(48, 19.5, 48)];

    let attempts = 0;
    while (points.length < count && attempts < 600) {
      attempts++;
      let cand;
      // 25%の確率で屋上転送ポイント候補を使用
      if (rooftopCandidates.length > 0 && Math.random() < 0.25) {
        const roof = rooftopCandidates[Math.floor(Math.random() * rooftopCandidates.length)];
        cand = roof.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 0, (Math.random() - 0.5) * 8));
      } else {
        const rx = (Math.random() * 2 - 1) * limit;
        const rz = (Math.random() * 2 - 1) * limit;
        const baseGround = mapId === 'residential' ? 2.4 : 0;
        const gy = this.getGroundHeightAt(rx, rz, baseGround + 0.5);
        // 建物の屋根の上（baseGround + 1.0m超）と壁の内部を除外
        if (gy > baseGround + 1.0) continue;
        if (this.isBlockedForEntity(rx, rz, 1.4, gy)) continue;
        cand = new THREE.Vector3(rx, gy, rz);
      }

      // すでに選ばれた他の隊員から最低18m以上離れているかチェック
      const tooClose = points.some((p) => Math.hypot(p.x - cand.x, p.z - cand.z) < 18.0);
      if (!tooClose) {
        points.push(cand);
      }
    }

    // 万が一12個に満たない場合のフォールバック
    while (points.length < count) {
      const ang = (points.length / count) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(ang) * (limit * 0.75), 0, Math.sin(ang) * (limit * 0.75)));
    }

    // シャッフルして返す
    for (let i = points.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [points[i], points[j]] = [points[j], points[i]];
    }
    return points;
  }
  applyEnvironment(timeOfDay = 'day', weather = 'clear', lights = null) {
    this.timeOfDay = timeOfDay;
    this.weather = weather;

    // 時間帯ごとの空色・照明設定
    const timePresets = {
      day:     { sky: 0x162235, hemi: 1.45, dir: 1.65, dirColor: 0xffffff, vision: 1.0 },
      evening: { sky: 0x2b1d38, hemi: 1.15, dir: 1.35, dirColor: 0xffb380, vision: 0.85 },
      night:   { sky: 0x050811, hemi: 0.45, dir: 0.35, dirColor: 0x64748b, vision: 0.55 }
    };
    const tCfg = timePresets[timeOfDay] || timePresets.day;

    // 天候ごとの霧密度・索敵倍率
    let fogDensity = timeOfDay === 'night' ? 0.014 : 0.0075;
    let weatherVision = 1.0;
    let skyHex = tCfg.sky;

    if (weather === 'fog') {
      fogDensity = 0.026;
      weatherVision = 0.50;
      skyHex = timeOfDay === 'night' ? 0x0f172a : 0x64748b;
    } else if (weather === 'rain') {
      fogDensity = 0.015;
      weatherVision = 0.72;
      skyHex = timeOfDay === 'night' ? 0x060a14 : 0x1e293b;
    }

    this.envVisionMult = tCfg.vision * weatherVision;

    if (this.scene) {
      this.scene.background = new THREE.Color(skyHex);
      if (this.scene.fog) {
        this.scene.fog.color.setHex(skyHex);
        this.scene.fog.density = fogDensity;
      }
    }

    if (lights && lights.hemiLight && lights.dirLight) {
      lights.hemiLight.intensity = tCfg.hemi * (weather === 'rain' ? 0.8 : 1.0);
      lights.dirLight.intensity = tCfg.dir * (weather === 'clear' ? 1.0 : 0.6);
      lights.dirLight.color.setHex(tCfg.dirColor);
    }

    // 既存の雨パーティクル削除
    if (this.rainSystem) {
      this.scene.remove(this.rainSystem);
      this.rainSystem.geometry.dispose();
      this.rainSystem.material.dispose();
      this.rainSystem = null;
    }

    // 雨天時は軽量なPointsパーティクルを生成
    if (weather === 'rain') {
      const count = 1800;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 140;
        positions[i * 3 + 1] = Math.random() * 45;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 140;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: 0x93c5fd,
        size: 0.25,
        transparent: true,
        opacity: 0.65
      });
      this.rainSystem = new THREE.Points(geo, mat);
      this.scene.add(this.rainSystem);
    }
  }
}
