/**
 * 小程序平台适配层：把 wx 能力封装成引擎需要的环境接口。
 * 引擎通过 CM.env 访问，不直接碰 wx/document/window。
 */
const info = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()) || {};

const env = {
  dpr: Math.min(info.pixelRatio || 1, 2),
  width: info.windowWidth || 375,
  height: info.windowHeight || 667,
  hidden: false,
  destroyed: false,
  resizeCbs: [],
  _timers: [],

  /* 持久化存储：与浏览器 localStorage 语义对齐（同步、字符串） */
  storage: {
    get(k) {
      try {
        const v = wx.getStorageSync(k);
        return v === '' || v === undefined || v === null ? null : String(v);
      } catch (e) { return null; }
    },
    set(k, v) {
      try { wx.setStorageSync(k, String(v)); return true; }
      catch (e) { return false; }
    },
    remove(k) {
      try { wx.removeStorageSync(k); } catch (e) {}
    }
  },

  /* 离屏 canvas：引擎的地形/昼夜缓存都走这里 */
  createCanvas(w, h) {
    return wx.createOffscreenCanvas({ type: '2d', width: w || 300, height: h || 150 });
  },

  onResize(cb) { this.resizeCbs.push(cb); wx.onWindowResize && wx.onWindowResize(cb); },

  /* 帧循环：30fps 定时器模拟 rAF，回调传入时间戳（与浏览器 rAF 语义对齐）。
     destroyed 后停止调度，避免页面卸载后帧链空转 */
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

  now() { return Date.now(); }
};

wx.onWindowResize && wx.onWindowResize(function (r) {
  env.width = r.windowWidth;
  env.height = r.windowHeight;
});

module.exports = env;
