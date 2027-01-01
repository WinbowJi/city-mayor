/* sim.tick 逐日推进回归：财政月结口径、人口/需求/满意度趋近、私营开发与荒废、沙盒禁结算、确定性与 NaN 防护。
 * 此前 purefunc.js 只锁了 recompute 的单帧快照，economy/population/development/wellbeing 这条
 * 「按天推进」链路没有任何断言保护；本文件用手工网格地图在 vm 里无头跑 tick，失败时退出码 1。
 * 无头运行：node _dev/sim-tick.js（加载 util/defs/mapgen/sim，无需浏览器）。
 * 确定性手段：向 vm 注入 Math.random 桩——返回 1 时任何概率分支都不触发，返回 0 时开发分支必中，
 * 从而把开发/升级随机事件变成可精确断言的两种极端情形。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');

function loadCM(randRet) {
  const mathStub = Object.create(Math);
  mathStub.random = function () { return randRet; };
  const ctx = { window: {}, console, Math: mathStub, Date, JSON };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['util', 'defs', 'mapgen', 'sim'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  });
  return ctx.window.CM;
}

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function approx(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-9); }
function finiteNumber(v) { return typeof v === 'number' && isFinite(v); }

/* 规整网格地图：字段对齐 mapgen.makeTile 的生产契约，默认全草地 */
function gridMap(W, H, terrainFn) {
  const tiles = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      tiles.push({
        x: x, y: y,
        terrain: terrainFn ? terrainFn(x, y) : 'grass',
        cleared: false, road: false, zone: null, building: null,
        cov: {}, access: false, pollution: 0, value: 0,
        depth: 0, coast: false, reclaimed: false
      });
    }
  }
  return { W: W, H: H, tiles: tiles, hall: { x: (W - 1) / 2, y: (H - 1) / 2 } };
}

/* 对齐 game.newState 的标量字段，保证 tick 链路不缺键 */
function baseState(CM, W, H, mode) {
  const st = gridMap(W, H);
  st.mode = mode || 'manage';
  st.day = 1;
  st.tOfDay = 0.28;
  st.money = st.mode === 'sandbox' ? 1000000000 : CM.startMoney(W, H);
  st.pop = 0; st.capacity = 0; st.jobs = 0; st.employed = 0; st.labor = 0; st.unemployment = 0;
  st.satisfaction = 58;
  st.pollution = 0; st.green = 0;
  st.taxRate = 0.1;
  st.revenue = 0; st.upkeep = 0; st.net = 0;
  st.demandR = 0.6; st.demandC = 0.4; st.demandI = 0.3;
  st.tut = { step: 0, cleared: 0, sawLayer: false };
  st.tutDone = false;
  CM.sim.recompute(st);
  return st;
}

/* 7×7 微型城市：市政厅 (3,3)，三条连通路，风电机+小水站半径 5 覆盖全图 */
function utilCity(CM) {
  const st = baseState(CM, 7, 7);
  CM.tileAt(st, 3, 2).road = true;    // 厅北
  CM.tileAt(st, 2, 3).road = true;    // 厅西
  CM.tileAt(st, 4, 3).road = true;    // 厅东
  CM.tileAt(st, 3, 1).building = { kind: 'wind', active: true, idle: 0 };
  CM.tileAt(st, 1, 3).building = { kind: 'waterSmall', active: true, idle: 0 };
  return st;
}

function saneScalars(st, label) {
  const keys = ['day', 'money', 'pop', 'capacity', 'jobs', 'employed', 'labor', 'unemployment',
    'satisfaction', 'pollution', 'green', 'taxRate', 'revenue', 'upkeep', 'net',
    'demandR', 'demandC', 'demandI'];
  let ok = keys.every(function (k) { return finiteNumber(st[k]); });
  ok = ok && st.satisfaction >= 0 && st.satisfaction <= 100;
  ok = ok && [st.demandR, st.demandC, st.demandI].every(function (d) { return d >= 0 && d <= 1; });
  ok = ok && st.tiles.every(function (t) {
    return finiteNumber(t.pollution) && finiteNumber(t.value) && t.value >= 0;
  });
  check(label + '：所有标量有限、满意度∈[0,100]、需求∈[0,1]、地块字段无 NaN', ok);
}

/* ---------- 1. 日历推进与空地图基线 ---------- */
const CM1 = loadCM(1);
const empty = baseState(CM1, 5, 5);
CM1.sim.tick(empty);
check('tick 一次 day 从 1 变 2', empty.day === 2);
check('空地图无道路无建筑：net=0 且金库分文不动', empty.net === 0 && empty.money === CM1.startMoney(5, 5));
check('空地图人口容量为 0，人口恒为 0', empty.capacity === 0 && empty.pop === 0 && empty.labor === 0);
/* pop=0 时 wellbeing 目标满意度为 max(基础分, 55)=55，按 0.014 趋近 */
check('空地图首日满意度从 58 趋近目标 55（=57.958）', approx(empty.satisfaction, 58 + (55 - 58) * 0.014));
check('空地图首日需求：无房 R=1、缺商业 C=0.32、缺工业 I=0.30',
  approx(empty.demandR, 1) && approx(empty.demandC, 0.32) && approx(empty.demandI, 0.30),
  [empty.demandR, empty.demandC, empty.demandI].join('/'));

const yearSt = baseState(CM1, 5, 5);
for (let i = 0; i < 360; i++) CM1.sim.tick(yearSt);
check('连推 360 天：day=361 且日历滚到第 2 年 1 月 1 日',
  yearSt.day === 361 && JSON.stringify(CM1.sim.calendar(yearSt.day)) === JSON.stringify({ year: 2, month: 1, day: 1 }));
saneScalars(yearSt, '空地图连推一整年');

/* ---------- 2. 财政月结：经营模式按 net/30 摊到每天，沙盒模式不结算 ---------- */
const managed = baseState(CM1, 5, 5);
CM1.tileAt(managed, 2, 1).road = true;   // 紧邻市政厅 (2,2) 的连通路
CM1.sim.recompute(managed);
const m0 = managed.money;
for (let i = 0; i < 30; i++) CM1.sim.tick(managed);
check('一条连通路每天维护费 5：单日 net=-5（revenue=0、upkeep=5）',
  approx(managed.revenue, 0) && approx(managed.upkeep, 5) && approx(managed.net, -5));
check('经营模式 30 天月结恰好扣掉 5 元（浮点容差）', approx(managed.money, m0 - 5, 1e-6),
  'delta=' + (managed.money - m0));

const sandbox = baseState(CM1, 5, 5, 'sandbox');
CM1.tileAt(sandbox, 2, 1).road = true;
const s0 = sandbox.money;
for (let i = 0; i < 30; i++) CM1.sim.tick(sandbox);
check('沙盒模式照样算出 net=-5，但金库不参与结算',
  approx(sandbox.net, -5) && sandbox.money === s0);

/* ---------- 3. 微型城市：税收/维护/失业/人口流出/满意度公式逐值锁定 ---------- */
const city = utilCity(CM1);
CM1.tileAt(city, 5, 3).building = { kind: 'C1', active: true, idle: 0 };  // 邻接厅东连通路 (4,3)
city.pop = 100;
city.satisfaction = 70;
CM1.sim.tick(city);
const c1tile = CM1.tileAt(city, 5, 3);
check('C1 通水通电通路：active=true 且提供 7 个岗位',
  c1tile.building.active === true && city.jobs === 7 && city.summary.ciN === 1);
check('维护费 = 3 条路×5 + 风电 90 + 水站 90 = 195', approx(city.upkeep, 195), 'upkeep=' + city.upkeep);
/* revRes = pop*90*tax*(0.72+0.28*sat/100)，revBiz = jobs*130*tax */
check('税收口径：住宅税 824.4 + 商业税 91 = revenue 915.4',
  approx(city.revenue, 824.4 + 91) && approx(city.net, 824.4 + 91 - 195),
  'revenue=' + city.revenue + ' net=' + city.net);
check('劳动人口 55、在岗 7、失业率 = 1-7/55',
  approx(city.labor, 55) && city.employed === 7 && approx(city.unemployment, 1 - 7 / 55));
check('无住宅容量时人口按 1.2%/天流出：100 → 98.8', approx(city.pop, 98.8));
/* 满意度目标 = 34 + 水电各 9 分 - 失业 30 分（人口≥40 不打折）= 25.818…，再按 0.014 趋近 */
const satTarget = 34 + 9 + 9 - (1 - 7 / 55) * 30;
check('高失业拉低满意度目标并按天趋近（≈69.381）',
  approx(city.satisfaction, 70 + (satTarget - 70) * 0.014, 1e-9), 'sat=' + city.satisfaction);
check('需求指数：无房 R=1、商业≈0.9175、工业拉满 1',
  approx(city.demandR, 1) && approx(city.demandC, (1 - 7 / 25) * 0.85 + (1 - 7 / 55) * 0.35, 1e-9) && approx(city.demandI, 1),
  [city.demandR, city.demandC, city.demandI].join('/'));
for (let i = 0; i < 360; i++) CM1.sim.tick(city);
saneScalars(city, '微型城市连推一整年');
check('长期高失业下满意度被钳在合法区间且人口不出现负值', city.pop >= 0 && city.satisfaction >= 0);

/* ---------- 3b. 市场需求会随新建建筑即时变化 ---------- */
(function demandResponsive() {
  const CMd = loadCM(1);
  const d = utilCity(CMd);
  d.pop = 100; d.satisfaction = 70;
  CMd.sim.tick(d);
  const baseI = d.demandI, baseC = d.demandC;
  CMd.tileAt(d, 5, 3).building = { kind: 'steel', active: true, idle: 0 };
  CMd.sim.tick(d);
  check('建工厂后工业需求立即下降', d.demandI < baseI * 0.5 && d.demandI < 0.35, 'I ' + baseI + ' -> ' + d.demandI);
  check('建工厂后失业下降、商业需求也随之回落', d.demandC < baseC, 'C ' + baseC + ' -> ' + d.demandC);
  CMd.tileAt(d, 4, 2).building = { kind: 'C1', active: true, idle: 0 };
  CMd.tileAt(d, 2, 4).building = { kind: 'C1', active: true, idle: 0 };
  CMd.tileAt(d, 4, 4).building = { kind: 'C1', active: true, idle: 0 };
  CMd.sim.tick(d);
  check('补建商业后商业需求立即下降', d.demandC < 0.25, 'C=' + d.demandC);

  const CMh = loadCM(1);
  const h = utilCity(CMh);
  CMh.tileAt(h, 5, 3).building = { kind: 'R1', active: true, idle: 0 };
  h.pop = 0; h.satisfaction = 70;
  CMh.sim.recompute(h);
  const cap0 = h.capacity;
  CMh.sim.tick(h);
  const lowR = h.demandR;
  h.pop = cap0; h.satisfaction = 70;
  CMh.sim.tick(h);
  check('住宅空置时需求低、住满后需求高', cap0 > 0 && lowR < 0.3 && h.demandR > 0.6, 'cap=' + cap0 + ' low=' + lowR + ' high=' + h.demandR);
})();

/* ---------- 4. 私营建筑：直接建成即 active，sim 不再生楼/自动升级 ---------- */
const CM0 = loadCM(0);
const dev = utilCity(CM0);
const zt = CM0.tileAt(dev, 4, 2);     // 邻接北路 (3,2)，水电半径内
zt.cleared = true;
zt.building = { kind: 'R1', active: true, idle: 0 };
CM0.sim.tick(dev);
const zb = CM0.tileAt(dev, 4, 2).building;
check('直接建成的 R1 一个 tick 后保留且 active', !!zb && zb.kind === 'R1' && zb.active === true, zb && zb.kind);
check('R1 计入住宅容量 12 户',
  dev.capacity === CM0.RES.R1.cap && dev.summary.resN === 1);
check('空地块不会被 sim 自动盖楼', dev.tiles.filter(function (t) { return t.building && CM0.RES[t.building.kind]; }).length === 1);
for (let i = 0; i < 360; i++) CM0.sim.tick(dev);
check('长期推进后 R1 不会被自动升级或消失', CM0.tileAt(dev, 4, 2).building &&
  CM0.tileAt(dev, 4, 2).building.kind === 'R1');

/* ---------- 5. 荒废：长期不通路的私营建筑 180 天后拆除 ---------- */
const idle = baseState(CM1, 5, 5);
CM1.tileAt(idle, 4, 4).building = { kind: 'R1', active: false };
for (let i = 0; i < 180; i++) CM1.sim.tick(idle);
check('停摆满 180 天仍保留（idle=180，阈值是 >180）',
  CM1.tileAt(idle, 4, 4).building != null && CM1.tileAt(idle, 4, 4).building.idle === 180);
CM1.sim.tick(idle);
check('第 181 天荒废被拆除，building 归零', CM1.tileAt(idle, 4, 4).building === null);
saneScalars(idle, '荒废拆除全过程');

/* ---------- 6. 确定性：同构状态独立推进，逐字段一致 ---------- */
(function determinism() {
  const a = baseState(CM1, 7, 7);
  const b = baseState(CM1, 7, 7);
  for (let i = 0; i < 120; i++) { CM1.sim.tick(a); CM1.sim.tick(b); }
  check('两份同构状态连推 120 天序列化结果完全一致', JSON.stringify(a) === JSON.stringify(b));
})();

if (failures) { console.log('回归失败 ' + failures + ' 项'); process.exit(1); }
console.log('全部通过：sim.tick 财政/人口/满意度/开发/荒废/确定性共 ' + total + ' 项断言均符合预期');