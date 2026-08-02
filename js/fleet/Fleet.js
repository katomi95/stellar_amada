// ============================================================
// Fleet.js — 艦隊のまとまり
// 旗艦を原点とする陣形アンカー(anchor)と方位(heading)を管理し、
// 各艦のスロット目標座標を毎フレーム計算して割り当てる。
// CP(指揮ポイント)、陣形状態、命令キュー(Ordersから利用)もここで保持する。
// ============================================================

import * as THREE from 'three';
import { BALANCE } from '../data/balance.js';
import { computeFormationSlots, getFormationBonus } from './Formations.js';

const SLOT_ARRIVAL_THRESHOLD = 45; // これ以内なら「スロットに収まった」とみなす

export class Fleet {
  constructor(isPlayer, name) {
    this.isPlayer = isPlayer;
    this.name = name;
    this.ships = [];
    this.flagship = null;

    this.anchor = new THREE.Vector3();
    this.heading = isPlayer ? 0 : Math.PI;
    this.desiredHeading = this.heading;
    this.moveTarget = null;

    this.formationId = 'wedge';
    this.spacingLevel = 'standard';
    this.formationTransition = { active: false, progress: 1 };
    this._slotMap = new Map();

    this.cp = BALANCE.CP_MAX;
    this.cpMax = BALANCE.CP_MAX;

    this.orderQueue = []; // Orders.js が {ship, orderType, target, executeAt} を積む
    this.jammed = false;  // シナリオ側でジャミング中の敵艦がいる場合true
    this.pendingLaunches = []; // {ship, target} — 艦載機発進(main.js側でシーンに実体化する)

    this._initialMaxTotal = 0;
    this._destroyedCallbacks = [];
    this._moraleLow = false;
  }

  onShipDestroyed(cb) {
    this._destroyedCallbacks.push(cb);
  }

  addShip(ship, isFlagship = false) {
    ship.isFlagship = isFlagship;
    this.ships.push(ship);
    if (isFlagship) this.flagship = ship;
    this._initialMaxTotal += ship.armorMax + ship.shieldMax;
  }

  setFormation(formationId) {
    if (formationId === this.formationId) return;
    this.formationId = formationId;
    this.formationTransition.active = true;
  }

  setSpacing(level) {
    if (level === this.spacingLevel) return;
    this.spacingLevel = level;
    this.formationTransition.active = true;
  }

  /** 右ドラッグによる方位指定 */
  adjustHeadingByDrag(dx) {
    this.desiredHeading -= dx * 0.006;
  }

  /** 移動命令(Advanceなどから呼ばれる、または簡易右クリック移動) */
  moveTo(point) {
    this.moveTarget = point.clone();
    const dir = new THREE.Vector3().subVectors(point, this.anchor);
    dir.y = 0;
    if (dir.lengthSq() > 1) {
      this.desiredHeading = Math.atan2(dir.x, dir.z);
    }
  }

  get aliveShips() {
    return this.ships.filter((s) => s.alive);
  }

  get combatCapableShips() {
    return this.ships.filter((s) => s.alive && !s.dying);
  }

  /** 戦力ゲージ用: 0〜1 */
  get powerRatio() {
    if (this._initialMaxTotal <= 0) return 0;
    let total = 0;
    for (const s of this.ships) {
      if (!s.alive) continue;
      total += s.shield + s.armor;
    }
    return THREE.MathUtils.clamp(total / this._initialMaxTotal, 0, 1);
  }

  /** 士気低下判定(残存率がしきい値未満) */
  get moraleLow() {
    return this.powerRatio < BALANCE.MORALE_LOW_THRESHOLD;
  }

  getFormationBonus() {
    if (this.formationTransition.active) return {};
    return getFormationBonus(this.formationId);
  }

  /** orderQueueのうち実行時刻に達したものをship.currentOrderへ反映する */
  _processOrderQueue(simTime) {
    if (this.orderQueue.length === 0) return [];
    const ready = [];
    this.orderQueue = this.orderQueue.filter((entry) => {
      if (simTime >= entry.executeAt) {
        ready.push(entry);
        return false;
      }
      return true;
    });
    for (const entry of ready) {
      const { ship, orderId, extra } = entry;
      if (!ship.alive) continue;

      if (orderId === 'launch') {
        // 艦載機発進はワンショットの行動なのでcurrentOrderは変更しない
        this.pendingLaunches.push({ ship, target: extra.target || null });
        continue;
      }

      ship.currentOrder = orderId;
      ship.orderTarget = extra.target || null;
      ship.orderExpireAt = orderId === 'evasive' ? simTime + BALANCE.EVASIVE_DURATION : null;
      if (orderId === 'detach') ship.detached = true;
      if (orderId === 'regroup') {
        ship.detached = false;
        ship.individualTarget = null;
      }
      if (orderId === 'advance' && ship.isFlagship && extra.point) {
        this.moveTo(extra.point);
      }
    }
    return ready;
  }

  /** 自軍で最も近い敵艦を返す(移動系命令の目標算出に使用) */
  _nearestEnemy(ship, opponentFleet) {
    let best = null;
    let bestDist = Infinity;
    for (const enemy of opponentFleet.combatCapableShips) {
      const d = ship.position.distanceTo(enemy.position);
      if (d < bestDist) {
        bestDist = d;
        best = enemy;
      }
    }
    return best;
  }

  update(dt, simTime, opponentFleet = null) {
    // --- CP回復 -------------------------------------------------
    const flagshipDown = !this.flagship || !this.flagship.alive;
    const regen = BALANCE.CP_REGEN_PER_SEC * (flagshipDown ? BALANCE.CP_REGEN_HALVED_FACTOR : 1);
    this.cp = Math.min(this.cpMax, this.cp + regen * dt);

    // --- 命令キューの消化 --------------------------------------
    this._processOrderQueue(simTime);

    // --- 方位のイージング ------------------------------------------
    let diff = this.desiredHeading - this.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.heading += diff * Math.min(1, dt * 1.2);

    // --- アンカー移動 ------------------------------------------
    if (this.moveTarget) {
      const toTarget = new THREE.Vector3().subVectors(this.moveTarget, this.anchor);
      toTarget.y = 0;
      const dist = toTarget.length();
      if (dist < 20) {
        this.moveTarget = null;
      } else {
        const cruiseSpeed = this.flagship ? this.flagship.type.maxSpeed : 50;
        const bonus = this.getFormationBonus();
        const speedMult = bonus.speedMult || 1;
        toTarget.normalize();
        this.anchor.addScaledVector(toTarget, cruiseSpeed * speedMult * dt);
      }
    }
    this.anchor.x = THREE.MathUtils.clamp(this.anchor.x, -BALANCE.MAP_HALF_X, BALANCE.MAP_HALF_X);
    this.anchor.z = THREE.MathUtils.clamp(this.anchor.z, -BALANCE.MAP_HALF_Z, BALANCE.MAP_HALF_Z);

    // --- 陣形スロット再計算 -----------------------------------------
    const activeShips = this.combatCapableShips.filter((s) => !s.detached);
    this._slotMap = computeFormationSlots(this.formationId, activeShips, this.spacingLevel);

    let withinCount = 0;
    for (const [ship, local] of this._slotMap) {
      const world = this._localToWorld(local);
      ship.slotTarget.copy(world);
      // 高度方向は艦が常時ゆるく上下しているため、水平面(XZ)のみで到達判定する
      const dx = ship.position.x - world.x;
      const dz = ship.position.z - world.z;
      if (Math.sqrt(dx * dx + dz * dz) <= SLOT_ARRIVAL_THRESHOLD) withinCount++;
    }
    const total = Math.max(1, this._slotMap.size);
    this.formationTransition.progress = withinCount / total;
    if (this.formationTransition.active && withinCount === total) {
      this.formationTransition.active = false;
    }

    // --- 分派艦: 個別に指定された移動先へ(未指定ならその場に留まる) ---
    for (const ship of this.combatCapableShips) {
      if (!ship.detached) continue;
      if (ship.individualTarget) ship.slotTarget.copy(ship.individualTarget);
      else if (!this._slotMap.has(ship)) ship.slotTarget.copy(ship.position);
    }

    // --- 命令による移動先の上書き(突撃/後退/回避機動) -------------------
    if (opponentFleet) {
      for (const ship of this.combatCapableShips) {
        if (ship.currentOrder === 'charge') {
          const enemy = this._nearestEnemy(ship, opponentFleet);
          if (enemy) ship.slotTarget.copy(enemy.position);
        } else if (ship.currentOrder === 'withdraw') {
          const enemy = this._nearestEnemy(ship, opponentFleet);
          if (enemy) {
            const away = new THREE.Vector3().subVectors(ship.position, enemy.position);
            away.y = 0;
            if (away.lengthSq() < 1) away.set(Math.sin(this.heading + Math.PI), 0, Math.cos(this.heading + Math.PI));
            away.normalize();
            ship.slotTarget.copy(ship.position).addScaledVector(away, 600);
          }
        } else if (ship.currentOrder === 'evasive') {
          // ジグザグ機動: 本来の目標(スロット)に対して左右へ振れるオフセットを加える
          const lateral = Math.sin(simTime * 2.4 + ship.position.x * 0.01) * 140;
          const forward = ship.getForwardVector();
          const right = new THREE.Vector3(forward.z, 0, -forward.x);
          ship.slotTarget.addScaledVector(right, lateral);
        }
      }
    }

    // --- 補給艦による範囲シールド回復補正の事前計算 -------------------
    const supporters = this.ships.filter((s) => s.alive && !s.dying && s.isSupport);

    // --- 各艦の更新 + 撃沈検知 -----------------------------------
    for (const ship of this.ships) {
      const wasAlive = ship.alive;
      if (wasAlive) {
        let regenMult = 1;
        if (ship.currentOrder === 'defensive') {
          regenMult *= BALANCE.ORDER_EFFECTS.defensive.shieldRegenMult;
        }
        for (const sup of supporters) {
          if (sup === ship) continue;
          if (sup.position.distanceTo(ship.position) <= BALANCE.SUPPORT_HEAL_RADIUS) {
            regenMult *= BALANCE.SUPPORT_HEAL_MULT;
            break;
          }
        }
        ship.update(dt, simTime, regenMult);
      }
      if (wasAlive && !ship.alive) {
        for (const cb of this._destroyedCallbacks) cb(ship, this);
      }
    }
  }

  _localToWorld(local) {
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    // ローカル+Zを艦隊前進方向として回転
    const wx = this.anchor.x + local.x * cos + local.z * sin;
    const wz = this.anchor.z - local.x * sin + local.z * cos;
    return new THREE.Vector3(wx, this.anchor.y + (local.y || 0), wz);
  }

  selectOnly(ship) {
    for (const s of this.ships) s.selected = (s === ship);
  }

  selectAll() {
    for (const s of this.ships) s.selected = true;
  }

  clearSelection() {
    for (const s of this.ships) s.selected = false;
  }

  get selectedShips() {
    return this.ships.filter((s) => s.selected);
  }
}
