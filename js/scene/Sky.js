// ============================================================
// Sky.js — 星空・星雲・遠景の惑星
// 外部テクスチャを使わず、Canvas2Dで手続き的にテクスチャを生成する。
// ============================================================

import * as THREE from 'three';

// --- 星雲用テクスチャをCanvas2Dで手続き生成 ---------------------
function createNebulaTexture(colorA, colorB) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, size, size);

  // ふわっとした雲状のグラデーションを何層も重ねて星雲っぽくする
  const blobCount = 22;
  for (let i = 0; i < blobCount; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = size * (0.12 + Math.random() * 0.28);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = Math.random() > 0.5 ? colorA : colorB;
    grad.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${0.18 + Math.random() * 0.18})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// --- 惑星の表面テクスチャ(ガス惑星の縞模様)をCanvas2Dで生成 -------
function createGasGiantTexture() {
  const w = 512, h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const baseHueA = 28; // オレンジ系
  const baseHueB = 340; // 赤紫系
  for (let y = 0; y < h; y++) {
    const t = y / h;
    const hue = baseHueA + (baseHueB - baseHueA) * t + Math.sin(t * 18) * 6;
    const light = 35 + Math.sin(t * 40) * 8 + Math.random() * 6;
    ctx.fillStyle = `hsl(${hue}, 55%, ${light}%)`;
    ctx.fillRect(0, y, w, 1);
  }
  // 大きな渦(台風の目)を1つ
  const spotGrad = ctx.createRadialGradient(w * 0.65, h * 0.55, 4, w * 0.65, h * 0.55, 40);
  spotGrad.addColorStop(0, 'rgba(255,140,90,0.9)');
  spotGrad.addColorStop(1, 'rgba(255,140,90,0)');
  ctx.fillStyle = spotGrad;
  ctx.beginPath();
  ctx.ellipse(w * 0.65, h * 0.55, 55, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

export function buildSky(scene) {
  const group = new THREE.Group();
  group.name = 'Sky';

  // --- 星: Points 8000個 -----------------------------------
  const STAR_COUNT = 8000;
  const positions = new Float32Array(STAR_COUNT * 3);
  const colors = new Float32Array(STAR_COUNT * 3);
  const RADIUS = 12000;
  for (let i = 0; i < STAR_COUNT; i++) {
    // 球殻状にランダム分布
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = RADIUS * (0.7 + Math.random() * 0.3);
    positions[i * 3 + 0] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const tint = 0.7 + Math.random() * 0.3;
    const warm = Math.random() < 0.15;
    colors[i * 3 + 0] = warm ? tint : tint * 0.85;
    colors[i * 3 + 1] = tint * 0.9;
    colors[i * 3 + 2] = warm ? tint * 0.75 : tint;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 6,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // --- 星雲(板ポリ2〜3枚) ------------------------------------
  const nebulaConfigs = [
    { color: { r: 79, g: 209, b: 255 }, color2: { r: 140, g: 90, b: 255 }, pos: [-4000, 800, -3000], scale: 6000 },
    { color: { r: 255, g: 122, b: 69 }, color2: { r: 255, g: 60, b: 120 }, pos: [4500, -600, 2500], scale: 5500 },
    { color: { r: 90, g: 255, b: 200 }, color2: { r: 60, g: 120, b: 255 }, pos: [1000, -1500, -5000], scale: 5000 },
  ];
  for (const cfg of nebulaConfigs) {
    const tex = createNebulaTexture(cfg.color, cfg.color2);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(...cfg.pos);
    sprite.scale.set(cfg.scale, cfg.scale, 1);
    group.add(sprite);
  }

  // --- 遠景のガス惑星 -----------------------------------------
  const planetTex = createGasGiantTexture();
  const planetGeo = new THREE.SphereGeometry(1600, 48, 32);
  const planetMat = new THREE.MeshStandardMaterial({
    map: planetTex,
    roughness: 1.0,
    metalness: 0.0,
    emissive: new THREE.Color(0x22150a),
    emissiveIntensity: 0.4,
  });
  const planet = new THREE.Mesh(planetGeo, planetMat);
  planet.position.set(-7000, 1200, -8000);
  group.add(planet);

  // 惑星の環(薄いリング)
  const ringGeo = new THREE.RingGeometry(2100, 2900, 64);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffcf9e,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2.6;
  ring.position.copy(planet.position);
  group.add(ring);

  scene.add(group);

  return {
    group,
    planet,
    update(dt) {
      planet.rotation.y += dt * 0.004;
      stars.rotation.y += dt * 0.0003;
    },
  };
}
