// ============================================================
// main.js — エントリポイント・ゲームループ
// タイトル → ブリーフィング → 戦闘 → リザルト の画面遷移と、
// シナリオ読み込み・敵AI・Bloom・効果音を統合する。
// ============================================================

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

import { BALANCE } from './data/balance.js';
import { GameClock } from './core/Clock.js';
import { InputManager } from './core/Input.js';
import { buildSky } from './scene/Sky.js';
import { TacticalCamera } from './scene/Camera.js';
import { Ship } from './ships/Ship.js';
import { createFighterMesh, updateHealthBarSprite } from './ships/ShipModel.js';
import { Fleet } from './fleet/Fleet.js';
import { HUD } from './ui/HUD.js';
import { RadarSystem } from './ui/Radar.js';
import { issueOrder, ORDER_LIST } from './fleet/Orders.js';
import { EffectsSystem } from './fx/Effects.js';
import { WeaponSystem } from './combat/Weapons.js';
import { AudioSystem } from './fx/Audio.js';
import { EnemyAI } from './ai/EnemyAI.js';
import { SCENARIOS, getScenario } from './data/scenarios.js';

// ============================================================
// レンダラ / シーン初期化(ゲーム全体で1回だけ)
// ============================================================
const canvas = document.getElementById('app-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x030608, 0.00014);

const tacticalCamera = new TacticalCamera(window.innerWidth / window.innerHeight);
tacticalCamera.desiredTarget.set(0, 0, -900);
tacticalCamera.target.copy(tacticalCamera.desiredTarget);

const hemi = new THREE.HemisphereLight(0x335577, 0x080810, 0.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2e0, 0.9);
sun.position.set(3000, 2000, -1000);
scene.add(sun);

const sky = buildSky(scene);

const grid = new THREE.GridHelper(BALANCE.MAP_HALF_X * 2, 40, 0x1c5068, 0x0c2430);
grid.position.y = -220;
grid.material.transparent = true;
grid.material.opacity = 0.35;
scene.add(grid);

// --- ポストプロセス(Bloom。設定でオフ可能) ------------------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, tacticalCamera.camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.55, 0.5, 0.25);
composer.addPass(bloomPass);
let bloomEnabled = true;

const clock = new GameClock();
const input = new InputManager(canvas);
const audio = new AudioSystem();

// ============================================================
// バトル状態(シナリオ開始のたびに再生成する)
// ============================================================
let playerFleet = null;
let enemyFleet = null;
let effects = null;
let weapons = null;
let enemyAI = null;
let battleActive = false;
let battleStartSimTime = 0;
let stats = { kills: 0, losses: 0 };
let currentDifficulty = 'normal';
let currentScenarioId = 'patrol';

let selectedShip = null;
let selectedEnemyTarget = null;
const SCOPES = ['fleet', 'main', 'escort', 'single'];
const SCOPE_LABELS = { fleet: '全艦隊', main: '主力群', escort: '護衛群', single: '単艦' };
let scopeIndex = 0;

const commandLines = [];
const receivingIndicators = new Map();
const hudRoot = document.getElementById('hud');

// ============================================================
// UI(HUD/レーダー)は1回だけ生成し、内部で最新のplayerFleetを参照する
// ============================================================
const hud = new HUD({
  onFormationSelect: (id) => playerFleet && playerFleet.setFormation(id),
  onSpacingSelect: (level) => playerFleet && playerFleet.setSpacing(level),
  onOrder: (orderId) => handleOrderButton(orderId),
});
const radar = new RadarSystem(document.getElementById('radar-canvas'));
const ORDER_KEY_MAP = Object.fromEntries(ORDER_LIST.map((o) => [o.key, o.id]));

function getScopeTargets() {
  if (!playerFleet) return [];
  const scope = SCOPES[scopeIndex];
  const alive = playerFleet.combatCapableShips;
  if (scope === 'single') return selectedShip ? [selectedShip] : [];
  if (scope === 'main') return alive.filter((s) => !s.isCarrier && !s.isSupport && s.typeId !== 'destroyer');
  if (scope === 'escort') return alive.filter((s) => s.isCarrier || s.isSupport || s.typeId === 'destroyer');
  return alive;
}

function handleOrderButton(orderId) {
  if (!playerFleet || !battleActive) return;
  let targets = getScopeTargets();
  if (targets.length === 0) return;

  if (orderId === 'focus_fire') {
    if (playerFleet.getFormationBonus().noFocusFire) {
      hud.addLog('散開陣では集中砲火は発令できない', 'warn');
      return;
    }
    if (!selectedEnemyTarget || !selectedEnemyTarget.alive) {
      hud.addLog('集中砲火には敵目標の指定が必要', 'warn');
      return;
    }
  }

  if (orderId === 'launch') {
    targets = targets.filter((s) => s.isCarrier);
    if (targets.length === 0) {
      hud.addLog('対象範囲に空母がいない', 'warn');
      return;
    }
  }

  if (orderId === 'detach' && scopeIndex !== SCOPES.indexOf('single')) {
    hud.addLog('単艦分派はTabで単艦スコープを選んでから発令する', 'warn');
    return;
  }

  const extra = (orderId === 'focus_fire' || orderId === 'detach' || orderId === 'launch') ? { target: selectedEnemyTarget } : {};
  const ok = issueOrder(playerFleet, orderId, targets, clock.simTime, extra);
  if (ok) {
    hud.addLog(`命令発行: ${orderId} (対象 ${targets.length}隻)`, 'info');
    audio.playOrder();
    if (playerFleet.flagship) {
      for (const t of targets) spawnCommandLine(playerFleet.flagship.position, t.position);
    }
  }
}

// ============================================================
// 入力配線
// ============================================================
input.on('orbit', ({ dx, dy }) => tacticalCamera.orbit(dx, dy));
input.on('zoom', ({ delta }) => tacticalCamera.zoom(delta));
input.on('headingDrag', ({ dx }) => playerFleet && playerFleet.adjustHeadingByDrag(dx));

const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function screenToRay(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(ndc, tacticalCamera.camera);
  return raycaster;
}

input.on('leftClick', ({ clientX, clientY }) => {
  if (!battleActive) return;
  const ray = screenToRay(clientX, clientY);
  const playerMeshes = playerFleet.ships.filter((s) => s.alive).map((s) => s.mesh);
  const enemyMeshes = enemyFleet.ships.filter((s) => s.alive).map((s) => s.mesh);

  const playerHits = ray.intersectObjects(playerMeshes, true);
  if (playerHits.length > 0) {
    let obj = playerHits[0].object;
    while (obj.parent && !obj.userData.engines) obj = obj.parent;
    const ship = playerFleet.ships.find((s) => s.mesh === obj);
    if (ship) {
      selectedShip = ship;
      playerFleet.selectOnly(ship);
      hud.updateSelectedInfo(ship);
      return;
    }
  }

  const enemyHits = ray.intersectObjects(enemyMeshes, true);
  if (enemyHits.length > 0) {
    let obj = enemyHits[0].object;
    while (obj.parent && !obj.userData.engines) obj = obj.parent;
    const ship = enemyFleet.ships.find((s) => s.mesh === obj);
    if (ship) {
      if (selectedEnemyTarget) selectedEnemyTarget.selected = false;
      selectedEnemyTarget = ship;
      ship.selected = true;
      hud.addLog(`目標指定: ${ship.type.name} ${ship.name}`, 'info');
      return;
    }
  }

  selectedShip = null;
  playerFleet.clearSelection();
  hud.updateSelectedInfo(null);
});

input.on('rightClick', ({ clientX, clientY }) => {
  if (!battleActive) return;
  const ray = screenToRay(clientX, clientY);
  const point = new THREE.Vector3();
  if (!ray.ray.intersectPlane(groundPlane, point)) return;

  if (selectedShip && selectedShip.detached && scopeIndex === SCOPES.indexOf('single')) {
    selectedShip.individualTarget = point.clone();
    hud.addLog(`${selectedShip.name}に個別移動指示`, 'info');
    return;
  }

  const targets = getScopeTargets();
  if (targets.length === 0) return;
  const ok = issueOrder(playerFleet, 'advance', targets, clock.simTime, { point: point.clone() });
  if (ok) {
    hud.addLog('全艦前進(移動地点指定)', 'info');
    audio.playOrder();
    if (playerFleet.flagship) {
      for (const t of targets) spawnCommandLine(playerFleet.flagship.position, t.position);
    }
  } else {
    hud.addLog('CP不足で前進命令を発行できない', 'warn');
  }
});

const arrowState = { up: false, down: false, left: false, right: false };
input.on('keydown', ({ code }) => {
  if (code === 'Space') {
    if (battleActive) clock.togglePause();
  } else if (code === 'Digit1') {
    clock.setTimeScaleIndex(0);
  } else if (code === 'Digit2') {
    clock.setTimeScaleIndex(1);
  } else if (code === 'Digit3') {
    clock.setTimeScaleIndex(2);
  } else if (code === 'KeyC') {
    tacticalCamera.cycleMode();
  } else if (code === 'Escape') {
    if (battleActive) togglePauseMenu();
  } else if (code === 'Tab') {
    if (battleActive) {
      scopeIndex = (scopeIndex + 1) % SCOPES.length;
      hud.updateSelectionScope(SCOPE_LABELS[SCOPES[scopeIndex]]);
    }
  } else {
    const orderDef = ORDER_KEY_MAP[code];
    if (orderDef) handleOrderButton(orderDef);
  }
  setArrow(code, true);
});
input.on('keyup', ({ code }) => setArrow(code, false));
function setArrow(code, val) {
  if (code === 'ArrowUp') arrowState.up = val;
  if (code === 'ArrowDown') arrowState.down = val;
  if (code === 'ArrowLeft') arrowState.left = val;
  if (code === 'ArrowRight') arrowState.right = val;
}

function spawnCommandLine(fromPos, toPos) {
  const geo = new THREE.BufferGeometry().setFromPoints([fromPos.clone(), toPos.clone()]);
  const mat = new THREE.LineBasicMaterial({ color: 0x4fd1ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  commandLines.push({ line, life: 0.6 });
}

// ============================================================
// 艦載機(発艦→飛行→雷撃→帰艦→90秒クールダウン)
// ============================================================
function tryLaunchSquadron(fleet, opponentFleet, event) {
  const { ship, target } = event;
  if (!ship.alive || !ship.isCarrier) return;
  const squadron = ship.squadrons.find((sq) => sq.state === 'docked' && sq.cooldown <= 0);
  if (!squadron) {
    hud.addLog(`${ship.name}: 出撃可能な艦載機隊がない`, 'warn');
    return;
  }
  const enemy = (target && target.alive) ? target : opponentFleet.combatCapableShips
    .reduce((best, e) => (!best || ship.position.distanceTo(e.position) < ship.position.distanceTo(best.position) ? e : best), null);
  if (!enemy) return;

  squadron.state = 'outbound';
  squadron.target = enemy;
  squadron.carrier = ship;
  squadron.aircraft = BALANCE.SQUADRON_SIZE;
  squadron.group = new THREE.Group();
  squadron.fighters = [];
  for (let i = 0; i < BALANCE.SQUADRON_SIZE; i++) {
    const fighter = createFighterMesh(fleet.isPlayer);
    fighter.position.set((i % 3 - 1) * 8, 0, -Math.floor(i / 3) * 10);
    squadron.group.add(fighter);
    squadron.fighters.push(fighter);
  }
  squadron.group.position.copy(ship.position);
  scene.add(squadron.group);
  hud.addLog(`${ship.name}: 艦載機隊 発艦!`, 'info');
}

function updateSquadrons(fleet, opponentFleet, dt) {
  for (const ship of fleet.ships) {
    if (!ship.isCarrier) continue;
    for (const sq of ship.squadrons) {
      if (sq.state === 'docked') {
        sq.cooldown = Math.max(0, sq.cooldown - dt);
        continue;
      }
      if (sq.state === 'outbound') {
        if (sq.target && sq.target.alive && sq.aircraft > 0) {
          const chance = sq.target.type.aaValue * BALANCE.SQUADRON_AA_KILL_CHANCE_PER_SEC * dt;
          if (Math.random() < chance) {
            sq.aircraft -= 1;
            const f = sq.fighters.pop();
            if (f) sq.group.remove(f);
            if (sq.aircraft <= 0) hud.addLog(`${ship.name}の艦載機隊が全滅`, 'danger');
          }
        }
        const aimPos = (sq.target && sq.target.alive) ? sq.target.position : ship.position;
        const toAim = new THREE.Vector3().subVectors(aimPos, sq.group.position);
        const dist = toAim.length();
        if (sq.aircraft <= 0 || dist < 40 || !sq.target || !sq.target.alive) {
          if (sq.aircraft > 0 && sq.target && sq.target.alive) {
            const dmg = BALANCE.SQUADRON_TORPEDO_DAMAGE * (sq.aircraft / BALANCE.SQUADRON_SIZE);
            sq.target.receiveDamage(dmg, { shieldMult: 1, armorMult: 1 });
            effects.spawnImpactSpark(sq.target.position.clone());
            hud.addLog(`${ship.name}艦載機隊、雷撃命中!`, 'warn');
          }
          sq.state = 'returning';
        } else {
          toAim.normalize();
          sq.group.position.addScaledVector(toAim, BALANCE.SQUADRON_SPEED * dt);
          sq.group.lookAt(aimPos);
        }
        continue;
      }
      if (sq.state === 'returning') {
        const toCarrier = new THREE.Vector3().subVectors(ship.position, sq.group.position);
        const dist = toCarrier.length();
        if (dist < 40) {
          scene.remove(sq.group);
          sq.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
          sq.group = null;
          sq.fighters = [];
          sq.state = 'docked';
          sq.cooldown = BALANCE.SQUADRON_CYCLE_SEC;
        } else {
          toCarrier.normalize();
          sq.group.position.addScaledVector(toCarrier, BALANCE.SQUADRON_SPEED * dt);
          sq.group.lookAt(ship.position);
        }
      }
    }
  }
}

function updateReceivingIndicators(simTime) {
  const activeShips = new Set();
  if (playerFleet && enemyFleet) {
    for (const ship of [...playerFleet.ships, ...enemyFleet.ships]) {
      if (!ship.alive || ship.receivingOrderUntil <= simTime) continue;
      activeShips.add(ship);
      let el = receivingIndicators.get(ship);
      if (!el) {
        el = document.createElement('div');
        el.className = 'receiving-indicator';
        el.textContent = '▸受信中';
        hudRoot.appendChild(el);
        receivingIndicators.set(ship, el);
      }
      const screenPos = ship.position.clone().add(new THREE.Vector3(0, ship.type.length * 0.5, 0));
      screenPos.project(tacticalCamera.camera);
      const x = (screenPos.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-screenPos.y * 0.5 + 0.5) * window.innerHeight;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.display = screenPos.z < 1 ? 'block' : 'none';
    }
  }
  for (const [ship, el] of receivingIndicators) {
    if (!activeShips.has(ship)) {
      el.remove();
      receivingIndicators.delete(ship);
    }
  }
}

// ============================================================
// シナリオ読み込み・後片付け
// ============================================================
function teardownBattle() {
  audio.stopBGM();
  if (playerFleet) {
    for (const ship of playerFleet.ships) {
      scene.remove(ship.mesh);
      for (const sq of ship.squadrons || []) if (sq.group) scene.remove(sq.group);
    }
  }
  if (enemyFleet) {
    for (const ship of enemyFleet.ships) {
      scene.remove(ship.mesh);
      for (const sq of ship.squadrons || []) if (sq.group) scene.remove(sq.group);
    }
  }
  for (const c of commandLines) {
    scene.remove(c.line);
    c.line.geometry.dispose();
    c.line.material.dispose();
  }
  commandLines.length = 0;
  for (const [, el] of receivingIndicators) el.remove();
  receivingIndicators.clear();
  selectedShip = null;
  selectedEnemyTarget = null;
  scopeIndex = 0;
}

function spawnFleetShips(fleet, composition, isPlayer) {
  composition.forEach((typeId, i) => {
    const ship = new Ship({ typeId, isPlayer, isFlagship: i === 0 });
    ship.setPosition(fleet.anchor.x + (i - composition.length / 2) * 90, 0, fleet.anchor.z + (isPlayer ? -i * 40 : i * 40));
    fleet.addShip(ship, i === 0);
    scene.add(ship.mesh);
  });
}

function handleShipDestroyed(ship) {
  scene.remove(ship.mesh);
  const scale = ship.type.length / 45; // 大型艦ほど爆発を派手に
  effects.spawnExplosion(ship.position.clone(), scale);
  audio.playExplosion(scale);
  const camPos = tacticalCamera.camera.position;
  const dist = camPos.distanceTo(ship.position);
  tacticalCamera.triggerShake(Math.max(2, 34 * scale * (1 - Math.min(1, dist / 3000))));
  hud.addLog(`${ship.type.name} ${ship.name} 撃沈!`, 'danger');
  if (ship.isPlayer) stats.losses++; else stats.kills++;
}

function startBattle(scenarioId, difficulty) {
  teardownBattle();
  const scenario = getScenario(scenarioId);
  currentScenarioId = scenario.id;
  currentDifficulty = difficulty;
  stats = { kills: 0, losses: 0 };

  playerFleet = new Fleet(true, 'PLAYER');
  playerFleet.anchor.set(scenario.playerStart.x, 0, scenario.playerStart.z);
  playerFleet.heading = 0;
  playerFleet.desiredHeading = 0;
  spawnFleetShips(playerFleet, scenario.playerComposition, true);

  enemyFleet = new Fleet(false, 'ENEMY');
  enemyFleet.anchor.set(scenario.enemyStart.x, 0, scenario.enemyStart.z);
  enemyFleet.heading = Math.PI;
  enemyFleet.desiredHeading = Math.PI;
  spawnFleetShips(enemyFleet, scenario.enemyComposition, false);
  enemyFleet.jammed = !!scenario.jamming;

  // --- 二正面: 一部の敵艦を側面から個別侵攻させる(分派の先行例) -------
  if (scenario.pincer) {
    const flankers = enemyFleet.ships.filter((s) => !s.isFlagship).slice(0, Math.ceil(enemyFleet.ships.length / 2));
    for (const s of flankers) {
      s.detached = true;
      s.setPosition(enemyFleet.anchor.x + 1600, 0, enemyFleet.anchor.z - 400);
      s.individualTarget = new THREE.Vector3(playerFleet.anchor.x + 500, 0, playerFleet.anchor.z + 400);
    }
  }

  // --- 要塞攻略: 旗艦以外は固定砲台としてその場に据え置く -------------
  if (scenario.fortress) {
    for (const s of enemyFleet.ships) {
      if (s.isFlagship) continue;
      s.detached = true;
      s.individualTarget = s.position.clone();
    }
  }

  effects = new EffectsSystem(scene);
  weapons = new WeaponSystem(effects, {
    onLog: (text, level) => hud.addLog(text, level),
    onFire: (type) => {
      if (type === 'beam') audio.playBeam();
      else if (type === 'kinetic') audio.playKinetic();
      else if (type === 'missile') audio.playMissile();
    },
    onHit: (damage, isFlagship) => {
      tacticalCamera.triggerShake(Math.min(10, damage * 0.02) * (isFlagship ? 1.3 : 1));
    },
  });
  playerFleet.onShipDestroyed(handleShipDestroyed);
  enemyFleet.onShipDestroyed(handleShipDestroyed);

  audio.startBGM();

  enemyAI = new EnemyAI(enemyFleet, playerFleet, difficulty);

  battleStartSimTime = clock.simTime;
  battleActive = true;
  clock.paused = false;

  document.getElementById('screen-title').classList.add('hidden');
  document.getElementById('screen-briefing').classList.add('hidden');
  document.getElementById('screen-result').classList.add('hidden');
  document.getElementById('game-root').classList.remove('hidden');
  document.getElementById('pause-menu').classList.add('hidden');
  hud.updateSelectionScope(SCOPE_LABELS[SCOPES[scopeIndex]]);
}

// ============================================================
// 勝敗判定 → リザルト表示
// ============================================================
function computeGrade(elapsed) {
  const survivorRatio = playerFleet.ships.filter((s) => s.alive).length / playerFleet.ships.length;
  const killRatio = stats.kills / Math.max(1, enemyFleet.ships.length);
  const score = survivorRatio * 0.6 + killRatio * 0.4 - Math.min(0.2, elapsed / 3000);
  if (score > 0.85) return 'S';
  if (score > 0.65) return 'A';
  if (score > 0.4) return 'B';
  return 'C';
}

function endBattle(victory) {
  battleActive = false;
  audio.stopBGM();
  const elapsed = clock.simTime - battleStartSimTime;
  document.getElementById('result-headline').textContent = victory ? 'VICTORY' : 'DEFEAT';
  document.getElementById('result-headline').style.color = victory ? '#4fd1ff' : '#ff5a5a';
  document.getElementById('result-grade').textContent = victory ? computeGrade(elapsed) : '-';
  document.getElementById('result-kills').textContent = `${stats.kills}`;
  document.getElementById('result-losses').textContent = `${stats.losses}`;
  document.getElementById('result-survivors').textContent = `${playerFleet.ships.filter((s) => s.alive).length} / ${playerFleet.ships.length}`;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(Math.floor(elapsed % 60)).padStart(2, '0');
  document.getElementById('result-time').textContent = `${mm}:${ss}`;

  document.getElementById('game-root').classList.add('hidden');
  document.getElementById('screen-result').classList.remove('hidden');
}

function checkVictoryDefeat() {
  if (!battleActive) return;
  if (enemyFleet.flagship && !enemyFleet.flagship.alive) {
    endBattle(true);
  } else if (playerFleet.combatCapableShips.length === 0) {
    endBattle(false);
  }
}

// ============================================================
// タイトル / ブリーフィング / リザルト画面
// ============================================================
const screenTitle = document.getElementById('screen-title');
const screenBriefing = document.getElementById('screen-briefing');
const screenResult = document.getElementById('screen-result');

document.querySelectorAll('.diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    currentDifficulty = btn.dataset.diff;
  });
});

const scenarioSelectEl = document.getElementById('scenario-select');
SCENARIOS.forEach((sc, i) => {
  const btn = document.createElement('button');
  btn.className = 'scenario-btn' + (i === 0 ? ' selected' : '');
  btn.textContent = sc.name;
  btn.dataset.scenario = sc.id;
  btn.addEventListener('click', () => {
    document.querySelectorAll('.scenario-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    currentScenarioId = sc.id;
  });
  scenarioSelectEl.appendChild(btn);
});
currentScenarioId = SCENARIOS[0].id;

function populateBriefing(scenario) {
  document.getElementById('briefing-title').textContent = `MISSION BRIEFING — ${scenario.name}`;
  document.getElementById('briefing-desc').textContent = scenario.description;
  document.getElementById('briefing-conditions').textContent = scenario.conditionsText;

  const friendlyList = document.getElementById('briefing-friendly-list');
  friendlyList.innerHTML = '';
  const counts = {};
  for (const t of scenario.playerComposition) counts[t] = (counts[t] || 0) + 1;
  for (const [type, count] of Object.entries(counts)) {
    const li = document.createElement('li');
    li.textContent = `${type} ×${count}`;
    friendlyList.appendChild(li);
  }

  const enemyList = document.getElementById('briefing-enemy-list');
  enemyList.innerHTML = '';
  const ecounts = {};
  for (const t of scenario.enemyComposition) ecounts[t] = (ecounts[t] || 0) + 1;
  for (const [type, count] of Object.entries(ecounts)) {
    const li = document.createElement('li');
    li.textContent = `${type} ×${count}`;
    enemyList.appendChild(li);
  }
}

document.getElementById('btn-start').addEventListener('click', () => {
  screenTitle.classList.add('hidden');
  populateBriefing(getScenario(currentScenarioId));
  screenBriefing.classList.remove('hidden');
});
document.getElementById('btn-back-title').addEventListener('click', () => {
  screenBriefing.classList.add('hidden');
  screenTitle.classList.remove('hidden');
});
document.getElementById('btn-engage').addEventListener('click', () => {
  startBattle(currentScenarioId, currentDifficulty);
});
document.getElementById('btn-retry').addEventListener('click', () => {
  screenResult.classList.add('hidden');
  startBattle(currentScenarioId, currentDifficulty);
});
document.getElementById('btn-result-title').addEventListener('click', () => {
  teardownBattle();
  screenResult.classList.add('hidden');
  screenTitle.classList.remove('hidden');
});

document.getElementById('btn-howto').addEventListener('click', () => {
  document.getElementById('howto-panel').classList.remove('hidden');
});
document.getElementById('btn-howto-close').addEventListener('click', () => {
  document.getElementById('howto-panel').classList.add('hidden');
});

const pauseOverlay = document.getElementById('pause-overlay');
const pauseMenu = document.getElementById('pause-menu');
function togglePauseMenu() {
  pauseMenu.classList.toggle('hidden');
}
document.getElementById('btn-resume').addEventListener('click', togglePauseMenu);
document.getElementById('btn-quit-title').addEventListener('click', () => {
  teardownBattle();
  battleActive = false;
  pauseMenu.classList.add('hidden');
  document.getElementById('game-root').classList.add('hidden');
  screenTitle.classList.remove('hidden');
});
document.getElementById('btn-toggle-bloom').addEventListener('click', (e) => {
  bloomEnabled = !bloomEnabled;
  e.target.textContent = `Bloom: ${bloomEnabled ? 'ON' : 'OFF'}`;
});
document.getElementById('btn-mute').addEventListener('click', (e) => {
  const muted = audio.toggleMute();
  e.target.textContent = `音: ${muted ? 'OFF' : 'ON'}`;
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  tacticalCamera.setAspect(window.innerWidth / window.innerHeight);
});

// ============================================================
// ゲームループ
// ============================================================
let lastReal = performance.now();

function animate() {
  requestAnimationFrame(animate);

  const now = performance.now();
  let realDt = (now - lastReal) / 1000;
  lastReal = now;
  realDt = Math.min(realDt, 0.05);

  const simDt = clock.tick(realDt);

  const panDx = (arrowState.right ? 1 : 0) - (arrowState.left ? 1 : 0);
  const panDz = (arrowState.down ? 1 : 0) - (arrowState.up ? 1 : 0);
  if (panDx || panDz) tacticalCamera.pan(panDx, panDz, realDt);

  if (battleActive && simDt > 0) {
    playerFleet.update(simDt, clock.simTime, enemyFleet);
    enemyFleet.update(simDt, clock.simTime, playerFleet);
    weapons.update(simDt, playerFleet, enemyFleet);
    effects.update(simDt);
    enemyAI.update(simDt, clock.simTime);

    for (const ev of playerFleet.pendingLaunches) tryLaunchSquadron(playerFleet, enemyFleet, ev);
    playerFleet.pendingLaunches.length = 0;
    for (const ev of enemyFleet.pendingLaunches) tryLaunchSquadron(enemyFleet, playerFleet, ev);
    enemyFleet.pendingLaunches.length = 0;
    updateSquadrons(playerFleet, enemyFleet, simDt);
    updateSquadrons(enemyFleet, playerFleet, simDt);

    checkVictoryDefeat();
  }

  for (let i = commandLines.length - 1; i >= 0; i--) {
    const c = commandLines[i];
    c.life -= realDt;
    c.line.material.opacity = Math.max(0, c.life / 0.6) * 0.9;
    if (c.life <= 0) {
      scene.remove(c.line);
      c.line.geometry.dispose();
      c.line.material.dispose();
      commandLines.splice(i, 1);
    }
  }

  sky.update(realDt);
  const followTarget = playerFleet && playerFleet.flagship ? playerFleet.flagship.position : null;
  tacticalCamera.update(realDt, followTarget);

  if (battleActive) {
    const camPos = tacticalCamera.camera.position;
    for (const ship of [...playerFleet.ships, ...enemyFleet.ships]) {
      if (!ship.alive) continue;
      const icon = ship.mesh.userData.icon;
      if (icon) icon.visible = camPos.distanceTo(ship.position) > BALANCE.SHIP_ICON_DISTANCE;
      const healthBar = ship.mesh.userData.healthBar;
      if (healthBar) {
        healthBar.visible = !ship.dying;
        updateHealthBarSprite(healthBar, ship.shieldRatio, ship.armorRatio);
      }
    }

    updateReceivingIndicators(clock.simTime);
    radar.render(playerFleet, enemyFleet);

    pauseOverlay.classList.toggle('hidden', !clock.paused);
    hud.updateTopBar(playerFleet, enemyFleet, clock, currentDifficulty);
    hud.updateCP(playerFleet);
    hud.updateFormationPanel(playerFleet);
    hud.updateOrderPanel(playerFleet);
    hud.updateSelectedInfo(selectedShip);
  }

  if (bloomEnabled) {
    composer.render();
  } else {
    renderer.render(scene, tacticalCamera.camera);
  }
}

animate();

console.log('%cSTELLAR ARMADA — 起動完了', 'color:#4fd1ff');

// デバッグ用(コンソールから状態確認できるようにする)
window.__debug = {
  getPlayerFleet: () => playerFleet,
  getEnemyFleet: () => enemyFleet,
  clock, tacticalCamera,
  getWeapons: () => weapons,
  getEffects: () => effects,
  startBattle,
  selectShip: (idx) => { selectedShip = playerFleet.ships[idx]; playerFleet.selectOnly(selectedShip); },
  selectEnemy: (idx) => { selectedEnemyTarget = enemyFleet.ships[idx]; },
  setScope: (name) => { scopeIndex = SCOPES.indexOf(name); },
  order: (id) => handleOrderButton(id),
  getState: () => ({ selectedShip, scopeIndex, scope: SCOPES[scopeIndex], selectedEnemyTarget, battleActive }),
};
