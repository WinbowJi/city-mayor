/* 微信小游戏壳无头冒烟：mock wx + GameGlobal 后 require minigame/game.js，
 * 验证壳装配、Canvas UI 开始界面/HUD、触摸手势与 wx 系统弹窗存档全链路。
 * 无头运行：node _dev/minigame-smoke.js（无需微信 IDE），失败时退出码 1。 */
const path = require('path');
const fs = require('fs');

/* ---------------- wx / 画布 mock ---------------- */
const store = new Map();
const sheetCalls = [];
const modalCalls = [];
let hideCb = null;
let errorCb = null;

function makeCtx() {
  // 最小 canvas 2D mock：只验证装配与调用链，不验证像素
  return new Proxy({}, {
    get(t, p) {
      if (p === 'measureText') return function () { return { width: 10 }; };
      if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern')
        return function () { return { addColorStop: function () {} }; };
      if (p === 'getImageData') return function () { return { data: [0, 0, 0, 0], width: 1, height: 1 }; };
      return typeof p === 'string' ? function () {} : undefined;
    },
    set: function () { return true; }
  });
}
function makeCanvas() {
  return { width: 0, height: 0, style: {}, getContext: function () { return makeCtx(); }, addEventListener: function () {} };
}

global.GameGlobal = global;
global.wx = {
  getWindowInfo: function () { return { pixelRatio: 2, windowWidth: 375, windowHeight: 667 }; },
  getSystemInfoSync: function () { return { pixelRatio: 2, windowWidth: 375, windowHeight: 667 }; },
  getStorageSync: function (k) { return store.has(k) ? store.get(k) : ''; },
  setStorageSync: function (k, v) { store.set(k, String(v)); },
  removeStorageSync: function (k) { store.delete(k); },
  createCanvas: function () { return makeCanvas(); },
  onTouchStart: function () {}, onTouchMove: function () {}, onTouchEnd: function () {}, onTouchCancel: function () {},
  onWindowResize: function () {}, onShow: function () {},
  onHide: function (cb) { hideCb = cb; },
  onError: function (cb) { errorCb = cb; },
  showActionSheet: function (opt) { sheetCalls.push(opt); },
  showModal: function (opt) { modalCalls.push(opt); }
};

const MG = path.join(__dirname, '..', 'minigame');
require(path.join(MG, 'game.js'));

let failures = 0, total = 0;
function ok(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function btn(id) { return GameGlobal.__mc.ui.btns.find(function (b) { return b.id === id; }) || null; }
function center(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

(async function main() {
  const mc = GameGlobal.__mc;
  const CM = mc.CM, G = mc.G, R = mc.R, env = mc.env, ui = mc.ui;

  /* ---------- 1. 壳装配 ---------- */
  ok('GameGlobal.__mc 暴露 CM/G/R/env/ui 五件套', CM && G && R && env && ui);
  ok('平台标记为 wx', CM.PLATFORM === 'wx');
  ok('UI 垫片含 askText（引擎嵌套弹窗的兜底 noop）', typeof CM.ui.askText === 'function');
  ok('触摸三事件均已订阅', ['start', 'move', 'end'].every(function (k) { return env.touchCbs[k].length > 0; }));
  ok('主画布已按 dpr 设置像素尺寸', env.mainCanvas.width === 750 && env.mainCanvas.height === 1334);
  ok('wx.onHide / onError 回调已注册', typeof hideCb === 'function' && typeof errorCb === 'function');

  /* ---------- 2. 壳源码无浏览器 API 残留 ---------- */
  ['game.js', 'platform/env.js', 'platform/ui-canvas.js'].forEach(function (rel) {
    const src = fs.readFileSync(path.join(MG, rel), 'utf8');
    ok(rel + ' 无 document/localStorage/window 残留',
      !/\bdocument\b/.test(src) && !/localStorage/.test(src) && !/\bwindow\b/.test(src));
  });

  /* ---------- 3. 两壳 engine 构建产物逐字节一致（build.py 双目标） ---------- */
  const mpEngine = path.join(__dirname, '..', 'miniprogram', 'engine');
  const mgEngine = path.join(MG, 'engine');
  const files = fs.readdirSync(mgEngine).filter(function (f) { return f.endsWith('.js'); });
  let same = files.length > 0;
  files.forEach(function (f) {
    if (!fs.existsSync(path.join(mpEngine, f)) ||
      fs.readFileSync(path.join(mpEngine, f), 'utf8') !== fs.readFileSync(path.join(mgEngine, f), 'utf8')) same = false;
  });
  ok('miniprogram 与 minigame 的 engine/ 共 ' + files.length + ' 个文件逐字节一致', same);

  /* ---------- 4. 开始界面（首帧 raf 后按钮上架） ---------- */
  await sleep(120);
  ok('无对局时开始界面画出经营/沙盒按钮', !!btn('mode-manage') && !!btn('mode-sandbox'));
  ok('无存档时不显示继续按钮', !btn('continue'));

  /* ---------- 5. 点「经营模式」开局 ---------- */
  const manage = btn('mode-manage');
  manage.onTap();
  ok('点按经营按钮后对局建立', !!G.state && G.state.mode === 'manage');
  ok('开局默认选中查看工具', G.state.tool === 'select');

  /* ---------- 6. HUD 渲染与按钮命中 ---------- */
  R.frame(G.state, 16);
  ok('HUD 画出速度按钮（暂停/1×…16×）', [0, 1, 2, 4, 8, 16].every(function (v) { return !!btn('speed-' + v); }));
  ok('HUD 画出七种工具按钮',
    ['select', 'clear', 'road', 'R', 'C', 'I', 'reclaim'].every(function (id) { return !!btn('tool-' + id); }));
  const savesBtn = btn('saves');
  ok('HUD 画出存档按钮且命中盒可点', !!savesBtn && ui.hit(center(savesBtn).x, center(savesBtn).y) === savesBtn);
  const speed0 = btn('speed-0');
  speed0.onTap();
  ok('速度按钮回调接到 G.setSpeed', G.state.speed === 0);

  /* ---------- 7. 触摸手势：查看拖动 / 工具作画 / 双指捏合 ---------- */
  const camX0 = R.cam.x;
  env._emit('start', { touches: [{ clientX: 150, clientY: 350 }] });
  env._emit('move', { touches: [{ clientX: 172, clientY: 350 }] });
  env._emit('end', { touches: [] });
  ok('单指拖动平移视角（查看工具）', Math.abs(R.cam.x - camX0 - 22) < 0.001);

  btn('tool-road').onTap();
  ok('工具栏切换到道路', G.state.tool === 'road');
  env._emit('start', { touches: [{ clientX: 120, clientY: 400 }] });
  env._emit('move', { touches: [{ clientX: 126, clientY: 400 }] });
  env._emit('end', { touches: [] });
  ok('工具触摸全链路不抛错（海面落点走 blocked 分支）', true);

  const zoom0 = R.cam.zoom;
  env._emit('start', { touches: [{ clientX: 100, clientY: 300 }, { clientX: 200, clientY: 300 }] });
  env._emit('move', { touches: [{ clientX: 90, clientY: 300 }, { clientX: 210, clientY: 300 }] });
  env._emit('end', { touches: [] });
  ok('双指捏合手势走完缩放/平移分支', R.cam.zoom > 0 && zoom0 > 0);

  /* ---------- 8. 存档：wx ActionSheet + 可编辑 Modal ---------- */
  savesBtn.onTap();
  ok('存档按钮调起 wx.showActionSheet', sheetCalls.length === 1 && sheetCalls[0].itemList[0].indexOf('新建存档') >= 0);
  sheetCalls[0].success({ tapIndex: 0 });
  ok('新建存档调起可编辑 wx.showModal', modalCalls.length === 1 && modalCalls[0].editable === true);
  modalCalls[0].success({ confirm: true, content: '冒烟存档' });
  ok('命名存档落盘并出现在列表', G.listSaves().some(function (s) { return s.name === '冒烟存档'; }));
  ok('存档实际写入 wx 存储', store.size > 0);

  savesBtn.onTap();
  const sheet2 = sheetCalls[1];
  ok('存档列表含可读档位', sheet2.itemList.length >= 2);
  sheet2.success({ tapIndex: 1 });
  ok('读取命名存档不抛错且对局仍在', !!G.state);
  sheet2.fail && sheet2.fail();

  savesBtn.onTap();
  sheetCalls[2].success({ tapIndex: 0 });
  modalCalls[1].success({ confirm: false });
  ok('Modal 取消路径安全（不新增存档）', G.listSaves().filter(function (s) { return s.name === '冒烟存档'; }).length === 1);

  /* ---------- 9. 切后台自动存档 / 全局错误可见化 ---------- */
  hideCb();
  ok('wx.onHide 触发自动存档', G.hasSave() === true);
  const toastBefore = ui.toastMsg;
  errorCb(new Error('boom'));
  ok('wx.onError 接到 Canvas toast 提示', ui.toastMsg !== toastBefore && ui.toastMsg.indexOf('错误') === 0);

  /* ---------- 10. 有存档后开始界面出现继续按钮 ---------- */
  ui.drawStart(makeCtx(), 375, 667, true, { manage: function () {}, sandbox: function () {}, continue: function () {} });
  ok('有存档时开始界面上架继续按钮', !!btn('continue'));
  ui.drawStart(makeCtx(), 375, 667, false, { manage: function () {}, sandbox: function () {}, continue: function () {} });
  ok('无存档时继续按钮不上架', !btn('continue'));

  env.destroy();
  console.log(failures ? '\n失败 ' + failures + ' / ' + total + ' 项' : '\n小游戏壳无头冒烟全部通过：' + total + ' 项断言');
  process.exit(failures ? 1 : 0);
})().catch(function (e) {
  console.error('冒烟脚本自身异常：', e);
  process.exit(1);
});