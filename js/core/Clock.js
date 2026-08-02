// ============================================================
// Clock.js — 時間管理・ポーズ・速度倍率
// シミュレーション時間(simTime)は命令の遅延計算などに使うため、
// 実時間(realDt)とは別に管理する。
// ============================================================

import { BALANCE } from '../data/balance.js';

export class GameClock {
  constructor() {
    this.paused = false;
    this.timeScaleIndex = 1; // BALANCE.TIME_SCALES の添字。既定は1x
    this.simTime = 0;        // ポーズ中は進まないシミュレーション内時刻(秒)
    this.realTime = 0;       // ポーズ中も進む実時間(演出・カメラ用)
  }

  get timeScale() {
    return BALANCE.TIME_SCALES[this.timeScaleIndex];
  }

  togglePause() {
    this.paused = !this.paused;
    return this.paused;
  }

  setTimeScaleIndex(index) {
    if (index < 0 || index >= BALANCE.TIME_SCALES.length) return;
    this.timeScaleIndex = index;
  }

  /**
   * 毎フレーム呼ぶ。シミュレーション用dtを返す(ポーズ中は0)。
   * @param {number} realDtSec 実時間の経過秒(clampされていること推奨)
   */
  tick(realDtSec) {
    this.realTime += realDtSec;
    if (this.paused) return 0;
    const simDt = realDtSec * this.timeScale;
    this.simTime += simDt;
    return simDt;
  }
}
