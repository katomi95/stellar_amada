// ============================================================
// Radar.js — レーダー描画(Canvas2D)
// 自軍艦の索敵範囲(sensorRange)内に入っている敵のみを表示する。
// ============================================================

import { BALANCE } from '../data/balance.js';

export class RadarSystem {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.range = BALANCE.RADAR_RANGE_DISPLAY;
  }

  /** 敵艦が自軍のいずれかの索敵範囲内にいるか */
  _isDetected(enemy, playerFleet) {
    for (const s of playerFleet.combatCapableShips) {
      if (s.position.distanceTo(enemy.position) <= s.type.sensorRange) return true;
    }
    return false;
  }

  render(playerFleet, enemyFleet) {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.min(w, h) / 2 - 4;

    ctx.clearRect(0, 0, w, h);

    // 背景
    ctx.fillStyle = 'rgba(4, 14, 20, 0.65)';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    // 同心円グリッド
    ctx.strokeStyle = 'rgba(79, 209, 255, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (R * i) / 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy);
    ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.stroke();

    const origin = playerFleet.flagship ? playerFleet.flagship.position : playerFleet.anchor;
    const scale = R / this.range;

    const plot = (ship, color) => {
      const dx = (ship.position.x - origin.x) * scale;
      const dz = (ship.position.z - origin.z) * scale;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > R) return;
      const px = cx + dx;
      const py = cy + dz;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, ship.isFlagship ? 4 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (ship.isFlagship) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    for (const s of playerFleet.combatCapableShips) plot(s, '#4fd1ff');
    for (const s of enemyFleet.combatCapableShips) {
      if (this._isDetected(s, playerFleet)) plot(s, '#ff4d4d');
    }

    // 中心マーカー(自艦隊基準点)
    ctx.strokeStyle = 'rgba(255, 179, 71, 0.6)';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
  }
}
