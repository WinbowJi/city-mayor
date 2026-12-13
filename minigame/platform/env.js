/**
 * 小游戏平台适配层。
 * 与小程序版的关键区别：
 *  - 第一个 wx.createCanvas() 是上屏主画布，之后创建的都是离屏画布
 *  - 没有 WXML，触摸通过 wx.onTouchStart/Move/End 全局事件
 *  - 没有 DOM，UI 由引擎在 Canvas 上绘制或用 wx 系统弹窗
 */
const info = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()) || {};

/* 首个 canvas 即上屏主画布，必须在模块加载时立即创建 */
const mainCanvas = wx.createCanvas();

const env = {
  dpr: Math.min(info.pixelRatio || 1, 2),
  width: info.windowWidth || 375,
  height: info.windowHeight || 667,
  safeTop: info.safeArea && typeof info.safeArea.top === 'number' ? info.safeArea.top : 0,
  safeBottom: info.safeArea && typeof info.safeArea.bottom === 'number'
    ? Math.max(0, (info.windowHeight || 667) - info.safeArea.bottom) : 0,
  hidden: false,
  destroyed: false,
  resizeCbs: [],
  _timers: [],
  mainCanvas,
  touchCbs: { start: [], move: [], end: [] },

  storage: {
    readError: false,
    get(k) {
      try {
        const v = wx.getStorageSync(k);
        return v === '' || v === undefined || v === null ? null : String(v);
      } catch (e) { env.storage.readError = true; return null; }
    },
    set(k, v) {
      /* 让配额/权限异常向上抛，由引擎 store 统一降级并在 UI 层报失败 */
      wx.setStorageSync(k, String(v));
      return true;
    },
    remove(k) {
      try { wx.removeStorageSync(k); } catch (e) {}
    }
  },

  /* 离屏 canvas：主画布已在上面创建，这里之后的都是离屏 */
  createCanvas(w, h) {
    const c = wx.createCanvas();
    if (w) c.width = w;
    if (h) c.height = h;
    return c;
  },

  onResize(cb) { this.resizeCbs.push(cb); wx.onWindowResize && wx.onWindowResize(cb); },

  raf(cb) {
    if (this.destroyed) return 0;
    return setTimeout(function () { if (!env.destroyed) cb(Date.now()); }, 1000 / 30);
  },
  cancelRaf(id) { clearTimeout(id); },

  setInterval(fn, ms) {
    const id = setInterval(function () { if (!env.destroyed) fn(); }, ms);
    this._timers.push(id);
    return id;
  },

  destroy() {
    this.destroyed = true;
    this._timers.forEach(clearInterval);
    this._timers = [];
  },

  /* 全局触摸事件分发，供页面/输入层订阅 */
  onTouch(kind, cb) {
    this.touchCbs[kind] && this.touchCbs[kind].push(cb);
  },
  _emit(kind, e) {
    (this.touchCbs[kind] || []).forEach(cb => { try { cb(e); } catch (err) { console.error(err); } });
  },

  now() { return Date.now(); }
};

/* 注册全局触摸事件，统一转发 */
wx.onTouchStart && wx.onTouchStart(e => env._emit('start', e));
wx.onTouchMove && wx.onTouchMove(e => env._emit('move', e));
wx.onTouchEnd && wx.onTouchEnd(e => env._emit('end', e));
wx.onTouchCancel && wx.onTouchCancel(e => env._emit('end', e));

wx.onWindowResize && wx.onWindowResize(function (r) {
  env.width = r.windowWidth;
  env.height = r.windowHeight;
});
wx.onShow && wx.onShow(() => { env.hidden = false; });
wx.onHide && wx.onHide(() => { env.hidden = true; });

module.exports = env;
