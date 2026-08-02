// ============================================================
// HUD.js — HTML/CSS による UI
// ゲーム状態を毎フレーム読み取ってDOMへ反映するだけで、状態は持たない
// (陣形セレクタのクリックなど、ユーザー操作はコールバックで main.js に委譲する)。
// ============================================================

import { FORMATION_LIST } from '../fleet/Formations.js';
import { BALANCE } from '../data/balance.js';
import { ORDER_LIST } from '../fleet/Orders.js';

// --- 陣形アイコン(SVGを手続き的に生成) ---------------------------
function formationIconSVG(id) {
  const dot = (x, y, big = false) => `<circle cx="${x}" cy="${y}" r="${big ? 2.6 : 1.8}" fill="currentColor"/>`;
  switch (id) {
    case 'line_ahead':
      return `<svg viewBox="0 0 24 24">${dot(12, 4, true)}${dot(12, 11)}${dot(12, 18)}</svg>`;
    case 'line_abreast':
      return `<svg viewBox="0 0 24 24">${dot(12, 12, true)}${dot(4, 12)}${dot(20, 12)}${dot(8, 12)}${dot(16, 12)}</svg>`;
    case 'wedge':
      return `<svg viewBox="0 0 24 24">${dot(12, 4, true)}${dot(7, 11)}${dot(17, 11)}${dot(2, 19)}${dot(22, 19)}</svg>`;
    case 'circle':
      return `<svg viewBox="0 0 24 24">${dot(12, 12, true)}${dot(12, 3)}${dot(20, 8)}${dot(20, 16)}${dot(12, 21)}${dot(4, 16)}${dot(4, 8)}</svg>`;
    case 'scatter':
      return `<svg viewBox="0 0 24 24">${dot(12, 12, true)}${dot(3, 5)}${dot(21, 6)}${dot(4, 20)}${dot(19, 19)}${dot(20, 3)}</svg>`;
    case 'echelon':
      return `<svg viewBox="0 0 24 24">${dot(4, 4, true)}${dot(9, 8)}${dot(14, 12)}${dot(19, 16)}${dot(22, 20)}</svg>`;
    default:
      return '<svg viewBox="0 0 24 24"></svg>';
  }
}

export class HUD {
  constructor({ onFormationSelect, onSpacingSelect, onOrder } = {}) {
    this.onFormationSelect = onFormationSelect || (() => {});
    this.onSpacingSelect = onSpacingSelect || (() => {});
    this.onOrder = onOrder || (() => {});

    this.el = {
      friendlyFill: document.getElementById('friendly-power-fill'),
      enemyFill: document.getElementById('enemy-power-fill'),
      timer: document.getElementById('mission-timer'),
      timeScale: document.getElementById('time-scale-label'),
      difficulty: document.getElementById('difficulty-label'),
      cpSegments: document.getElementById('cp-segments'),
      selectionScope: document.getElementById('selection-scope'),
      formationGrid: document.getElementById('formation-grid'),
      formationStatus: document.getElementById('formation-status'),
      spacingToggle: document.getElementById('spacing-toggle'),
      orderPanel: document.getElementById('order-panel'),
      selectedInfo: document.getElementById('selected-info'),
      combatLog: document.getElementById('combat-log'),
    };

    this._buildFormationGrid();
    this._buildSpacingToggle();
    this._buildOrderPanel();
    this._logBuffer = [];
  }

  _buildFormationGrid() {
    this.el.formationGrid.innerHTML = '';
    this._formationButtons = {};
    for (const f of FORMATION_LIST) {
      const btn = document.createElement('button');
      btn.className = 'formation-btn';
      btn.dataset.formation = f.id;
      btn.innerHTML = `${formationIconSVG(f.id)}<span>${f.name}</span>`;
      btn.addEventListener('click', () => this.onFormationSelect(f.id));
      this.el.formationGrid.appendChild(btn);
      this._formationButtons[f.id] = btn;
    }
  }

  _buildSpacingToggle() {
    this.el.spacingToggle.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => this.onSpacingSelect(btn.dataset.spacing));
    });
  }

  _buildOrderPanel() {
    this.el.orderPanel.innerHTML = '';
    this._orderButtons = {};
    for (const order of ORDER_LIST) {
      const btn = document.createElement('button');
      btn.className = 'order-btn';
      btn.dataset.order = order.id;
      btn.innerHTML = `<span><span class="key">${order.keyLabel}</span>${order.name}</span><span class="cp">CP${order.cp}</span>`;
      btn.addEventListener('click', () => this.onOrder(order.id));
      this.el.orderPanel.appendChild(btn);
      this._orderButtons[order.id] = btn;
    }
  }

  /** 陣形セレクタのハイライトと移行状況表示を更新 */
  updateFormationPanel(fleet) {
    for (const [id, btn] of Object.entries(this._formationButtons)) {
      btn.classList.toggle('selected', id === fleet.formationId);
    }
    this.el.spacingToggle.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.spacing === fleet.spacingLevel);
    });
    if (fleet.formationTransition.active) {
      const pct = Math.round(fleet.formationTransition.progress * 100);
      this.el.formationStatus.innerHTML =
        `FORMATION SHIFTING...<div class="formation-progress"><div class="formation-progress-fill" style="width:${pct}%"></div></div>`;
    } else {
      this.el.formationStatus.innerHTML = '';
    }
  }

  updateOrderPanel(fleet) {
    for (const order of ORDER_LIST) {
      const btn = this._orderButtons[order.id];
      const affordable = fleet.cp >= order.cp;
      btn.classList.toggle('disabled', !affordable);
      const isActive = fleet.selectedShips.some((s) => s.currentOrder === order.id) ||
        (fleet.selectedShips.length === 0 && fleet.ships.some((s) => s.currentOrder === order.id && s.isFlagship));
      btn.classList.toggle('active', isActive);
    }
  }

  updateCP(fleet) {
    const segs = this.el.cpSegments;
    const needed = fleet.cpMax;
    if (segs.childElementCount !== needed) {
      segs.innerHTML = '';
      for (let i = 0; i < needed; i++) {
        const d = document.createElement('div');
        d.className = 'cp-seg';
        segs.appendChild(d);
      }
    }
    const children = segs.children;
    for (let i = 0; i < children.length; i++) {
      const filled = fleet.cp >= i + 1;
      const half = !filled && fleet.cp > i;
      children[i].classList.toggle('filled', filled);
      children[i].classList.toggle('half', half);
    }
  }

  updateTopBar(playerFleet, enemyFleet, clock, difficulty) {
    this.el.friendlyFill.style.width = `${Math.round(playerFleet.powerRatio * 100)}%`;
    this.el.enemyFill.style.width = `${Math.round(enemyFleet.powerRatio * 100)}%`;
    const t = Math.floor(clock.simTime);
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    this.el.timer.textContent = `${mm}:${ss}`;
    this.el.timeScale.textContent = `${clock.timeScale}x`;
    this.el.difficulty.textContent = difficulty.toUpperCase();
  }

  updateSelectionScope(scopeLabel) {
    this.el.selectionScope.textContent = `対象: ${scopeLabel}`;
  }

  updateSelectedInfo(ship) {
    if (!ship) {
      this.el.selectedInfo.classList.add('hidden');
      return;
    }
    this.el.selectedInfo.classList.remove('hidden');
    const weapons = ship.type.weapons.map((w) => `${w.type}×${w.count}`).join(' / ');
    const orderName = (ORDER_LIST.find((o) => o.id === ship.currentOrder) || {}).name || ship.currentOrder;
    this.el.selectedInfo.innerHTML = `
      <span class="si-name">${ship.name}</span><span class="si-type">${ship.type.name}${ship.isFlagship ? ' (旗艦)' : ''}</span>
      <div class="si-bar-row"><span class="si-bar-label">SHIELD</span><div class="si-bar"><div class="si-bar-fill shield" style="width:${Math.round(ship.shieldRatio * 100)}%"></div></div></div>
      <div class="si-bar-row"><span class="si-bar-label">ARMOR</span><div class="si-bar"><div class="si-bar-fill armor" style="width:${Math.round(ship.armorRatio * 100)}%"></div></div></div>
      <div class="si-meta">命令: ${orderName} ／ 武装: ${weapons}</div>
    `;
  }

  addLog(text, level = 'info') {
    const div = document.createElement('div');
    div.className = `log-entry ${level}`;
    div.textContent = text;
    this.el.combatLog.prepend(div);
    this._logBuffer.push(div);
    while (this._logBuffer.length > 40) {
      const old = this._logBuffer.shift();
      old.remove();
    }
  }
}
