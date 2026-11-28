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
  resizeCbs: [],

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

  /* 帧循环：优先用 canvas requestAnimationFrame，没有则 setTimeout 兜底 */
  raf(cb) {
    if (typeof setTimeout === 'function') return setTimeout(function () { cb(); }, 1000 / 30);
    return 0;
  },
  cancelRaf(id) { clearTimeout(id); },

  now() { return Date.now(); }
};

wx.onWindowResize && wx.onWindowResize(function (r) {
  env.width = r.windowWidth;
  env.height = r.windowHeight;
});

module.exports = env;
