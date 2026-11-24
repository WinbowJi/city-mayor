/* 存读档速度回归：暂停态（speed=0）必须能随存档保留，读档后不得被 `|| 1` 恢复成运行。
 * 无头运行：node _dev/saveload.js（加载 util/defs/mapgen/sim/game，无需浏览器） */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const mem = new Map();
const localStorage = {
  getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
  setItem: function (k, v) { mem.set(k, String(v)); },
  removeItem: function (k) { mem.delete(k); }
};
const ctx = { window: {}, console, Math, Date, JSON, localStorage };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim', 'game'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;

/* game.js 读档时会调用 UI/渲染器，无头环境打桩 */
CM.ui = {
  resetHud: function () { }, hideStart: function () { }, setTool: function () { },
  setLayer: function () { }, setSpeed: function () { }, syncBg: function () { },
  refresh: function () { }, toast: function () { }
};
CM.renderer = { bind: function () { }, canvas: { classList: { toggle: function () { } } } };

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) failures++;
}

const map = CM.mapgen('20261115');
function freshState(speed) {
  return {
    v: 4, mode: 'manage', seed: map.seed, W: map.W, H: map.H, hall: map.hall, tiles: map.tiles,
    day: 42, tOfDay: 0.28, speed: speed, paused: false, bgRun: false,
    money: 400000, pop: 0, capacity: 0, jobs: 0, employed: 0, labor: 0, unemployment: 0,
    satisfaction: 58, pollution: 0, green: 0, taxRate: 0.1,
    revenue: 0, upkeep: 0, net: 0, demandR: 0.6, demandC: 0.4, demandI: 0.3,
    selected: null, hover: null, tool: 'select', overlay: 'none',
    tut: { step: 0, cleared: 0, sawLayer: false }, tutDone: true,
    summary: { cap: 0, jobs: 0, svcRates: {}, polSources: 0, trees: 0, parks: 0, sea: 0, roads: 0, land: map.W * map.H, reclaimed: 0, coastLand: 0 }
  };
}

const G = CM.game;

/* 1. 暂停态（speed=0）存读档往返：核心回归点 */
G.state = freshState(0);
check('暂停态存档成功', G.saveGame('s1') === true);
G.setSpeed(16);  /* 模拟读档前游戏切到了高速 */
check('读档返回成功', G.loadGame('s1') === true);
check('暂停态 speed=0 读档后保留（回归点）', G.state.speed === 0, 'speed=' + G.state.speed);
check('读档后 paused 复位为 false（弹窗暂停与速度暂停分离）', G.state.paused === false);
check('读档后日历字段保留', G.state.day === 42, 'day=' + G.state.day);

/* 2. 常规速度往返 */
G.state = freshState(8);
G.saveGame('s2');
G.setSpeed(2);
G.loadGame('s2');
check('常规速度 speed=8 读档后保留', G.state.speed === 8, 'speed=' + G.state.speed);

/* 3. 存档缺 speed 字段（旧档/损坏）：回落默认 1×，不能出现 undefined/NaN */
G.state = freshState(4);
G.saveGame('s3');
const raw = JSON.parse(mem.get('cm_save_s3'));
delete raw.data.speed;
mem.set('cm_save_s3', JSON.stringify(raw));
check('缺 speed 字段的存档可正常读取', G.loadGame('s3') === true);
check('缺 speed 时回落默认 1×', G.state.speed === 1, 'speed=' + G.state.speed);

/* 4. speed 为 null 同样回落：必须是 typeof 守卫而非真值判断 */
const raw2 = JSON.parse(mem.get('cm_save_s3'));
raw2.data.speed = null;
mem.set('cm_save_s3', JSON.stringify(raw2));
G.loadGame('s3');
check('speed=null 时回落默认 1×', G.state.speed === 1, 'speed=' + G.state.speed);

if (failures) { console.log('回归失败 ' + failures + ' 项'); process.exit(1); }
console.log('全部通过：暂停态速度随存档保留，异常存档安全回落 1×');
