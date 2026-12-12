/* 引导状态机回归：tutCheck 六步推进阈值、道路连通/水电/商业条件、setLayer 图层联动，
 * 以及单次级联（while 守卫上界）、tutDone 幂等、越界 step 兜底、无对局静默返回。
 * 引导步骤驱动新手教学文案与 toast，此前仅在导入回填路径上验证“不崩溃”，缺少行为契约。
 * 无头运行：node _dev/tutorial.js（加载 util/defs/mapgen/sim/game，无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const mem = new Map();
const localStorage = {
  getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
  setItem: function (k, v) { mem.set(k, String(v)); },
  removeItem: function (k) { mem.delete(k); }
};
const ctx = { window: {}, console, Math, Date, JSON, localStorage, isFinite, isNaN, Number, String, Array, Object };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim', 'game'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;

/* game.js 启动会调用 UI/渲染器，无头环境打桩；toast 记录下来验证引导反馈 */
const toasts = [];
CM.ui = {
  resetHud: function () { }, hideStart: function () { }, setTool: function () { },
  setLayer: function () { }, setSpeed: function () { }, syncBg: function () { },
  refresh: function () { }, toast: function (msg, kind) { toasts.push({ msg: msg, kind: kind }); }
};
CM.renderer = {
  bind: function () { }, markTerrain: function () { },
  canvas: { classList: { toggle: function () { } } }
};
const G = CM.game;

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function land(st) {
  return st.tiles.filter(function (t) { return t.terrain !== 'sea'; });
}
function freeLand(st) {
  return land(st).filter(function (t) { return !t.building && !t.road && !t.zone; });
}
function hallNeighbor(st) {
  for (let i = 0; i < DIRS.length; i++) {
    const t = CM.tileAt(st, st.hall.x + DIRS[i][0], st.hall.y + DIRS[i][1]);
    if (t && t.terrain !== 'sea') return t;
  }
  return null;
}
function distHall(st, t) {
  return Math.abs(t.x - st.hall.x) + Math.abs(t.y - st.hall.y);
}

/* ---------- 1. 新局引导初始契约 ---------- */
G.start('manage', '20261115');
let st = G.state;
check('新局引导从第 0 步开始', st.tut.step === 0);
check('新局引导未完成', st.tutDone === false);
check('新局开垦计数与图层标记为初始值', st.tut.cleared === 0 && st.tut.sawLayer === false);
G.tutCheck();
check('无任何进展时 tutCheck 不推进', st.tut.step === 0 && st.tutDone === false);

/* ---------- 2. 第 0 步：开垦 3 块地阈值（边界 2 不推进） ---------- */
st.tut.cleared = 2;
G.tutCheck();
check('只开垦 2 块地仍停在第 0 步', st.tut.step === 0);
st.tut.cleared = 3;
G.tutCheck();
check('开垦满 3 块推进到第 1 步', st.tut.step === 1);
check('第 1 步条件未满足时不连跳', st.tut.step === 1 && st.tutDone === false);

/* ---------- 3. 第 1 步：道路必须连通市政厅 ---------- */
const far = freeLand(st).filter(function (t) { return distHall(st, t) >= 3; })[0];
check('测试夹具能找到远离市政厅的陆地', !!far);
far.road = true;
CM.sim.recompute(st);
check('不邻接市政厅的孤路 roadConn=false', far.roadConn === false);
G.tutCheck();
check('孤路不满足连通条件，停在第 1 步', st.tut.step === 1);
far.road = false;
const near = hallNeighbor(st);
check('测试夹具能找到市政厅陆地邻格', !!near);
near.road = true;
CM.sim.recompute(st);
check('市政厅邻格道路 roadConn=true', near.roadConn === true);
G.tutCheck();
check('道路连通后推进到第 2 步', st.tut.step === 2);

/* ---------- 4. 第 2 步：至少 4 栋私营建筑 ---------- */
const rTiles = freeLand(st).slice(0, 4);
check('测试夹具能找到 4 块可建住宅的陆地', rTiles.length === 4);
rTiles.slice(0, 3).forEach(function (t) { t.building = { kind: 'R1', active: true, idle: 0 }; });
CM.sim.recompute(st);
G.tutCheck();
check('只有 3 栋建筑时停在第 2 步', st.tut.step === 2);
rTiles[3].building = { kind: 'R2', active: true, idle: 0 };
CM.sim.recompute(st);
G.tutCheck();
check('满 4 栋建筑推进到第 3 步', st.tut.step === 3);

/* ---------- 5. 第 3 步：水、电公共服务缺一不可 ---------- */
const wTile = freeLand(st)[0], pTile = freeLand(st)[1];
check('测试夹具能放下水电两座建筑', !!wTile && !!pTile && wTile !== pTile);
wTile.building = { kind: 'waterSmall', active: true, idle: 0 };
G.tutCheck();
check('只有供水没有供电，停在第 3 步', st.tut.step === 3);
pTile.building = { kind: 'wind', active: true, idle: 0 };
G.tutCheck();
check('水电齐备推进到第 4 步', st.tut.step === 4);

/* ---------- 6. 第 4 步：至少 2 栋商业建筑 ---------- */
const cTiles = freeLand(st).slice(0, 2);
check('测试夹具能找到 2 块可建商业的陆地', cTiles.length === 2);
cTiles[0].building = { kind: 'C1', active: true, idle: 0 };
CM.sim.recompute(st);
G.tutCheck();
check('只有 1 栋商业建筑停在第 4 步', st.tut.step === 4);
cTiles[1].building = { kind: 'C2', active: true, idle: 0 };
CM.sim.recompute(st);
G.tutCheck();
check('满 2 栋商业建筑推进到第 5 步', st.tut.step === 5);

/* ---------- 7. 第 5 步：查看过服务图层即完成 ---------- */
G.tutCheck();
check('未看过图层时停在第 5 步', st.tut.step === 5 && st.tutDone === false);
st.tut.sawLayer = true;
toasts.length = 0;
G.tutCheck();
check('看过图层后引导标记完成', st.tutDone === true && st.tut.step === CM.TUTORIAL.length);
check('完成时弹出 good 级引导完成 toast', toasts.some(function (t) { return t.kind === 'good' && /引导完成/.test(t.msg); }));
G.tutCheck();
check('tutDone 后再次调用幂等不改步数', st.tut.step === CM.TUTORIAL.length && st.tutDone === true);

/* ---------- 8. setLayer 与 sawLayer 联动（引导第 5 步的真实入口） ---------- */
G.start('manage', '42');
st = G.state;
G.setLayer('none');
check('none 图层不标记 sawLayer', st.tut.sawLayer === false && st.overlay === 'none');
G.setLayer('service');
check('切换服务图层标记 sawLayer 并写入 overlay', st.tut.sawLayer === true && st.overlay === 'service');
check('图层联动触发 tutCheck 但第 0 步条件不足不推进', st.tut.step === 0);

/* ---------- 9. 单次 tutCheck 级联走完六步：锁 while 守卫上界（guard<7 须容纳 6 次跃迁） ---------- */
G.start('sandbox', '31337');
st = G.state;
st.tut.cleared = 3;
hallNeighbor(st).road = true;
freeLand(st).slice(0, 4).forEach(function (t) { t.building = { kind: 'R1', active: true, idle: 0 }; });
freeLand(st).slice(0, 2).forEach(function (t) { t.building = { kind: 'C1', active: true, idle: 0 }; });
const b = freeLand(st);
b[0].building = { kind: 'waterSmall', active: true, idle: 0 };
b[1].building = { kind: 'wind', active: true, idle: 0 };
st.tut.sawLayer = true;
CM.sim.recompute(st);
toasts.length = 0;
G.tutCheck();
check('条件一次满足时单轮级联到引导完成', st.tutDone === true && st.tut.step === CM.TUTORIAL.length);
check('级联过程产生 5 条进度 toast 与 1 条完成 toast',
  toasts.filter(function (t) { return /引导 \d+\//.test(t.msg); }).length === 5 &&
  toasts.some(function (t) { return t.kind === 'good' && /引导完成/.test(t.msg); }));

/* ---------- 10. 异常 step 兜底与无对局静默返回 ---------- */
G.start('manage', '8888');
st = G.state;
st.tut.step = 99;
G.tutCheck();
check('越界 step 走 else 兜底直接完成', st.tutDone === true);

G.state = null;
let crashed = false;
try {
  G.tutCheck();
  G.setTool('road');
  G.setLayer('service');
  G.setSpeed(3);
  G.select(null);
} catch (e) { crashed = true; }
check('无对局时引导/工具入口静默返回不抛异常', !crashed);

console.log(failures === 0
  ? '全部通过：引导状态机六步阈值/图层联动/级联与兜底共 ' + total + ' 项断言均符合预期'
  : ('存在 ' + failures + ' 项失败（共 ' + total + ' 项）'));
process.exit(failures === 0 ? 0 : 1);