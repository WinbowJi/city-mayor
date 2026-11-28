/**
 * 引擎共享全局：浏览器里是 window.CM，小程序里用模块单例。
 * 所有 engine/*.js 经 build.py 转换后 require 本文件。
 */
const env = require('../platform/env.js');

const noop = function () {};
const CM = {
  env,
  PLATFORM: 'miniprogram',
  /* UI 垫片：页面加载后用真实实现覆盖（HUD/弹窗/Toast）。
     引擎在页面尚未绑定时也不会因 undefined 崩溃。 */
  ui: {
    modalOpen: false,
    lastChips: '', lastSide: '', lastInfo: '', lastDate: '',
    resetHud: noop, refresh: noop, setTool: noop, setLayer: noop,
    setSpeed: noop, syncBg: noop, hideStart: noop, showStart: noop,
    closeModal: noop, toast: noop, cloudBadge: noop
  }
};

module.exports = { CM };
