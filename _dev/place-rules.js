/* 放置规则无头回归：canPlace 的海陆限制/开垦/道路/私营建筑/公共设施互斥矩阵，
 * 通过公开入口 G.preview(st) 观测 ok 布尔契约；拆除分支经 G.demolishSelected
 * 验证地块结果与经营/沙盒两种退款口径。applyTool 是闭包内函数，故统一以公开入口驱动。
 * 无头运行：node _dev/place-rules.js（加载 util/defs/mapgen/sim/game，无需浏览器），失败时退出码 1。 */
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

/* game.js 启动/拆除会调用 UI/渲染器，无头环境打桩 */
CM.ui = {
  resetHud: function () { }, hideStart: function () { }, setTool: function () { },
  setLayer: function () { }, setSpeed: function () { }, syncBg: function () { },
  refresh: function () { }, toast: function () { }
};
CM.renderer = {
  bind: function () { }, markTerrain: function () { },
  canvas: { classList: { toggle: function () { } } }
};

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}

const G = CM.game;
let st;
function start(mode, seed) { G.start(mode, seed); st = G.state; }
function findTile(pred) { return st.tiles.find(pred); }
function preview(tool, tile) {
  st.tool = tool;
  st.hover = tile;
  return G.preview(st);
}
function placeOk(tool, tile) {
  const p = preview(tool, tile);
  return p ? p.ok : null;
}

/* ---------- 1. preview 入口契约 ---------- */
start('manage', '20261115');
check('select 工具不产生放置预览', preview('select', st.tiles[0]) === null);
check('demolish 工具不走放置预览', preview('demolish', st.tiles[0]) === null);
st.hover = null;
check('无 hover 目标时预览为 null', G.preview(st) === null);
check('未知工具预览为 null', preview('nonsense', st.tiles[0]) === null);

const grass = findTile(function (t) {
  return t.terrain === 'grass' && !t.cleared && !t.road && !t.building;
});
check('样例地图存在未开垦草地', !!grass);
check('clear 预览 kind=clear 且 def 为空',
  preview('clear', grass).kind === 'clear' && preview('clear', grass).def === null);
check('road 预览 kind=road', preview('road', grass).kind === 'road');
check('R1 私营建筑预览 kind=building/def=R1',
  preview('R1', grass).kind === 'building' && preview('R1', grass).def === 'R1');
check('公共设施预览 kind=building/def=wind',
  preview('wind', grass).kind === 'building' && preview('wind', grass).def === 'wind');

/* ---------- 2. 陆地放置矩阵 ---------- */
check('未开垦草地：只有开荒可放置，修路/私营建筑/公共设施均被拒',
  placeOk('clear', grass) === true && placeOk('road', grass) === false &&
  placeOk('R1', grass) === false && placeOk('C2', grass) === false &&
  placeOk('steel', grass) === false && placeOk('wind', grass) === false);
check('未开垦草地被拒时给出开荒提示', preview('R1', grass).reason.indexOf('开荒') >= 0, preview('R1', grass).reason);
check('陆地上填海造陆被拒绝', placeOk('reclaim', grass) === false);

grass.cleared = true;
check('已开垦草地不能重复开垦', placeOk('clear', grass) === false);
check('已开垦草地可修路/私营建筑/公共设施',
  placeOk('road', grass) === true && placeOk('R1', grass) === true &&
  placeOk('C2', grass) === true && placeOk('wind', grass) === true);

grass.road = true;
check('已是道路：修路/私营建筑/公共设施全部被拒',
  placeOk('road', grass) === false && placeOk('R1', grass) === false && placeOk('wind', grass) === false);

const bldTile = findTile(function (t) {
  return t.terrain === 'grass' && !t.road && !t.building && t !== grass;
});
bldTile.building = { kind: 'R1', active: false, idle: 0 };
check('已有建筑格：修路/其他建筑/公共设施全部被拒',
  placeOk('road', bldTile) === false && placeOk('R2', bldTile) === false && placeOk('wind', bldTile) === false);

/* ---------- 3. 海域只能填海，且必须紧邻陆地 ---------- */
const seaNear = findTile(function (t) { return t.terrain === 'sea' && CM.landNeighbor(st, t); });
const seaFar = findTile(function (t) { return t.terrain === 'sea' && !CM.landNeighbor(st, t); });
check('样例地图同时存在邻陆海与远海', !!seaNear && !!seaFar);
check('邻陆海域：开垦/修路/私营建筑/公共设施全部被拒',
  placeOk('clear', seaNear) === false && placeOk('road', seaNear) === false &&
  placeOk('R1', seaNear) === false && placeOk('wind', seaNear) === false);
check('邻陆海域允许填海造陆', placeOk('reclaim', seaNear) === true);
check('远海不紧邻陆地，填海被拒', placeOk('reclaim', seaFar) === false);

const reclaimed = findTile(function (t) {
  return t.terrain === 'grass' && t !== grass && t !== bldTile;
});
reclaimed.terrain = 'reclaimed';
check('填海地（已是陆地）不能再次填海', placeOk('reclaim', reclaimed) === false);

/* ---------- 4. 拆除规则与经营/沙盒退款口径 ---------- */
start('manage', '20261115');
G.state = null;
let noStateSafe = true;
try { G.demolishSelected(); } catch (e) { noStateSafe = false; }
check('无对局时拆除调用安全空转', noStateSafe);

start('manage', '20261115');
let noSelectSafe = true;
try { G.demolishSelected(); } catch (e) { noSelectSafe = false; }
check('无选中地块时拆除安全空转', noSelectSafe);

const empty = findTile(function (t) { return t.terrain === 'grass' && !t.road && !t.building; });
const moneyBeforeEmpty = st.money;
G.select(empty);
G.demolishSelected();
check('空地拆除为无操作：地块与金库不变',
  !empty.road && !empty.building && st.money === moneyBeforeEmpty);

const hall = CM.tileAt(st, st.hall.x, st.hall.y);
const moneyBeforeHall = st.money;
G.select(hall);
G.demolishSelected();
check('市政厅不可拆除且不退款',
  !!hall.building && hall.building.kind === 'cityhall' && st.money === moneyBeforeHall);

const roadTile = findTile(function (t) { return t.terrain === 'grass' && !t.building; });
roadTile.road = true;
const roadRefund = Math.round(CM.COST.road * CM.COST.refund);
const moneyBeforeRoad = st.money;
G.select(roadTile);
G.demolishSelected();
check('经营模式拆路：道路清除且按造价 40% 退款',
  !roadTile.road && st.money === moneyBeforeRoad + roadRefund, '退款=' + roadRefund);

const windTile = findTile(function (t) {
  return t.terrain === 'grass' && !t.building && t !== roadTile && t !== hall;
});
windTile.building = { kind: 'wind', active: true, idle: 0 };
const windRefund = Math.round(CM.PUB.wind.cost * CM.COST.refund);
const moneyBeforeWind = st.money;
G.select(windTile);
G.demolishSelected();
check('经营模式拆公共设施：建筑清除且按造价 40% 退款',
  !windTile.building && st.money === moneyBeforeWind + windRefund, '退款=' + windRefund);

const resTile = findTile(function (t) {
  return t.terrain === 'grass' && !t.road && !t.building && t !== roadTile && t !== windTile && t !== hall;
});
resTile.building = { kind: 'R1', active: true, idle: 0 };
const resRefund = Math.round(CM.RES.R1.cost * CM.COST.refund);
const moneyBeforeRes = st.money;
G.select(resTile);
G.demolishSelected();
check('经营模式拆私营建筑：建筑清除且按造价 40% 退款',
  !resTile.building && st.money === moneyBeforeRes + resRefund, '退款=' + resRefund);

/* 沙盒模式：资金无限，拆除也不发生退款 */
start('sandbox', '20261115');
const sbRoad = findTile(function (t) { return t.terrain === 'grass' && !t.building; });
sbRoad.road = true;
const sbMoney = st.money;
G.select(sbRoad);
G.demolishSelected();
check('沙盒模式拆路：道路清除且金库不变', !sbRoad.road && st.money === sbMoney, '金库=' + st.money);

if (failures) { console.log('\n回归失败 ' + failures + ' 项（共 ' + total + ' 项断言）'); process.exit(1); }
console.log('\n全部通过：放置互斥矩阵与拆除退款口径共 ' + total + ' 项断言均符合预期');
