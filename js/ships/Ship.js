// ============================================================
// Ship.js — 1隻の状態と挙動
// 位置・向き・HP/シールド・現在命令・スロット追従などを保持し、
// 毎フレーム update() で移動と回復を処理する。
// ============================================================

import * as THREE from 'three';
import { getShipType } from './ShipTypes.js';
import { createShipMesh } from './ShipModel.js';
import { BALANCE } from '../data/balance.js';

let SHIP_SERIAL = 0;

// 艦名生成用の音節(和風の艦名っぽい響きにする)
const NAME_SYL_A = ['ア', 'イ', 'オ', 'カ', 'キ', 'サ', 'ソ', 'タ', 'ナ', 'ハ', 'ミ', 'ユ', 'リ', 'ワ'];
const NAME_SYL_B = ['オバ', 'ギリ', 'ズマ', 'カゲ', 'タカ', 'ラギ', 'モリ', 'ナミ', 'シオ', 'ホシ'];
function generateShipName() {
  const a = NAME_SYL_A[Math.floor(Math.random() * NAME_SYL_A.length)];
  const b = NAME_SYL_B[Math.floor(Math.random() * NAME_SYL_B.length)];
  return `${a}${b}`;
}

export class Ship {
  constructor({ typeId, isPlayer, isFlagship = false, name = null }) {
    this.id = `ship_${SHIP_SERIAL++}`;
    this.typeId = typeId;
    this.type = getShipType(typeId);
    this.isPlayer = isPlayer;
    this.isFlagship = isFlagship;
    this.isCarrier = !!this.type.isCarrier;
    this.isSupport = !!this.type.isSupport;
    this.name = name || generateShipName();

    this.mesh = createShipMesh(typeId, this.type.length, isPlayer);

    // --- 空間状態 -------------------------------------------
    this.position = new THREE.Vector3();
    this.heading = isPlayer ? 0 : Math.PI; // ラジアン。0=+Z方向を向く
    this.speed = 0;
    this.bobPhase = Math.random() * Math.PI * 2;
    this.slotTarget = new THREE.Vector3();
    this.desiredHeading = this.heading;

    // --- 耐久 -------------------------------------------------
    this.armorMax = this.type.armorHP;
    this.armor = this.armorMax;
    this.shieldMax = this.type.shieldHP;
    this.shield = this.shieldMax;
    this.timeSinceHit = 999;
    this._loggedHeavyDamage = false;

    // --- 状態フラグ ---------------------------------------------
    this.alive = true;
    this.dying = false;
    this.deathTimer = 0;
    this.selected = false;
    this.detached = false; // 単艦分派中か
    this.individualTarget = null; // 分派中に右クリックで個別指定された移動先

    // --- 命令 -----------------------------------------------
    this.currentOrder = 'free_fire';
    this.orderTarget = null; // Shipまたは座標
    this.orderExpireAt = null; // 一時効果(回避機動など)の終了時刻
    this.receivingOrderUntil = 0; // 命令受信中インジケータ表示用(simTime基準)

    // --- 士気(艦隊側で集計するが個艦側にも影響値を反映) ---------
    this.moraleAccuracyMult = 1;
    this.moraleDelayMult = 1;

    // --- 武装クールダウン(Weapons.jsが使用) ---------------------
    this.weaponCooldowns = this.type.weapons.map(() => 0);

    // --- 艦載機(空母のみ。Fleet/EnemyAIから参照) ------------------
    this.squadrons = this.isCarrier
      ? Array.from({ length: BALANCE.CARRIER_MAX_SQUADRONS }, () => ({ state: 'docked', cooldown: 0, aircraft: BALANCE.SQUADRON_SIZE }))
      : [];
  }

  setPosition(x, y, z) {
    this.position.set(x, y, z);
    this.mesh.position.set(x, y, z);
  }

  get shieldRegenReady() {
    return this.timeSinceHit >= BALANCE.SHIELD_REGEN_DELAY;
  }

  /** 側面/後方判定用の前方ベクトル(ワールド空間) */
  getForwardVector(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  /**
   * 武装の生ダメージ値を、シールド→装甲の順に属性補正(shieldMult/armorMult)をかけて適用する。
   * Damage.js から呼ばれる。
   */
  receiveDamage(rawAmount, weaponMods) {
    const mods = weaponMods || { shieldMult: 1, armorMult: 1 };
    if (this.shield > 0) {
      const shieldDamage = rawAmount * mods.shieldMult;
      const absorbed = Math.min(this.shield, shieldDamage);
      this.shield -= absorbed;
      const remainingRaw = (shieldDamage - absorbed) / mods.shieldMult;
      if (remainingRaw > 0) {
        this.armor -= remainingRaw * mods.armorMult;
      }
    } else {
      this.armor -= rawAmount * mods.armorMult;
    }
    this.timeSinceHit = 0;
    if (this.armor <= 0 && this.alive && !this.dying) {
      this.armor = 0;
      this.startDeath();
    }
  }

  startDeath() {
    this.dying = true;
    this.deathTimer = BALANCE.DEATH_EXPLOSION_DURATION;
  }

  /**
   * 毎フレーム呼ばれる本体更新。
   * @param {number} dt シミュレーションdt
   * @param {number} simTime 現在シミュレーション時刻
   * @param {number} regenMult シールド回復倍率(防御姿勢×3、補給艦の範囲補正×2などをFleet側で合成した値)
   */
  update(dt, simTime, regenMult = 1) {
    if (this.dying) {
      this.deathTimer -= dt;
      // 爆散中はゆっくり回転しながら失速する
      this.mesh.rotation.z += dt * 1.2;
      this.mesh.rotation.x += dt * 0.6;
      const s = Math.max(0, this.deathTimer / BALANCE.DEATH_EXPLOSION_DURATION);
      this.mesh.scale.setScalar(0.4 + s * 0.6);
      if (this.deathTimer <= 0) {
        this.alive = false;
      }
      return;
    }

    this.timeSinceHit += dt;
    if (this.timeSinceHit >= 0 && this.shield < this.shieldMax) {
      // シールド回復は Fleet 側で補給艦補正などをかけた後に呼ばれることもあるが、
      // 基本回復はここで処理する。
      if (this.shieldRegenReady) {
        this.shield = Math.min(this.shieldMax, this.shield + this.type.shieldRegenPerSec * regenMult * dt);
      }
    }

    // --- 移動: スロット目標へ向けて滑らかに追従 -------------------
    const toSlot = new THREE.Vector3().subVectors(this.slotTarget, this.position);
    toSlot.y = 0;
    const dist = toSlot.length();

    if (dist > 1) {
      this.desiredHeading = Math.atan2(toSlot.x, toSlot.z);
    }

    // 旋回: turnRate(rad/s)を上限に現在の向きを目標へ近づける
    let diff = this.desiredHeading - this.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const maxTurn = this.type.turnRate * dt;
    this.heading += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);
    // -PI〜PIに正規化(値の発散を防ぐ)
    this.heading = Math.atan2(Math.sin(this.heading), Math.cos(this.heading));

    // 速度: 遠いほど加速、近いほど減速して行き過ぎない。
    // さらに、目標方位とのズレが大きいほど減速して旋回半径を絞る
    // (そうしないと maxSpeed/turnRate で決まる旋回半径がスロット間隔より大きくなり、
    //  艦がスロット周辺を永遠に周回してしまう)。
    const turnPenalty = THREE.MathUtils.clamp(Math.cos(diff), 0.08, 1);
    let targetSpeed;
    if (this.currentOrder === 'defensive') {
      // 防御姿勢: 移動を止めてシールドへエネルギーを回す
      targetSpeed = 0;
    } else if (this.currentOrder === 'charge' || this.currentOrder === 'withdraw') {
      // 突撃/後退: 距離に関係なく最高速で向かう
      targetSpeed = this.type.maxSpeed * turnPenalty;
    } else {
      const distanceBasedSpeed = Math.min(this.type.maxSpeed, dist * 1.5);
      targetSpeed = distanceBasedSpeed * turnPenalty;
    }
    this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed, Math.min(1, dt * 4));

    const forward = this.getForwardVector();
    this.position.addScaledVector(forward, this.speed * dt);

    // 高度: ゆるやかな上下運動(-200〜200の範囲)
    this.bobPhase += dt * 0.25;
    const targetY = Math.sin(this.bobPhase) * 60;
    this.position.y = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(this.position.y, targetY, dt * 0.5),
      BALANCE.ALTITUDE_MIN,
      BALANCE.ALTITUDE_MAX
    );

    // マップ外へ出そうな艦は自動反転
    if (Math.abs(this.position.x) > BALANCE.MAP_HALF_X) {
      this.position.x = THREE.MathUtils.clamp(this.position.x, -BALANCE.MAP_HALF_X, BALANCE.MAP_HALF_X);
      this.heading = Math.PI - this.heading;
    }
    if (Math.abs(this.position.z) > BALANCE.MAP_HALF_Z) {
      this.position.z = THREE.MathUtils.clamp(this.position.z, -BALANCE.MAP_HALF_Z, BALANCE.MAP_HALF_Z);
      this.heading = -this.heading;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.heading;

    // エンジングロー: 速度比に応じて伸縮
    const throttle = THREE.MathUtils.clamp(this.speed / Math.max(1, this.type.maxSpeed), 0.15, 1.4);
    for (const e of this.mesh.userData.engines) {
      e.scale.set(1, 1, 0.5 + throttle * 1.3);
    }

    // 選択リング
    const ring = this.mesh.userData.selectionRing;
    if (ring) {
      ring.visible = this.selected;
      if (this.selected) ring.rotation.z += dt * 1.5;
    }

    // 一時効果(回避機動など)の期限切れ処理
    if (this.orderExpireAt !== null && simTime >= this.orderExpireAt) {
      this.currentOrder = 'free_fire';
      this.orderExpireAt = null;
    }
  }

  get shieldRatio() { return this.shieldMax > 0 ? this.shield / this.shieldMax : 0; }
  get armorRatio() { return this.armorMax > 0 ? this.armor / this.armorMax : 0; }
  get totalRatio() {
    const max = this.shieldMax + this.armorMax;
    return max > 0 ? (this.shield + this.armor) / max : 0;
  }
}
