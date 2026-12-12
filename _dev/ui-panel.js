/* 界面面板无头回归：U.refresh 驱动的顶栏芯片（CHIPS）、侧栏（buildSide）、
 * 信息面板（buildInfo）HTML/文本契约。ui.js 是浏览器壳独有模块（两个微信壳均无 ui.js），
 * 历史上只有 Chrome 级测试间接覆盖；本测试用极简 DOM 桩在纯 Node vm 内直接驱动，
 * 守护中文文案、阈值 class 分支与地块面板的海洋/裸地/道路/区划/建筑/填海分支，防文案漂移。
 * 无头运行：node _dev/ui-panel.js（加载 util/defs/mapgen/sim/ui，无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const ctx = { window: {}, console, Math, Date, JSON, isFinite, isNaN, Number, String, Array, Object, parseInt, parseFloat };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim', 'ui'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;
const U = CM.ui;

/* ---------- 极简 DOM 桩：只实现 refresh 链路用到的接口，并计数 innerHTML/textContent 写入 ---------- */
function fakeEl() {
  const el = {
    _html: '', _text: '', style: {},
    writes: 0, textWrites: 0,
    added: [], removed: [],
    classList: {
      add: function (c) { el.added.push(c); },
      remove: function (c) { el.removed.push(c); },
      toggle: function () { }
    },
    addEventListener: function () { },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; }
  };
  Object.defineProperty(el, 'innerHTML', {
    get: function () { return el._html; },
    set: function (v) { el._html = String(v); el.writes++; }
  });
  Object.defineProperty(el, 'textContent', {
    get: function () { return el._text; },
    set: function (v) { el._text = String(v); el.textWrites++; }
  });
  return el;
}
const els = { chips: fakeEl(), date: fakeEl(), clock: fakeEl(), bar: fakeEl(), side: fakeEl(), info: fakeEl(), toasts: fakeEl() };
U.els = els;

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function count(s, sub) { return s.split(sub).length - 1; }
function chip(html, label) {
  const parts = html.split('<div class="chip');
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].indexOf('class="k">' + label + '</span>') >= 0) return '<div class="chip' + parts[i];
  }
  return null;
}

/* ---------- 构造与 game.js newState 同构的状态（不加载 game.js，避免 DOM/存储依赖） ---------- */
function freshState(mode, seed) {
  const map = CM.mapgen(seed);
  const sandbox = mode === 'sandbox';
  const st = {
    v: 4, mode: mode, seed: map.seed, W: map.W, H: map.H, hall: map.hall, tiles: map.tiles,
    day: 1, tOfDay: 0.28, speed: 1, paused: false, bgRun: false,
    money: sandbox ? CM.MODE.sandbox.money : CM.startMoney(map.W, map.H),
    pop: 0, capacity: 0, jobs: 0, employed: 0, labor: 0, unemployment: 0,
    satisfaction: 58, pollution: 0, green: 0, taxRate: 0.1,
    revenue: 0, upkeep: 0, net: 0, demandR: 0.6, demandC: 0.4, demandI: 0.3,
    selected: null, hover: null, tool: 'select', overlay: 'none',
    tut: { step: 0, cleared: 0, sawLayer: false }, tutDone: false,
    summary: { cap: 0, jobs: 0, svcRates: {}, polSources: 0, trees: 0, parks: 0, sea: 0, roads: 0, land: map.W * map.H, reclaimed: 0, coastLand: 0 }
  };
  CM.sim.recompute(st);
  return st;
}
function selectInfo(st, t) { st.selected = t; U.refresh(st); return els.info.innerHTML; }
function findTile(st, pred) { return st.tiles.find(pred); }

/* ---------- 0. 入口与空守卫 ---------- */
check('CM.ui 暴露 refresh', typeof U.refresh === 'function');
let nullOk = true;
try { U.refresh(null); } catch (e) { nullOk = false; }
check('refresh(null) 静默返回不抛异常', nullOk);

/* ---------- 1. 顶栏芯片 CHIPS：七芯片标签、千分位、三档阈值配色 ---------- */
const st = freshState('manage', '20261115');
st.money = 12345; st.pop = 12345;
U.refresh(st);
let chips = els.chips.innerHTML;
check('顶栏恰好 7 个芯片', count(chips, '<div class="chip') === 7, '实际 ' + count(chips, '<div class="chip'));
['金库', '人口', '岗位', '就业率', '满意度', '污染', '绿地'].forEach(function (lab) {
  check('芯片标签存在：' + lab, !!chip(chips, lab));
});
check('人口千分位格式化', chip(chips, '人口').indexOf('12,345') >= 0);
check('金库金额带 ¥ 符号', chip(chips, '金库').indexOf('¥12,345') >= 0);
check('金库为正时无 bad class', chip(chips, '金库').indexOf('bad') < 0);
st.money = -500; U.refresh(st);
chips = els.chips.innerHTML;
check('金库为负时芯片挂 bad class', chip(chips, '金库').indexOf('bad') >= 0);

st.unemployment = 0.05; U.refresh(st);
check('就业率 95% 挂 good', chip(els.chips.innerHTML, '就业率').indexOf('good') >= 0);
st.unemployment = 0.4; U.refresh(st);
check('就业率 60% 挂 bad', chip(els.chips.innerHTML, '就业率').indexOf('bad') >= 0);
st.unemployment = 0.2; U.refresh(st);
check('就业率 80% 挂 warn', chip(els.chips.innerHTML, '就业率').indexOf('warn') >= 0);
check('就业率百分比文案 80%', chip(els.chips.innerHTML, '就业率').indexOf('80%') >= 0);

st.satisfaction = 70; U.refresh(st);
check('满意度 70 挂 good', chip(els.chips.innerHTML, '满意度').indexOf('good') >= 0);
st.satisfaction = 30; U.refresh(st);
check('满意度 30 挂 bad', chip(els.chips.innerHTML, '满意度').indexOf('bad') >= 0);
st.satisfaction = 50; U.refresh(st);
check('满意度 50 挂 warn', chip(els.chips.innerHTML, '满意度').indexOf('warn') >= 0);

st.pollution = 0; U.refresh(st);
check('污染 0 挂 good', chip(els.chips.innerHTML, '污染').indexOf('good') >= 0);
st.pollution = 40; U.refresh(st);
check('污染 40 挂 warn', chip(els.chips.innerHTML, '污染').indexOf('warn') >= 0);
st.pollution = 60; U.refresh(st);
check('污染 60 挂 bad', chip(els.chips.innerHTML, '污染').indexOf('bad') >= 0);
check('绿地芯片恒挂 good', chip(els.chips.innerHTML, '绿地').indexOf('good') >= 0);

/* ---------- 2. 日期 / 时钟 / 昼夜条 ---------- */
st.day = 1; st.tOfDay = 0.5; U.refresh(st);
check('第 1 天日期文案', els.date.textContent === '第 1 年 1 月 1 日', els.date.textContent);
check('tOfDay=0.5 时钟为 12:00', els.clock.textContent === '12:00', els.clock.textContent);
check('昼夜条宽度为百分比', /^\d+\.\d%$/.test(els.bar.style.width), els.bar.style.width);
st.day = 360; U.refresh(st);
check('第 360 天落在第 1 年 12 月 30 日', els.date.textContent === '第 1 年 12 月 30 日', els.date.textContent);
st.day = 361; U.refresh(st);
check('第 361 天跨年到第 2 年 1 月 1 日', els.date.textContent === '第 2 年 1 月 1 日', els.date.textContent);
st.tOfDay = 0; U.refresh(st);
check('tOfDay=0 时钟为 00:00', els.clock.textContent === '00:00', els.clock.textContent);

/* ---------- 3. 侧栏 buildSide：四卡片、SVC 九行、净额配色、引导卡显隐 ---------- */
const st2 = freshState('manage', '8888');
st2.net = 1234.5; st2.tutDone = false; st2.tut.step = 0;
U.refresh(st2);
let side = els.side.innerHTML;
['城市概况', '市场需求', '财政', '服务覆盖'].forEach(function (h) {
  check('侧栏卡片标题：' + h, side.indexOf(h) >= 0);
});
check('引导未完成时显示开局引导卡与步数', side.indexOf('开局引导') >= 0 && side.indexOf('1/' + CM.TUTORIAL.length) >= 0);
['满意度', '失业率', '污染', '绿地率'].forEach(function (m) {
  check('概况仪表：' + m, side.indexOf(m) >= 0);
});
Object.keys(CM.SVC).forEach(function (k) {
  check('服务覆盖行：' + CM.SVC[k], side.indexOf(CM.SVC[k]) >= 0);
});
let netRow = side.slice(side.indexOf('月净额'), side.indexOf('月净额') + 120);
check('正净额挂 up 且带 + 号', netRow.indexOf('class="up"') >= 0 && netRow.indexOf('+') >= 0, netRow);
st2.net = -999; U.refresh(st2);
side = els.side.innerHTML;
netRow = side.slice(side.indexOf('月净额'), side.indexOf('月净额') + 120);
check('负净额挂 down 且无 + 号', netRow.indexOf('class="down"') >= 0 && netRow.indexOf('+') < 0, netRow);
st2.tutDone = true; U.refresh(st2);
check('引导完成后引导卡消失', els.side.innerHTML.indexOf('开局引导') < 0);

/* ---------- 4. 信息面板显隐 ---------- */
const st3 = freshState('manage', '20261115');
U.refresh(st3);  /* 初始无选中：lastInfo 为空，面板保持隐藏态 */
const grass = findTile(st3, function (t) { return t.terrain === 'grass' && !t.cleared && !t.building; });
let html = selectInfo(st3, grass);
check('选中地块后信息面板有内容并解除隐藏', html.length > 0 && els.info.removed.indexOf('hidden') >= 0);
st3.selected = null; U.refresh(st3);
check('取消选中后面板清空并重新隐藏', els.info.innerHTML === '' && els.info.added.indexOf('hidden') >= 0);

/* ---------- 5. buildInfo 地块分支 ---------- */
/* 5a. 海洋：远海不可填 / 临海可填 */
const farSea = findTile(st3, function (t) { return t.terrain === 'sea' && !CM.landNeighbor(st3, t); });
html = selectInfo(st3, farSea);
check('远海面板标题为海洋', html.indexOf('海洋') >= 0);
check('远海显示不可建设徽章', html.indexOf('不可建设') >= 0);
check('远海提示不临陆地无法填海', html.indexOf('不临陆地，无法填海') >= 0);
check('海洋面板显示离岸深度', html.indexOf('离岸深度') >= 0 && html.indexOf('格') >= 0);
const nearSea = findTile(st3, function (t) { return t.terrain === 'sea' && CM.landNeighbor(st3, t); });
html = selectInfo(st3, nearSea);
check('临海地块出现可用填海造陆徽章', html.indexOf('可用填海造陆') >= 0);
check('临海深度 0 报价 ¥800', nearSea.seaDepth === 0 && html.indexOf('填海造价') >= 0 && html.indexOf(CM.money(CM.reclaimCost(nearSea))) >= 0);
check('海洋面板带坐标', html.indexOf('(' + nearSea.x + ', ' + nearSea.y + ')') >= 0);

/* 5b. 未开垦草地 / 临海徽章 */
const rawGrass = findTile(st3, function (t) { return t.terrain === 'grass' && !t.cleared && !t.building && !t.coast; });
html = selectInfo(st3, rawGrass);
check('未开垦草地标题含地形名与未开垦', html.indexOf(CM.TERRAIN.grass.name) >= 0 && html.indexOf('未开垦') >= 0);
check('未开垦徽章与开垦费 ¥220', html.indexOf('尚未开垦') >= 0 && html.indexOf('开垦费 ' + CM.money(CM.TERRAIN.grass.clearCost)) >= 0);
check('裸地无拆除按钮', html.indexOf('data-act="demolish"') < 0);
const coastLand = findTile(st3, function (t) { return t.coast && t.terrain !== 'sea'; });
coastLand.cleared = false; coastLand.building = null; coastLand.road = false; coastLand.zone = null;
html = selectInfo(st3, coastLand);
check('临海未开垦地显示临海徽章', html.indexOf('临海') >= 0);

/* 5c. 已开垦空地 */
const cleared = findTile(st3, function (t) { return t.terrain === 'grass' && !t.building && t !== rawGrass && t !== coastLand; });
cleared.cleared = true; cleared.road = false; cleared.zone = null;
html = selectInfo(st3, cleared);
check('已开垦空地标题含已开垦且无尚未开垦徽章', html.indexOf('已开垦') >= 0 && html.indexOf('尚未开垦') < 0);

/* 5d. 填海地双徽章（验完恢复地形） */
const rec = findTile(st3, function (t) { return t.terrain === 'grass' && t !== cleared; });
rec.terrain = 'reclaimed'; rec.reclaimed = true; rec.cleared = true; rec.building = null; rec.road = false; rec.zone = null;
html = selectInfo(st3, rec);
check('填海空地双徽章', html.indexOf('新填陆地') >= 0 && html.indexOf('可直接建设') >= 0);
rec.terrain = 'grass'; rec.reclaimed = false;

/* 5e. 道路连通 / 未连通 */
const hallN = CM.tileAt(st3, st3.hall.x, st3.hall.y + 1);
hallN.cleared = true; hallN.road = true; hallN.zone = null; hallN.building = null;
CM.sim.recompute(st3);
html = selectInfo(st3, hallN);
check('市政厅旁道路显示已连通', html.indexOf('道路') >= 0 && html.indexOf('已连通市政厅') >= 0);
const farRoad = st3.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.building; })
  .sort(function (a, b) {
    const da = Math.abs(a.x - st3.hall.x) + Math.abs(a.y - st3.hall.y);
    const db = Math.abs(b.x - st3.hall.x) + Math.abs(b.y - st3.hall.y);
    return db - da;
  })[0];
farRoad.cleared = true; farRoad.road = true; farRoad.zone = null; farRoad.building = null;
CM.sim.recompute(st3);
html = selectInfo(st3, farRoad);
check('孤岛远路显示未连通', html.indexOf('未连通市政厅') >= 0);
check('道路面板带拆除按钮', html.indexOf('data-act="demolish"') >= 0);

/* 5f. 已开垦空地：显示地形与开垦状态，无拆除按钮 */
const emptyT = findTile(st3, function (t) { return t.terrain === 'grass' && !t.building && !t.road && !t.zone; });
emptyT.cleared = true; emptyT.zone = null; emptyT.building = null;
html = selectInfo(st3, emptyT);
check('已开垦空地标题含地形与已开垦', html.indexOf(CM.TERRAIN.grass.name) >= 0 && html.indexOf('已开垦') >= 0);
check('空地面板无拆除按钮', html.indexOf('data-act="demolish"') < 0);

/* 5g. 私营建筑：停摆三原因 / 运转 / 等级 / 容量 / SVC 九徽章 / 拆除 */
const bT = findTile(st3, function (t) { return t.terrain === 'grass' && !t.building && !t.road && !t.zone; });
bT.cleared = true; bT.zone = null; bT.building = { kind: 'R1', active: false, idle: 0 };
bT.access = false; bT.cov = {};
html = selectInfo(st3, bT);
check('停摆建筑副标题', html.indexOf('停摆') >= 0);
check('无道路接入停摆原因', html.indexOf('没有道路接入') >= 0);
bT.access = true; bT.cov = { water: true };
html = selectInfo(st3, bT);
check('缺电停摆原因', html.indexOf('缺电') >= 0);
bT.access = true; bT.cov = { power: true };
html = selectInfo(st3, bT);
check('缺水停摆原因', html.indexOf('缺水') >= 0);
bT.access = true; bT.cov = { water: true, power: true }; bT.building.active = true;
html = selectInfo(st3, bT);
check('运转中建筑副标题与等级', html.indexOf('运转中') >= 0 && html.indexOf(CM.RES.R1.name) >= 0 && html.indexOf(CM.RES.R1.level + ' 级') >= 0);
check('住宅楼容量行 12 户', html.indexOf('12 户') >= 0);
check('建筑面板九枚 SVC 徽章', count(html, '<span class="badge') === 9, '实际 ' + count(html, '<span class="badge'));
check('供水覆盖徽章为 on', /badge on">供水</.test(html));
check('建筑带拆除按钮', html.indexOf('data-act="demolish"') >= 0);
check('面板含局部污染与地价行', html.indexOf('局部污染') >= 0 && html.indexOf('地价') >= 0);

/* 5h. 公共设施无等级后缀 */
const pT = findTile(st3, function (t) { return t.terrain === 'grass' && !t.building && !t.road && !t.zone && t !== bT; });
pT.cleared = true; pT.zone = null; pT.building = { kind: 'wind', active: true, idle: 0 };
pT.access = true; pT.cov = { power: true };
html = selectInfo(st3, pT);
check('公共设施标题无等级后缀', html.indexOf(CM.PUB.wind.name) >= 0 && html.indexOf(CM.PUB.wind.name + ' · ') < 0);
check('风机造价行', html.indexOf(CM.money(CM.PUB.wind.cost)) >= 0);

/* ---------- 6. 渲染缓存守卫：同态不重写 innerHTML，变化后才重写 ---------- */
const st4 = freshState('sandbox', '42');
U.refresh(st4);
const w1 = { chips: els.chips.writes, side: els.side.writes, date: els.date.textWrites };
U.refresh(st4);
check('同态二次刷新不重写 chips/side/date', els.chips.writes === w1.chips && els.side.writes === w1.side && els.date.textWrites === w1.date);
st4.money += 9999;
U.refresh(st4);
check('状态变化后 chips 重写', els.chips.writes > w1.chips);
const grass4 = findTile(st4, function (t) { return t.terrain === 'grass' && !t.building; });
st4.selected = grass4; U.refresh(st4);
const iw1 = els.info.writes;
U.refresh(st4);
check('同一选中格二次刷新不重写信息面板', els.info.writes === iw1);

/* ---------- 汇总 ---------- */
console.log('\n共 ' + total + ' 项断言，失败 ' + failures + ' 项');
if (failures) process.exit(1);
console.log('全部通过 ✓');