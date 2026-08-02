// ============================================================
// EnemyAI.js — 敵艦隊の意思決定(有限状態機械)
// 状態: APPROACH / ENGAGE / FLANK / TURTLE / RETREAT
// 2〜4秒ごとに再評価し、プレイヤーと同じ Orders.issue パイプラインで命令を発行する
// (CP消費・命令遅延も自軍と同様に適用される)。
// ============================================================

import { BALANCE } from '../data/balance.js';
import { issueOrder } from '../fleet/Orders.js';

const STATES = ['APPROACH', 'ENGAGE', 'FLANK', 'TURTLE', 'RETREAT'];

export class EnemyAI {
  constructor(fleet, opponentFleet, difficulty = 'normal') {
    this.fleet = fleet;
    this.opponent = opponentFleet;
    this.difficulty = difficulty;
    this.state = 'APPROACH';
    this.timer = 0.5;
    this.flankSide = Math.random() < 0.5 ? 1 : -1;
    // 難易度による命中率補正はDamage.jsが attackerFleet.aiAccuracyMult を見て適用する
    fleet.aiAccuracyMult = this._cfg.accuracyMult;
  }

  get _cfg() {
    return BALANCE.AI_DIFFICULTY[this.difficulty] || BALANCE.AI_DIFFICULTY.normal;
  }

  update(dt, simTime) {
    this.timer -= dt;
    if (this.timer > 0) return;
    const cfg = this._cfg;
    this.timer = cfg.evalInterval + Math.random() * 1.0;
    this._evaluate(simTime);
  }

  /** 護衛の薄い空母・補給艦を優先目標として選ぶ。いなければ最も近い敵。 */
  _pickPriorityTarget() {
    const ships = this.opponent.combatCapableShips;
    if (ships.length === 0) return null;
    const softTargets = ships.filter((s) => s.isCarrier || s.isSupport);
    if (softTargets.length > 0) {
      let best = null;
      let bestEscortCount = Infinity;
      for (const target of softTargets) {
        const escorts = ships.filter((s) => s !== target && s.position.distanceTo(target.position) < 300).length;
        if (escorts < bestEscortCount) {
          bestEscortCount = escorts;
          best = target;
        }
      }
      return best;
    }
    // 護衛対象がいなければ旗艦か最近接艦
    if (this.opponent.flagship && this.opponent.flagship.alive) return this.opponent.flagship;
    return ships[0];
  }

  _distanceToOpponent() {
    if (!this.fleet.flagship || !this.opponent.flagship) return Infinity;
    return this.fleet.flagship.position.distanceTo(this.opponent.flagship.position);
  }

  _evaluate(simTime) {
    if (!this.fleet.flagship && this.fleet.combatCapableShips.length === 0) return;

    const myPower = this.fleet.powerRatio;
    const enemyPower = this.opponent.powerRatio;
    const dist = this._distanceToOpponent();
    const oppFormation = this.opponent.formationId;

    // --- 状態遷移判断 -------------------------------------------
    if (myPower < 0.3) {
      this.state = 'RETREAT';
    } else if (myPower < 0.55 && myPower < enemyPower * 0.8) {
      this.state = 'TURTLE';
    } else if (oppFormation === 'circle') {
      // 輪形陣: 散開して包囲しつつミサイルを撃つ
      this.state = 'ENGAGE';
      this.fleet.setFormation('scatter');
    } else if (oppFormation === 'line_abreast' && dist < this.fleet.flagship.type.weaponRange * 2.2) {
      // 横陣: 楔形で片翼へ突撃し側面を取る
      this.state = 'FLANK';
      this.fleet.setFormation('wedge');
    } else if (dist > (this.fleet.flagship ? this.fleet.flagship.type.weaponRange * 0.85 : 600)) {
      this.state = 'APPROACH';
    } else {
      this.state = 'ENGAGE';
    }

    this._act(simTime);
  }

  _act(simTime) {
    const alive = this.fleet.combatCapableShips;
    if (alive.length === 0) return;
    const priorityTarget = this._pickPriorityTarget();
    const cfg = this._cfg;
    let ordersIssued = 0;
    const canIssue = () => ordersIssued < cfg.maxConcurrentOrders;

    switch (this.state) {
      case 'APPROACH': {
        if (this.opponent.flagship && canIssue()) {
          issueOrder(this.fleet, 'advance', alive, simTime, { point: this.opponent.flagship.position.clone() });
          ordersIssued++;
        }
        break;
      }

      case 'ENGAGE': {
        if (priorityTarget && this.fleet.cp >= BALANCE.ORDER_CP_COST.focus_fire && canIssue() && !this.fleet.getFormationBonus().noFocusFire) {
          issueOrder(this.fleet, 'focus_fire', alive, simTime, { target: priorityTarget });
          ordersIssued++;
        } else if (canIssue()) {
          issueOrder(this.fleet, 'free_fire', alive, simTime, {});
          ordersIssued++;
        }
        break;
      }

      case 'FLANK': {
        // 快速艦を片翼へ突撃させ、残りは自由射撃で援護する
        const fast = alive.filter((s) => s.type.maxSpeed >= 70);
        const rest = alive.filter((s) => s.type.maxSpeed < 70);
        if (fast.length > 0 && canIssue()) {
          issueOrder(this.fleet, 'charge', fast, simTime, { target: priorityTarget });
          ordersIssued++;
        }
        if (rest.length > 0 && canIssue()) {
          issueOrder(this.fleet, 'free_fire', rest, simTime, {});
          ordersIssued++;
        }
        break;
      }

      case 'TURTLE': {
        this.fleet.setFormation('circle');
        if (canIssue()) {
          issueOrder(this.fleet, 'defensive', alive, simTime, {});
          ordersIssued++;
        }
        break;
      }

      case 'RETREAT': {
        // 駆逐艦は足止めのため交戦を続け、それ以外は後退する
        const screen = alive.filter((s) => s.typeId === 'destroyer');
        const others = alive.filter((s) => s.typeId !== 'destroyer');
        if (others.length > 0 && canIssue()) {
          issueOrder(this.fleet, 'withdraw', others, simTime, {});
          ordersIssued++;
        }
        if (screen.length > 0 && canIssue()) {
          issueOrder(this.fleet, 'free_fire', screen, simTime, {});
          ordersIssued++;
        }
        break;
      }
    }
  }
}
