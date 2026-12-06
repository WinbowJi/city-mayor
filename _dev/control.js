/* 主控接口无头回归：G.setSpeed 钳制契约、setTool/setLayer 的状态与 UI 联动、
 * 后台运行偏好（getBgPref/setBgPref/toggleBg）持久化与对局热同步、无对局空守卫、
 * 经营/沙盒新局默认值、读档 speed=0 保真与旧档 bgRun 缺失回填。
 * 浏览器壳（js/）与微信小游戏壳（minigame/engine/）各跑同一套断言防双壳漂移。
 * 无头运行：node _dev/control.js（无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const ROOT = nodePath.join(__dirname, '..');
const WEB_DIR = nodePath.join(ROOT, 'js');
const ENG_DIR = nodePath.join(ROOT, 'minigame', 'engine');

/* ---------- 浏览器壳：window.CM + IIFE，localStorage 用内存 Map 打桩 ---------- */
function loadWeb() {
  const mem = new Map();
  const localStorage = {
    getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
    setItem: function (k, v) { mem.set(k, String(v)); },
    removeItem: function (k) { mem.delete(k); }
  };
  const ctx = { window: {}, console: console, Math: Math, Date: Date, JSON: JSON,
    localStorage: localStorage, isFinite: isFinite, isNaN: isNaN,
    Number: Number, String: String, Array: Array, Object: Object };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['util', 'defs', 'mapgen', 'sim', 'game'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(nodePath.join(WEB_DIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  });
  const CM = ctx.window.CM;
  const calls = installSpies(CM);
  return {
    CM: CM, calls: calls,
    storage: {
      get: function (k) { return mem.has(k) ? mem.get(k) : null; },
      set: function (k, v) { mem.set(k, String(v)); },
      remove: function (k) { mem.delete(k); },
      clear: function () { mem.clear(); }
    }
  };
}

/* ---------- 小游戏壳：CommonJS 模块单例，wx 存储用内存 Map 打桩 ---------- */
function loadEngine() {
  const store = new Map();
  function makeCtx() {
    return new Proxy({}, {
      get: function (t, prop) {
        if (prop === 'measureText') return function () { return { width: 10 }; };
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern')
          return function () { return { addColorStop: function () { } }; };
        return typeof prop === 'string' ? function () { } : undefined;
      },
      set: function () { return true; }
    });
  }
  global.wx = {
    getWindowInfo: function () { return { pixelRatio: 2, windowWidth: 375, windowHeight: 667 }; },
    getStorageSync: function (k) { return store.has(k) ? store.get(k) : ''; },
    setStorageSync: function (k, v) { store.set(k, String(v)); },
    removeStorageSync: function (k) { store.delete(k); },
    createCanvas: function () {
      return { width: 0, height: 0, style: {}, getContext: function () { return makeCtx(); }, addEventListener: function () { } };
    }
  };
  const { CM } = require(nodePath.join(ENG_DIR, 'cm.js'));
  ['util', 'defs', 'mapgen', 'sim', 'render', 'game'].forEach(function (f) {
    require(nodePath.join(ENG_DIR, f + '.js'));
  });
  const calls = installSpies(CM);
  return {
    CM: CM, calls: calls,
    storage: {
      get: function (k) { return store.has(k) ? store.get(k) : null; },
      set: function (k, v) { store.set(k, String(v)); },
      remove: function (k) { store.delete(k); },
      clear: function () { store.clear(); }
    }
  };
}

/* UI/渲染器打桩并记录调用，断言状态机与界面联动的契约 */
function installSpies(CM) {
  const calls = { ui: [], cls: [] };
  CM.ui = {
    modalOpen: false,
    resetHud: function () { }, hideStart: function () { }, toast: function () { }, refresh: function () { },
    setTool: function (k) { calls.ui.push(['setTool', k]); },
    setLayer: function (k) { calls.ui.push(['setLayer', k]); },
    setSpeed: function (v) { calls.ui.push(['setSpeed', v]); },
    syncBg: function (on) { calls.ui.push(['syncBg', !!on]); }
  };
  CM.renderer = {
    bind: function () { }, markTerrain: function () { },
    canvas: { classList: { toggle: function (cls, on) { calls.cls.push([cls, !!on]); } } }
  };
  return calls;
}

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}

function runSuite(load, tag) {
  const env = load();
  const CM = env.CM, G = CM.game, storage = env.storage, calls = env.calls;
  const p = function (s) { return '[' + tag + '] ' + s; };
  let st;
  const start = function (mode, seed) { G.start(mode, seed); st = G.state; };
  const lastUi = function (name) {
    for (let i = calls.ui.length - 1; i >= 0; i--) if (calls.ui[i][0] === name) return calls.ui[i][1];
    return undefined;
  };

  /* ---------- 1. 无对局空守卫：开始界面上误触快捷键/偏好开关不得抛异常 ---------- */
  check(p('初始无对局'), G.state === null);
  let safe = true;
  try {
    G.setSpeed(5); G.setTool('road'); G.setLayer('service');
    G.select(null); G.demolishSelected();
  } catch (e) { safe = false; }
  check(p('无对局时主控 setter 全部安全空转'), safe);
  check(p('空转后仍保持无对局'), G.state === null);

  storage.remove('cm_bg_run');
  check(p('后台运行偏好默认关闭'), G.getBgPref() === false);
  G.setBgPref(true);
  check(p('无对局时 setBgPref 也能持久化'), G.getBgPref() === true && storage.get('cm_bg_run') === '1');
  G.toggleBg();
  check(p('toggle 反转偏好并落盘 0'), G.getBgPref() === false && storage.get('cm_bg_run') === '0');
  G.setBgPref(false);

  /* ---------- 2. 新局默认值：经营/沙盒两套金库口径与初始标量 ---------- */
  storage.clear();
  start('manage', '20261115');
  check(p('经营新局初始标量符合 newState 契约'),
    st.day === 1 && st.tOfDay === 0.28 && st.speed === 1 && st.paused === false &&
    st.satisfaction === 58 && st.taxRate === 0.1 && st.pop === 0 && st.v === 4);
  check(p('经营新局工具/图层/引导为初始态'),
    st.tool === 'select' && st.overlay === 'none' && st.tut.step === 0 && st.tutDone === false);
  check(p('经营新局金库取 startMoney 派生值'), st.money === CM.startMoney(st.W, st.H), 'money=' + st.money);
  check(p('默认偏好下新局 bgRun=false'), st.bgRun === false);

  start('sandbox', '20261115');
  check(p('沙盒新局金库取 MODE.sandbox.money'), st.money === CM.MODE.sandbox.money, 'money=' + st.money);

  start('bogus', '7');
  check(p('非法模式开局兜底为经营模式'), st.mode === 'manage' && !!CM.MODE[st.mode], 'mode=' + st.mode);

  G.start('manage', '20261115');
  const a = G.state;
  G.start('manage', '20261115');
  const b = G.state;
  check(p('同种子两次开局地图确定一致'),
    a.W === b.W && a.H === b.H && a.hall.x === b.hall.x && a.hall.y === b.hall.y && a.tiles.length === b.tiles.length);

  G.setBgPref(true);
  start('manage', '20261115');
  check(p('偏好开启后新局 bgRun 跟随为 true'), st.bgRun === true);
  G.setBgPref(false);
  start('manage', '20261115');
  check(p('偏好关闭后新局 bgRun 跟随为 false'), st.bgRun === false);

  /* ---------- 3. setSpeed 钳制契约：0..MAX_SPEED，非法值归零不爆 NaN ---------- */
  start('manage', '20261115');
  calls.ui.length = 0;
  G.setSpeed(16);
  check(p('常规档位写入 state 并通知 UI'), st.speed === 16 && lastUi('setSpeed') === 16);
  G.setSpeed(2.5);
  check(p('小数倍速原样保留'), st.speed === 2.5);
  G.setSpeed('3');
  check(p('字符串数字经 Number 归一'), st.speed === 3);
  G.setSpeed(NaN);
  check(p('NaN 归零（暂停档）'), st.speed === 0 && lastUi('setSpeed') === 0);
  G.setSpeed(-8);
  check(p('负速度钳到 0'), st.speed === 0);
  G.setSpeed(undefined);
  check(p('undefined 归零'), st.speed === 0);
  G.setSpeed(CM.MAX_SPEED + 1000);
  check(p('超上限钳到 MAX_SPEED'), st.speed === CM.MAX_SPEED && lastUi('setSpeed') === CM.MAX_SPEED);
  G.setSpeed(Infinity);
  check(p('Infinity 同样钳到 MAX_SPEED'), st.speed === CM.MAX_SPEED);

  /* ---------- 4. setTool：state/UI/画布 placing 标记三处联动 ---------- */
  calls.cls.length = 0;
  G.setTool('road');
  check(p('setTool 更新 state 并通知 UI'), st.tool === 'road' && lastUi('setTool') === 'road');
  check(p('放置类工具给画布加 placing 标记'), calls.cls.some(function (c) { return c[0] === 'placing' && c[1] === true; }));
  G.setTool('select');
  check(p('回到选择工具清除 placing 标记'),
    st.tool === 'select' && calls.cls.some(function (c) { return c[0] === 'placing' && c[1] === false; }));

  /* ---------- 5. setLayer：overlay 与引导 sawLayer 联动 ---------- */
  st.tut.sawLayer = false;
  G.setLayer('none');
  check(p('切到 none 不点亮 sawLayer'), st.overlay === 'none' && st.tut.sawLayer === false);
  G.setLayer('service');
  check(p('业务图层更新 overlay、点亮 sawLayer 并通知 UI'),
    st.overlay === 'service' && st.tut.sawLayer === true && lastUi('setLayer') === 'service');

  /* ---------- 6. 后台偏好：对局内热同步、墙钟基准刷新、toggle 反转 ---------- */
  start('manage', '20261115');
  const wall0 = G.lastWall;
  while (Date.now() === wall0) { /* 等墙钟翻毫秒，保证可观测 */ }
  G.setBgPref(true);
  check(p('setBgPref 热同步对局 state 与 UI'),
    st.bgRun === true && G.getBgPref() === true && lastUi('syncBg') === true && storage.get('cm_bg_run') === '1');
  check(p('setBgPref 刷新墙钟基准'), typeof G.lastWall === 'number' && G.lastWall >= wall0);
  G.toggleBg();
  check(p('对局中 toggle 同步反转 state/偏好/UI'),
    st.bgRun === false && G.getBgPref() === false && lastUi('syncBg') === false && storage.get('cm_bg_run') === '0');

  /* ---------- 7. 读档：speed=0 保真、paused/hover 复位、旧档 bgRun 按偏好回填 ---------- */
  start('manage', '20261115');
  G.setSpeed(0);
  st.paused = true;
  st.hover = st.tiles[0];
  G.saveGame('spd0');
  check(p('speed=0 暂停档读档后保真（不被 ||1 吞成运行档）'),
    G.loadGame('spd0') === true && G.state.speed === 0);
  check(p('读档复位 paused/hover 并清理 selectedIdx'),
    G.state.paused === false && G.state.hover === null && !('selectedIdx' in G.state));

  start('manage', '20261115');
  G.saveGame('nobg');
  const raw = JSON.parse(storage.get('cm_save_nobg'));
  delete raw.data.bgRun;
  storage.set('cm_save_nobg', JSON.stringify(raw));
  G.setBgPref(true);
  check(p('缺 bgRun 的旧档按偏好回填 true'), G.loadGame('nobg') === true && G.state.bgRun === true);
  G.setBgPref(false);
  check(p('偏好关闭时旧档 bgRun 回填 false'), G.loadGame('nobg') === true && G.state.bgRun === false);
  check(p('读取不存在的存档返回 false'), G.loadGame('no_such_xyz_ctl') === false);
}

runSuite(loadWeb, 'web');
runSuite(loadEngine, 'wx');

if (failures) {
  console.log('\n回归失败 ' + failures + ' 项（共 ' + total + ' 项断言）');
  process.exit(1);
}
console.log('\n全部通过：主控接口契约（双壳各一套）共 ' + total + ' 项断言均符合预期');