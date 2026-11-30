/**
 * 引擎共享全局：浏览器里是 window.CM，小程序/小游戏里用模块单例。
 * 由 build.py 生成，勿手改。
 */
const env = require('../platform/env.js');

const noop = function () {};
const CM = {
  env,
  PLATFORM: 'wx',
  /* UI 垫片：小游戏由 Canvas UI/系统弹窗覆盖，小程序由页面覆盖 */
  ui: {
    modalOpen: false,
    lastChips: '', lastSide: '', lastInfo: '', lastDate: '',
    resetHud: noop, refresh: noop, setTool: noop, setLayer: noop,
    setSpeed: noop, syncBg: noop, hideStart: noop, showStart: noop,
    closeModal: noop, toast: noop, cloudBadge: noop, askText: noop
  }
};

module.exports = { CM };
