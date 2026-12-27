/* 演示开局 G.demo 无头回归：?demo=1 调试入口此前只有手工浏览器验证，无任何自动化守护。
 * demo 一次性驱动真实游戏链路（新局 → 路网/区划/十类公共设施落位 → 6 格填海 →
 * 180 天 sim.tick 推演 → 渲染器/UI 收尾），任一底层契约漂移都会让它抛错或产出畸形状态。
 * 本测试在纯 Node vm 内打桩 UI/渲染器驱动 G.demo，守护：默认种子开局契约、opts
 * （seed/days/tod）覆盖与回退、同种子逐格确定性、UI/渲染器联动调用，以及真实
 * Math.random 下的冒烟与数值有限性。demo 仅浏览器壳（js/game.js）提供，两个微信壳
 * 无此入口，故本测试只加载浏览器壳。无头运行：node _dev/demo.js，失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const DEMO_BUILDINGS = ['water', 'power', 'school2', 'hospital', 'park2',
  'police', 'fire', 'waste', 'wind', 'waterSmall'];

/* randStub 为 null 时使用真实 Math.random（生产路径冒烟），否则注入固定桩保证确定性 */
function loadCM(randStub) {
  const mathStub = Object.create(Math);
  if (randStub != null) mathStub.random = function () { return randStub; };
  const mem = new Map();
  const localStorage = {
    getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
    setItem: function (k, v) { mem.set(k, String(v)); },
    removeItem: function (k) { mem.delete(k); }
  };
  const ctx = {
    window: {}, console: console, Math: mathStub, Date: Date, JSON: JSON,
    localStorage: localStorage, isFinite: isFinite, isNaN: isNaN,
    Number: Number, String: String, Array: Array, Object: Object,
    parseInt: parseInt, parseFloat: parseFloat
  };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['util', 'defs', 'mapgen', 'sim', 'game'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  });
  const CM = ctx.window.CM;
  const calls = { hideStart: 0, markTerrain: 0, centerOn: null, setSpeed: [], refresh: 0 };
  CM.ui = {
    resetHud: function () { }, hideStart: function () { calls.hideStart++; },
    setTool: function () { }, setLayer: function () { },
    setSpeed: function (v) { calls.setSpeed.push(v); },
    syncBg: function () { }, refresh: function () { calls.refresh++; }, toast: function () { }
  };
  CM.renderer = {
    bind: function () { }, markTerrain: function () { calls.markTerrain++; },
    centerOnTile: function (x, y) { calls.centerOn = [x, y]; },
    canvas: { classList: { toggle: function () { } } }
  };
  return { CM: CM, calls: calls };
}

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function countBy(st, pick) {
  const out = {};
  st.tiles.forEach(function (t) { const k = pick(t); if (k) out[k] = (out[k] || 0) + 1; });
  return out;
}
function finite(v) { return typeof v === 'number' && isFinite(v); }

/* ---------- 1. 默认 demo（固定 random 桩，产出可精确断言） ---------- */
let r = loadCM(0.5);
let G = r.CM.game, calls = r.calls;
let threw = null;
try { G.demo(); } catch (e) { threw = e; }
check('G.demo() 无参调用不抛异常', !threw, threw && threw.message);
let st = G.state;
check('demo 后存在对局状态', !!st);
check('经营模式开局', st.mode === 'manage');
check('默认种子 20261115', st.seed === '20261115', 'seed=' + st.seed);
check('引导标记为已完成', st.tutDone === true);
check('推演 180 天后日期为第 181 天', st.day === 181, 'day=' + st.day);
check('demo 收尾速度归零（暂停展示）', st.speed === 0);
check('未传 tod 时不强制改写 tOfDay（保留新局默认 0.28）', st.tOfDay === 0.28, 'tOfDay=' + st.tOfDay);
check('tiles 长度等于 W×H', st.tiles.length === st.W * st.H);
check('金库为正数且有限', finite(st.money) && st.money > 0, 'money=' + st.money);
check('人口/满意度/污染/容量标量均有限',
  ['pop', 'satisfaction', 'pollution', 'capacity'].every(function (k) { return finite(st[k]); }));

const hallTile = st.tiles[st.hall.y * st.W + st.hall.x];
check('市政厅地块仍为 cityhall 且已开垦',
  !!hallTile.building && hallTile.building.kind === 'cityhall' && hallTile.cleared);

const roadCount = st.tiles.filter(function (t) { return t.road; }).length;
check('路网已铺设（三横两纵街）', roadCount >= 30, 'roads=' + roadCount);
const resCount = function (zone) {
  return st.tiles.filter(function (t) {
    const k = t.building && t.building.kind;
    return k && r.CM.RES[k] && r.CM.RES[k].zone === zone;
  }).length;
};
check('住宅建筑已直接落成', resCount('R') >= 10, 'R=' + resCount('R'));
check('商业建筑已直接落成', resCount('C') >= 10, 'C=' + resCount('C'));
const indCount = st.tiles.filter(function (t) {
  const k = t.building && t.building.kind;
  return k && r.CM.IND[k];
}).length;
check('工业建筑已直接落成', indCount >= 3, 'I=' + indCount);

const buildings = countBy(st, function (t) { return t.building && t.building.kind; });
DEMO_BUILDINGS.forEach(function (kind) {
  check('公共设施已落位：' + kind, (buildings[kind] || 0) >= 1);
});
check('市政厅保持唯一', (buildings.cityhall || 0) === 1, 'cityhall=' + (buildings.cityhall || 0));

const reclaimed = st.tiles.filter(function (t) { return t.reclaimed; });
check('岛边演示填海恰好 6 格', reclaimed.length === 6, 'n=' + reclaimed.length);
check('填海地块地形/开垦/深度字段正确', reclaimed.every(function (t) {
  return t.terrain === 'reclaimed' && t.cleared === true && t.depth === 0;
}));

check('hideStart 调用 1 次', calls.hideStart === 1);
check('markTerrain 调用 2 次（tick 前后各一）', calls.markTerrain === 2, 'n=' + calls.markTerrain);
check('setSpeed 末档为 0',
  calls.setSpeed.length >= 2 && calls.setSpeed[calls.setSpeed.length - 1] === 0,
  'calls=' + JSON.stringify(calls.setSpeed));
check('centerOnTile 定位到市政厅坐标', Array.isArray(calls.centerOn) &&
  calls.centerOn[0] === st.hall.x && calls.centerOn[1] === st.hall.y);
check('refresh 至少 2 次（新局 + 收尾）', calls.refresh >= 2, 'n=' + calls.refresh);

/* ---------- 2. opts 覆盖与回退 ---------- */
r = loadCM(0.5); G = r.CM.game;
G.demo({ days: 30, tod: 0.5, seed: '8888' });
st = G.state;
check('days 覆盖：30 天推演后为第 31 天', st.day === 31, 'day=' + st.day);
check('tod 覆盖：tOfDay=0.5', st.tOfDay === 0.5);
check('seed 覆盖：8888', st.seed === '8888', 'seed=' + st.seed);

r = loadCM(0.5); G = r.CM.game;
G.demo({});
st = G.state;
check('空 opts 回退默认（181 天 / 种子 20261115 / tOfDay 0.28）',
  st.day === 181 && st.seed === '20261115' && st.tOfDay === 0.28);

r = loadCM(0.5); G = r.CM.game;
G.demo({ tod: 0.7 });
check('仅传 tod 时只改时刻，天数仍走默认 181', G.state.tOfDay === 0.7 && G.state.day === 181);

/* ---------- 3. 确定性：同种子同 opts 两次产出逐格一致 ---------- */
function snapshot(rand, opts) {
  const rr = loadCM(rand);
  rr.CM.game.demo(opts);
  return JSON.stringify(rr.CM.game.state.tiles);
}
check('同种子 demo 产出逐格确定（random 桩 0.5）',
  snapshot(0.5, { seed: '20261115' }) === snapshot(0.5, { seed: '20261115' }));
check('同种子 demo 产出逐格确定（random 桩 0）',
  snapshot(0, { seed: '8888' }) === snapshot(0, { seed: '8888' }));
check('不同种子产出不同地图',
  snapshot(0.5, { seed: '20261115' }) !== snapshot(0.5, { seed: '8888' }));

/* ---------- 4. 真实 Math.random 冒烟（生产实际路径） ---------- */
r = loadCM(null); G = r.CM.game;
threw = null;
try { G.demo({ seed: '20261115' }); } catch (e) { threw = e; }
check('真实 Math.random 下 demo 不抛异常', !threw, threw && threw.message);
st = G.state;
check('真实随机下金库/人口/满意度/污染仍有限',
  [st.money, st.pop, st.satisfaction, st.pollution].every(finite));
const realBuildings = countBy(st, function (t) { return t.building && t.building.kind; });
check('真实随机下十类公共设施仍各在（私营开发只占区划地块）',
  DEMO_BUILDINGS.every(function (kind) { return (realBuildings[kind] || 0) >= 1; }));
check('真实随机下 demo 仍归零暂停且日期正确', st.speed === 0 && st.day === 181);
check('真实随机下演示填海仍为 6 格',
  st.tiles.filter(function (t) { return t.reclaimed; }).length === 6);

if (failures) { console.log('\n回归失败 ' + failures + ' 项（共 ' + total + ' 项断言）'); process.exit(1); }
console.log('\n全部通过：演示开局 G.demo 契约/opts 覆盖/确定性/真实随机冒烟共 ' + total + ' 项断言均符合预期');