// ============================================================
// ShipModel.js — プリミティブによる艦船メッシュ生成
// 状態を持たない純粋なファクトリ関数群。Ship.js が生成したGroupを操作する。
// 自軍=シアン系(#4fd1ff)、敵軍=オレンジ〜赤系(#ff7a45)のアクセント。
// 船体はダークグレー金属質(roughness 0.6, metalness 0.8)。
// ============================================================

import * as THREE from 'three';

export const PLAYER_ACCENT = 0x4fd1ff;
export const ENEMY_ACCENT = 0xff7a45;

const hullMaterial = new THREE.MeshStandardMaterial({
  color: 0x33363c,
  roughness: 0.6,
  metalness: 0.8,
});

const darkHullMaterial = new THREE.MeshStandardMaterial({
  color: 0x24262b,
  roughness: 0.65,
  metalness: 0.75,
});

function accentMaterial(accentColor) {
  return new THREE.MeshStandardMaterial({
    color: 0x111111,
    roughness: 0.4,
    metalness: 0.5,
    emissive: new THREE.Color(accentColor),
    emissiveIntensity: 1.4,
  });
}

function makeAccentStrip(length, width, height, accentColor) {
  const geo = new THREE.BoxGeometry(width, height, length);
  const mesh = new THREE.Mesh(geo, accentMaterial(accentColor));
  return mesh;
}

// --- エンジングロー(推力に応じて長さが伸縮する加算ブレンドのコーン) -------
function createEngineGlow(accentColor, radius) {
  const geo = new THREE.ConeGeometry(radius, radius * 3, 12, 1, true);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, radius * 1.5);
  const mat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'engineGlow';
  mesh.userData.baseScale = { x: 1, y: 1, z: 1 };
  return mesh;
}

// --- 艦種アイコンスプライト(ズームアウト時の視認性確保。必須) ---------
const ICON_LETTER = {
  flagship: 'F', battleship: 'B', cruiser: 'C', destroyer: 'D', carrier: 'V', support: 'S',
};
const iconTextureCache = new Map();

function getIconTexture(typeId, isPlayer) {
  const key = `${typeId}_${isPlayer}`;
  if (iconTextureCache.has(key)) return iconTextureCache.get(key);

  const accent = isPlayer ? PLAYER_ACCENT : ENEMY_ACCENT;
  const accentHex = `#${accent.toString(16).padStart(6, '0')}`;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // ダイヤ型マーカー
  ctx.strokeStyle = accentHex;
  ctx.fillStyle = 'rgba(4,10,14,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(size / 2, 4);
  ctx.lineTo(size - 4, size / 2);
  ctx.lineTo(size / 2, size - 4);
  ctx.lineTo(4, size / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ICON_LETTER[typeId] || '?', size / 2, size / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  iconTextureCache.set(key, tex);
  return tex;
}

function createIconSprite(typeId, isPlayer) {
  const mat = new THREE.SpriteMaterial({
    map: getIconTexture(typeId, isPlayer),
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.045, 0.045, 1); // sizeAttenuation:false のため画面比率スケール
  sprite.renderOrder = 999;
  sprite.name = 'icon';
  sprite.visible = false;
  return sprite;
}

// --- 耐久度バー(シールド/装甲を常時表示する小さなスプライト) -----------
function drawHealthBar(sprite, shieldRatio, armorRatio) {
  const ctx = sprite.userData.ctx;
  const canvas = ctx.canvas;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(4,10,14,0.72)';
  ctx.fillRect(0, 0, w, h);

  const accentHex = `#${sprite.userData.accent.toString(16).padStart(6, '0')}`;
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, w - 1.5, h - 1.5);

  const barH = (h - 3) / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(1, 1, w - 2, barH);
  ctx.fillStyle = '#4fd1ff';
  ctx.fillRect(1, 1, (w - 2) * Math.max(0, shieldRatio), barH);

  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(1, 2 + barH, w - 2, barH);
  ctx.fillStyle = '#ffb347';
  ctx.fillRect(1, 2 + barH, (w - 2) * Math.max(0, armorRatio), barH);

  sprite.userData.texture.needsUpdate = true;
  sprite.userData.lastShield = shieldRatio;
  sprite.userData.lastArmor = armorRatio;
}

function createHealthBarSprite(isPlayer, length) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 22;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  // sizeAttenuation:true にして艦の実サイズに連動させる(遠景/ズームアウト時に
  // 艦を覆い隠すほど大きく見えてしまうのを防ぐ)。
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, sizeAttenuation: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(length * 0.13, length * 0.032, 1);
  sprite.renderOrder = 998;
  sprite.name = 'healthBar';
  sprite.userData.ctx = ctx;
  sprite.userData.texture = tex;
  sprite.userData.accent = isPlayer ? PLAYER_ACCENT : ENEMY_ACCENT;
  sprite.userData.lastShield = -1;
  sprite.userData.lastArmor = -1;
  drawHealthBar(sprite, 1, 1);
  return sprite;
}

/** シールド/装甲の残量比率が変化した時だけキャンバスを再描画する(負荷軽減)。 */
export function updateHealthBarSprite(sprite, shieldRatio, armorRatio) {
  const d = sprite.userData;
  if (Math.abs(d.lastShield - shieldRatio) < 0.01 && Math.abs(d.lastArmor - armorRatio) < 0.01) return;
  drawHealthBar(sprite, shieldRatio, armorRatio);
}

// --- 選択リング(選択中の艦の足元に表示、回転させる) -----------------
export function createSelectionRing(radius, accentColor) {
  const geo = new THREE.RingGeometry(radius * 0.92, radius, 40);
  const mat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ring = new THREE.Mesh(geo, mat);
  ring.rotation.x = -Math.PI / 2;
  ring.name = 'selectionRing';
  ring.visible = false;
  return ring;
}

// --- 艦種別シルエット -----------------------------------------------
// 各buildXxxは { group, engines: [engineGlowMesh...] } を返す

function buildFlagship(len, accent) {
  const g = new THREE.Group();
  const bodyLen = len;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(len * 0.22, len * 0.11, bodyLen), hullMaterial);
  g.add(hull);

  // 中央ブリッジ塔
  const bridge = new THREE.Mesh(new THREE.CylinderGeometry(len * 0.05, len * 0.07, len * 0.22, 8), darkHullMaterial);
  bridge.position.set(0, len * 0.13, len * 0.08);
  g.add(bridge);
  const bridgeTop = new THREE.Mesh(new THREE.ConeGeometry(len * 0.045, len * 0.08, 8), darkHullMaterial);
  bridgeTop.position.set(0, len * 0.26, len * 0.08);
  g.add(bridgeTop);

  // 左右ウイング
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(len * 0.32, len * 0.03, len * 0.42), hullMaterial);
    wing.position.set(side * len * 0.22, -len * 0.01, -len * 0.05);
    g.add(wing);
    const strip = makeAccentStrip(len * 0.36, len * 0.015, len * 0.015, accent);
    strip.position.set(side * len * 0.22, len * 0.015, -len * 0.05);
    g.add(strip);
  }

  const spine = makeAccentStrip(bodyLen * 0.9, len * 0.02, len * 0.02, accent);
  spine.position.set(0, len * 0.06, 0);
  g.add(spine);

  const engines = [];
  for (const side of [-1, 1]) {
    const e = createEngineGlow(accent, len * 0.06);
    e.position.set(side * len * 0.1, 0, -bodyLen / 2);
    g.add(e);
    engines.push(e);
  }
  return { group: g, engines };
}

function buildBattleship(len, accent) {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(len * 0.26, len * 0.14, len), hullMaterial);
  g.add(hull);

  // 箱型の砲塔を等間隔で並べる
  const turretCount = 3;
  for (let i = 0; i < turretCount; i++) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(len * 0.14, len * 0.06, len * 0.1), darkHullMaterial);
    t.position.set(0, len * 0.1, len * 0.32 - i * len * 0.32);
    g.add(t);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(len * 0.012, len * 0.012, len * 0.16, 6), darkHullMaterial);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, len * 0.1, len * 0.32 - i * len * 0.32 + len * 0.1);
    g.add(barrel);
  }

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(len * 0.16, len * 0.12, len * 0.14), darkHullMaterial);
  bridge.position.set(0, len * 0.14, -len * 0.1);
  g.add(bridge);

  const strip = makeAccentStrip(len * 0.9, len * 0.015, len * 0.015, accent);
  strip.position.set(0, len * 0.075, 0);
  g.add(strip);

  const engines = [];
  for (const side of [-0.15, 0.15]) {
    const e = createEngineGlow(accent, len * 0.05);
    e.position.set(side * len, -len * 0.02, -len / 2);
    g.add(e);
    engines.push(e);
  }
  return { group: g, engines };
}

function buildCruiser(len, accent) {
  const g = new THREE.Group();
  // 細長い菱形(ダイアモンド断面のLathe)
  const pts = [
    new THREE.Vector2(0, -len / 2),
    new THREE.Vector2(len * 0.09, -len * 0.1),
    new THREE.Vector2(len * 0.06, len * 0.35),
    new THREE.Vector2(0, len / 2),
  ];
  const lathe = new THREE.LatheGeometry(pts, 4);
  const hull = new THREE.Mesh(lathe, hullMaterial);
  hull.rotation.x = Math.PI / 2;
  hull.rotation.z = Math.PI / 4;
  g.add(hull);

  const spine = makeAccentStrip(len * 0.8, len * 0.02, len * 0.02, accent);
  spine.position.y = len * 0.06;
  g.add(spine);

  const engines = [createEngineGlow(accent, len * 0.05)];
  engines[0].position.set(0, 0, -len / 2);
  g.add(engines[0]);
  return { group: g, engines };
}

function buildDestroyer(len, accent) {
  const g = new THREE.Group();
  // 矢じり型(コーンを潰した形)
  const geo = new THREE.ConeGeometry(len * 0.16, len, 4);
  geo.rotateX(Math.PI / 2);
  geo.rotateY(Math.PI / 4);
  const hull = new THREE.Mesh(geo, hullMaterial);
  g.add(hull);

  const strip = makeAccentStrip(len * 0.6, len * 0.02, len * 0.02, accent);
  strip.position.y = len * 0.05;
  g.add(strip);

  const engines = [createEngineGlow(accent, len * 0.045)];
  engines[0].position.set(0, 0, -len / 2);
  g.add(engines[0]);
  return { group: g, engines };
}

function buildCarrier(len, accent) {
  const g = new THREE.Group();
  // 平たい甲板を持つ長方形
  const deck = new THREE.Mesh(new THREE.BoxGeometry(len * 0.32, len * 0.05, len), hullMaterial);
  g.add(deck);
  const hullBelow = new THREE.Mesh(new THREE.BoxGeometry(len * 0.22, len * 0.08, len * 0.9), darkHullMaterial);
  hullBelow.position.y = -len * 0.05;
  g.add(hullBelow);

  // 艦橋(右舷寄り、空母らしいアイランド)
  const island = new THREE.Mesh(new THREE.BoxGeometry(len * 0.06, len * 0.16, len * 0.14), darkHullMaterial);
  island.position.set(len * 0.14, len * 0.12, len * 0.05);
  g.add(island);

  // 甲板ライン(発艦アクセント)
  const strip = makeAccentStrip(len * 0.85, len * 0.01, len * 0.01, accent);
  strip.position.y = len * 0.026;
  g.add(strip);

  const engines = [];
  for (const side of [-0.12, 0.12]) {
    const e = createEngineGlow(accent, len * 0.045);
    e.position.set(side * len, -len * 0.03, -len / 2);
    g.add(e);
    engines.push(e);
  }
  return { group: g, engines };
}

function buildSupport(len, accent) {
  const g = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(len * 0.11, len * 0.11, len * 0.8, 12), hullMaterial);
  tank.rotation.x = Math.PI / 2;
  g.add(tank);
  const capF = new THREE.Mesh(new THREE.SphereGeometry(len * 0.11, 12, 8), hullMaterial);
  capF.position.z = len * 0.4;
  g.add(capF);
  const capB = new THREE.Mesh(new THREE.SphereGeometry(len * 0.11, 12, 8), hullMaterial);
  capB.position.z = -len * 0.4;
  g.add(capB);

  const strip = makeAccentStrip(len * 0.7, len * 0.015, len * 0.015, accent);
  strip.position.y = len * 0.12;
  g.add(strip);

  const engines = [createEngineGlow(accent, len * 0.05)];
  engines[0].position.set(0, 0, -len * 0.45);
  g.add(engines[0]);
  return { group: g, engines };
}

const BUILDERS = {
  flagship: buildFlagship,
  battleship: buildBattleship,
  cruiser: buildCruiser,
  destroyer: buildDestroyer,
  carrier: buildCarrier,
  support: buildSupport,
};

/**
 * 艦船メッシュを生成する。
 * @param {string} typeId ShipTypesのID
 * @param {number} length 艦の全長(艦種テーブルの値)
 * @param {boolean} isPlayer 自軍かどうか(アクセント色決定)
 * @returns {THREE.Group} userData.engines, userData.selectionRing を持つGroup
 */
export function createShipMesh(typeId, length, isPlayer) {
  const accent = isPlayer ? PLAYER_ACCENT : ENEMY_ACCENT;
  const builder = BUILDERS[typeId] || buildDestroyer;
  const { group, engines } = builder(length, accent);
  group.name = `ShipMesh_${typeId}`;

  const ring = createSelectionRing(length * 0.75, accent);
  ring.position.y = -length * 0.08;
  group.add(ring);

  const icon = createIconSprite(typeId, isPlayer);
  icon.position.y = length * 0.4;
  group.add(icon);

  const healthBar = createHealthBarSprite(isPlayer, length);
  healthBar.position.y = length * 0.26;
  group.add(healthBar);

  group.userData.engines = engines;
  group.userData.selectionRing = ring;
  group.userData.icon = icon;
  group.userData.healthBar = healthBar;
  group.userData.accentColor = accent;

  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });

  return group;
}

/** 艦載機(1機分)の三角形メッシュを生成 */
export function createFighterMesh(isPlayer) {
  const accent = isPlayer ? PLAYER_ACCENT : ENEMY_ACCENT;
  const geo = new THREE.ConeGeometry(2.4, 8, 3);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x22242a,
    roughness: 0.5,
    metalness: 0.7,
    emissive: new THREE.Color(accent),
    emissiveIntensity: 0.6,
  });
  return new THREE.Mesh(geo, mat);
}
