// ============================================================
// Input.js — キーボード / マウス入力の集約
// DOMイベントを購読し、ゲームが扱いやすい形の「イベント」に変換して通知する。
// 実際の意味付け(選択・移動命令・カメラ操作)は main.js 側で行う。
// ============================================================

export class InputManager {
  constructor(domElement) {
    this.dom = domElement;
    this.listeners = {}; // eventName -> [cb, ...]

    // ドラッグ状態
    this.leftDragging = false;
    this.rightDragging = false;
    this.dragStart = { x: 0, y: 0 };
    this.lastPointer = { x: 0, y: 0 };
    this.dragMoved = false;

    this.keysDown = new Set();

    this._bind();
  }

  on(event, cb) {
    (this.listeners[event] ??= []).push(cb);
  }

  _emit(event, payload) {
    (this.listeners[event] || []).forEach((cb) => cb(payload));
  }

  _bind() {
    const dom = this.dom;

    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('mousedown', (e) => {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.dragMoved = false;
      if (e.button === 0) this.leftDragging = true;
      if (e.button === 2) this.rightDragging = true;
    });

    window.addEventListener('mousemove', (e) => {
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.abs(e.clientX - this.dragStart.x) > 4 || Math.abs(e.clientY - this.dragStart.y) > 4) {
        this.dragMoved = true;
      }
      if (this.leftDragging) {
        this._emit('orbit', { dx, dy });
      } else if (this.rightDragging) {
        this._emit('headingDrag', { dx, dy, clientX: e.clientX, clientY: e.clientY });
      }
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('mouseup', (e) => {
      const wasDrag = this.dragMoved;
      if (e.button === 0) {
        this.leftDragging = false;
        if (!wasDrag) this._emit('leftClick', { clientX: e.clientX, clientY: e.clientY });
      }
      if (e.button === 2) {
        this.rightDragging = false;
        if (!wasDrag) this._emit('rightClick', { clientX: e.clientX, clientY: e.clientY });
        else this._emit('headingDragEnd', {});
      }
    });

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._emit('zoom', { delta: e.deltaY });
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (this.keysDown.has(e.code)) return; // リピート抑制
      this.keysDown.add(e.code);
      this._emit('keydown', { code: e.code, key: e.key });
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
      this._emit('keyup', { code: e.code, key: e.key });
    });
  }

  isDown(code) {
    return this.keysDown.has(code);
  }
}
