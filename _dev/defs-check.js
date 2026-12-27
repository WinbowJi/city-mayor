/* defs 定义表结构一致性回归：地形/填海/区划/私营建筑/公共设施/服务口径/价格/图层/教程/模式常量。
 * 这些静态表驱动工具栏报价、sim 统计与渲染；此前只有派生函数（startMoney/roadRangeOf/reclaimCost）
 * 在 purefunc 里有断言，表自身的键引用完整性（PUB_GROUPS→PUB、ZONE_LEVELS→RES、svc→SVC 等）无人守护，
 * 改名或漏配会静默变成“工具栏点不出/统计少一项”。本脚本同时加载浏览器壳（js/）与微信小游戏壳
 * （minigame/engine/）两份定义并做双壳同表深度比对，防双壳漂移。
 * 无头运行：node _dev/defs-check.js（无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const ROOT = nodePath.join(__dirname, '..');
const WEB_DIR = process.env.CM_DEFS_WEB_DIR || nodePath.join(ROOT, 'js');
const ENG_DIR = process.env.CM_DEFS_ENG_DIR || nodePath.join(ROOT, 'minigame', 'engine');

/* ---------- 浏览器壳：window.CM + IIFE ---------- */
function loadWeb() {
  const ctx = { window: {}, console: console, Math: Math, Date: Date, JSON: JSON };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['util', 'defs', 'mapgen'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(nodePath.join(WEB_DIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  });
  return ctx.window.CM;
}

/* ---------- 小游戏壳：CommonJS 模块单例（mock cm.js，不碰 platform/env） ---------- */
function loadEngine() {
  const CM = { env: { now: function () { return 0; } }, PLATFORM: 'wx', ui: {} };
  const cmExports = { CM: CM };
  ['util', 'defs', 'mapgen'].forEach(function (f) {
    const sandbox = {
      require: function (p) {
        if (p === './cm.js') return cmExports;
        throw new Error('defs-check 未预期的依赖：' + p);
      },
      module: { exports: {} }, exports: {},
      console: console, Math: Math, Date: Date, JSON: JSON
    };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(nodePath.join(ENG_DIR, f + '.js'), 'utf8'), sandbox, { filename: 'engine/' + f + '.js' });
  });
  return CM;
}

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

const HEX = /^#[0-9a-f]{6}$/;
const isPosInt = function (v) { return typeof v === 'number' && v > 0 && Math.floor(v) === v; };
const nonEmpty = function (v) { return typeof v === 'string' && v.trim().length > 0; };

/* sim.recompute 里 rateUnit 的九项服务口径，SVC 必须与之同集合、同键名 */
const SVC_KEYS = ['water', 'power', 'police', 'fire', 'school', 'health', 'culture', 'park', 'waste'];
const TERRAIN_KEYS = ['grass', 'forest', 'hill', 'beach', 'reclaimed', 'sea'];
const ZONE_KEYS = ['R', 'C', 'I'];
const TUT_KEYS = ['clear', 'road', 'build', 'util', 'jobs', 'layer'];

function runSuite(CM, tag) {
  const p = function (s) { return '[' + tag + '] ' + s; };

  /* ---------- 1. 全局常量 ---------- */
  check(p('日历/瓦片常量与文档口径一致'), CM.DAY_SECONDS === 300 && CM.DAYS_PER_MONTH === 30 &&
    CM.MONTHS_PER_YEAR === 12 && CM.TW === 64 && CM.TH === 32);
  check(p('SPEEDS 为暂停档 0 + 七档二倍递增'), eq(CM.SPEEDS, [0, 1, 2, 4, 8, 16, 32, 64, 128]));
  check(p('MAX_SPEED 不低于最高内置档且为正数'), CM.MAX_SPEED >= CM.SPEEDS[CM.SPEEDS.length - 1] && CM.MAX_SPEED > 0);
  check(p('地图边长上下界为正且下界小于上界'), isPosInt(CM.MAP_MIN) && isPosInt(CM.MAP_MAX) && CM.MAP_MIN < CM.MAP_MAX);

  /* ---------- 2. 地形表 ---------- */
  check(p('TERRAIN 六类地形键齐全且顺序固定'), eq(Object.keys(CM.TERRAIN), TERRAIN_KEYS));
  let terrainShape = true, landFlags = true, seaOnly = true;
  TERRAIN_KEYS.forEach(function (k) {
    const d = CM.TERRAIN[k];
    if (!d || !nonEmpty(d.name) || !nonEmpty(d.desc) || !HEX.test(d.color) ||
        typeof d.clearCost !== 'number' || d.clearCost < 0 || typeof d.land !== 'boolean') terrainShape = false;
    if (k === 'sea') { if (d.land) seaOnly = false; } else if (!d.land) landFlags = false;
  });
  check(p('地形条目字段完整（名称/描述/hex 色/非负开垦费/land 布尔）'), terrainShape);
  check(p('除海洋外五类地形 land 均为 true'), landFlags);
  check(p('海洋是唯一 land=false 的地形'), seaOnly);
  check(p('海洋与填海地开垦费为 0'), CM.TERRAIN.sea.clearCost === 0 && CM.TERRAIN.reclaimed.clearCost === 0);

  /* ---------- 3. 填海造陆报价 ---------- */
  check(p('RECLAIM 底价/步进/封顶深度与 README 价目表一致'),
    CM.RECLAIM.base === 800 && CM.RECLAIM.perDepth === 700 && CM.RECLAIM.maxDepth === 6 && CM.RECLAIM.refund === 0);
  const ladder = [0, 1, 2, 3, 4, 5, 6].map(function (d) { return CM.reclaimCost({ seaDepth: d }); });
  check(p('深度 0→6 报价阶梯 800 起步每格 +700'), eq(ladder, [800, 1500, 2200, 2900, 3600, 4300, 5000]));
  check(p('超过封顶深度仍按 5000 计价'), CM.reclaimCost({ seaDepth: 99 }) === 5000);

  /* ---------- 4. 区划与私营建筑 ---------- */
  check(p('ZONES 含 R/C/I 三类且字段完整'), eq(Object.keys(CM.ZONES), ZONE_KEYS) && ZONE_KEYS.every(function (k) {
    const d = CM.ZONES[k];
    return d.key === k && nonEmpty(d.name) && nonEmpty(d.letter) && nonEmpty(d.desc) && HEX.test(d.color);
  }));
  check(p('ZONE_LEVELS 与区划键一一对应'), eq(Object.keys(CM.ZONE_LEVELS).sort(), ZONE_KEYS.slice().sort()));

  let levelShape = true, resShape = true, resCount = 0;
  const referenced = {};
  ['R', 'C'].forEach(function (z) {
    const ids = CM.ZONE_LEVELS[z];
    if (!ids || ids.length !== 3) { levelShape = false; return; }
    ids.forEach(function (id, i) {
      referenced[id] = true;
      const d = CM.RES[id];
      if (!d || d.key !== id || d.zone !== z || d.level !== i + 1) levelShape = false;
    });
  });
  const indLevels = CM.ZONE_LEVELS.I;
  check(p('ZONE_LEVELS 住宅/商业每区三类且在 RES 中键/区划/等级自洽'), levelShape);
  check(p('ZONE_LEVELS 工业三档指向 IND 工厂'), Array.isArray(indLevels) && indLevels.length === 3 &&
    indLevels.every(function (id) { return CM.IND[id] && CM.IND[id].key === id; }), String(indLevels));

  Object.keys(CM.RES).forEach(function (k) {
    resCount++;
    const d = CM.RES[k];
    if (!d || d.key !== k || !nonEmpty(d.name) || !nonEmpty(d.desc) || !HEX.test(d.color) || !isPosInt(d.h)) resShape = false;
    if (!isPosInt(d.cost)) resShape = false;   // 直接建造依赖正整数造价
    if (d.zone === 'R') {
      if (!isPosInt(d.cap) || d.jobs != null) resShape = false;
    } else {
      if (!isPosInt(d.jobs) || d.cap != null) resShape = false;
    }
    if (d.pol != null) resShape = false;
  });
  check(p('RES 共 6 栋且字段契约正确（正整数 cost/住宅 cap/商业 jobs）'), resShape && resCount === 6, String(resCount));
  check(p('RES 无孤儿：每栋都被 ZONE_LEVELS 引用'), eq(Object.keys(CM.RES).sort(), Object.keys(referenced).sort()));
  check(p('RES 同组造价随档次单调递增'), ['R', 'C'].every(function (z) {
    const ids = CM.ZONE_LEVELS[z];
    return CM.RES[ids[0]].cost < CM.RES[ids[1]].cost && CM.RES[ids[1]].cost < CM.RES[ids[2]].cost;
  }));

  /* ---------- 4b. 产业新表：矿藏/矿井/分类工厂/旅游/贷款 ---------- */
  const oreKeys = Object.keys(CM.ORE || {});
  check(p('ORE 矿藏表含石矿/地下水/煤/铁/铜/石油/金矿且字段完整'), oreKeys.length === 7 &&
    ['stone', 'groundwater', 'coal', 'iron', 'copper', 'oil', 'gold'].every(function (k) { return oreKeys.indexOf(k) >= 0; }) &&
    oreKeys.every(function (k) {
      const d = CM.ORE[k];
      if (!nonEmpty(d.name) || !Array.isArray(d.reserve) || !(d.reserve[0] > 0) || !HEX.test(d.color)) return false;
      if (d.special === 'water') return d.price === 0 && d.buy === 0 && d.rate === 0;
      return d.price > 0 && d.buy >= d.price && d.rate > 0;
    }));
  check(p('MINE 仅一种统一矿井且可建造'), CM.MINE && CM.MINE.mine && CM.MINE.mine.key === 'mine' &&
    isPosInt(CM.MINE.mine.cost) && isPosInt(CM.MINE.mine.jobs) && CM.MINE.mine.svc == null);
  const indKeys = Object.keys(CM.IND || {});
  let indShape = indKeys.length >= 9;
  indKeys.forEach(function (k) {
    const d = CM.IND[k];
    if (!d || d.key !== k || !nonEmpty(d.name) || !HEX.test(d.color) || !isPosInt(d.cost) || !isPosInt(d.jobs)) indShape = false;
    const known = function (g) { return (CM.GOODS && CM.GOODS[g]) || (CM.ORE && CM.ORE[g]); };
    if (d.inputs) {
      Object.keys(d.inputs).forEach(function (g) { if (!known(g)) indShape = false; });
    }
    if (d.outputs) {
      Object.keys(d.outputs).forEach(function (g) { if (!CM.GOODS || !CM.GOODS[g]) indShape = false; });
    }
  });
  check(p('IND 分类工厂表字段完整且原料/产出均能在 GOODS 查到'), indShape, String(indKeys.length));
  const goodsKeys = Object.keys(CM.GOODS || {});
  check(p('GOODS 商品表含矿藏与工业品且价格为正'), goodsKeys.length > 0 && goodsKeys.every(function (k) {
    const g = CM.GOODS[k];
    return nonEmpty(g.name) && g.price > 0;
  }));
  const indGrouped = [];
  (CM.IND_GROUPS || []).forEach(function (g) { g.items.forEach(function (id) { indGrouped.push(id); }); });
  check(p('IND_GROUPS 覆盖全部工厂且无重复'), eq(indGrouped.slice().sort(), indKeys.slice().sort()));
  const tourKeys = Object.keys(CM.TOUR || {});
  check(p('TOUR 旅游建筑字段完整（scenic 为正）'), tourKeys.length >= 4 && tourKeys.every(function (k) {
    const d = CM.TOUR[k];
    return d.key === k && nonEmpty(d.name) && isPosInt(d.cost) && isPosInt(d.scenic) &&
      (d.tcap == null || isPosInt(d.tcap));
  }));
  const tourGrouped = [];
  (CM.TOUR_GROUPS || []).forEach(function (g) { g.items.forEach(function (id) { tourGrouped.push(id); }); });
  check(p('TOUR_GROUPS 覆盖全部旅游建筑且无重复'), eq(tourGrouped.slice().sort(), tourKeys.slice().sort()));
  check(p('LOAN 贷款常量合法'), CM.LOAN && CM.LOAN.periodDays > 0 && CM.LOAN.offerCount > 0 &&
    CM.LOAN.minRate > 0 && CM.LOAN.maxRate >= CM.LOAN.minRate && CM.LOAN.maxLoans > 0);
  check(p('bdef/isPrivate 可解析私营建筑与新分类'), CM.bdef('R1') === CM.RES.R1 && CM.bdef('steel') === CM.IND.steel &&
    CM.bdef('mine') === CM.MINE.mine && CM.bdef('hotel') === CM.TOUR.hotel &&
    CM.isPrivate('R1') === true && CM.isPrivate('steel') === true && CM.isPrivate('wind') === false);

  /* ---------- 5. 公共设施与分组工具栏 ---------- */
  const pubKeys = Object.keys(CM.PUB);
  let pubShape = true;
  pubKeys.forEach(function (k) {
    const d = CM.PUB[k];
    if (!d || d.key !== k || !nonEmpty(d.name) || !nonEmpty(d.desc) || !nonEmpty(d.style) ||
        !HEX.test(d.color) || typeof d.cost !== 'number' || d.cost < 0 ||
        typeof d.upkeep !== 'number' || d.upkeep < 0 || !isPosInt(d.h)) pubShape = false;
  });
  check(p('PUB 条目字段完整（键名自洽/名称描述样式/hex 色/非负费用与维护/正高度）'), pubShape);
  check(p('市政厅零费用零半径且不挂任何服务'),
    CM.PUB.cityhall && CM.PUB.cityhall.cost === 0 && CM.PUB.cityhall.upkeep === 0 &&
    CM.PUB.cityhall.radius === 0 && CM.PUB.cityhall.svc === null);

  let svcRefs = true;
  pubKeys.forEach(function (k) {
    const d = CM.PUB[k];
    if (k === 'cityhall') return;
    if (!isPosInt(d.radius) || CM.SVC[d.svc] == null) svcRefs = false;
  });
  check(p('非市政厅设施半径为正整数且 svc 都能在 SVC 表查到'), svcRefs);

  let groupShape = true;
  const grouped = [];
  const seenGroup = {};
  CM.PUB_GROUPS.forEach(function (g) {
    if (!nonEmpty(g.name) || !Array.isArray(g.items) || g.items.length === 0) groupShape = false;
    g.items.forEach(function (id) {
      if (!CM.PUB[id] || seenGroup[id]) groupShape = false;
      seenGroup[id] = 1;
      grouped.push(id);
    });
  });
  check(p('PUB_GROUPS 五组结构完整、引用存在且无重复'), groupShape && CM.PUB_GROUPS.length === 5);
  const expectGrouped = pubKeys.filter(function (k) { return k !== 'cityhall'; }).sort();
  check(p('工具栏分组恰好覆盖除市政厅外的全部设施'), eq(grouped.sort(), expectGrouped));

  /* ---------- 6. 服务口径与道路延伸 ---------- */
  check(p('SVC 九键与 sim 率单位（rateUnit）口径一致且名称非空'),
    eq(Object.keys(CM.SVC).sort(), SVC_KEYS.slice().sort()) &&
    SVC_KEYS.every(function (k) { return nonEmpty(CM.SVC[k]); }));

  let rangeOk = true;
  pubKeys.forEach(function (k) {
    const d = CM.PUB[k];
    if (d.radius > 0 && CM.roadRangeOf(d) < d.radius) rangeOk = false;
  });
  check(p('所有有半径设施的道路延伸不小于自身半径'), rangeOk);
  check(p('美术馆 roadRange 显式覆写为 10'), CM.roadRangeOf(CM.PUB.gallery) === 10);

  /* ---------- 7. 价格/图层/教程/模式 ---------- */
  check(p('COST 道路/区划/维护为正，加急系数 >1，退款率落在 (0,1)'),
    CM.COST.road > 0 && CM.COST.zone > 0 && CM.COST.roadUpkeep > 0 &&
    CM.COST.clearSurcharge > 1 && CM.COST.refund > 0 && CM.COST.refund < 1);

  const layerKeys = CM.LAYERS.map(function (d) { return d.key; });
  check(p('LAYERS 首项为 none、键唯一且含四大数据图层'),
    layerKeys[0] === 'none' && new Set(layerKeys).size === layerKeys.length &&
    ['service', 'pollution', 'value', 'road'].every(function (k) { return layerKeys.indexOf(k) >= 0; }) &&
    CM.LAYERS.every(function (d) { return nonEmpty(d.key) && nonEmpty(d.name); }));

  const tutKeys = CM.TUTORIAL.map(function (d) { return d.key; });
  check(p('TUTORIAL 六步键序固定、键唯一且文案非空'),
    eq(tutKeys, TUT_KEYS) && new Set(tutKeys).size === 6 &&
    CM.TUTORIAL.every(function (d) { return nonEmpty(d.text); }));

  check(p('MODE 双模式齐全：经营零启动金（运行时按面积派生）、沙盒巨额资金'),
    CM.MODE.manage && CM.MODE.sandbox && CM.MODE.manage.money === 0 &&
    CM.MODE.sandbox.money >= 100000000 && nonEmpty(CM.MODE.manage.desc) && nonEmpty(CM.MODE.sandbox.desc));
  const m1 = CM.startMoney(25, 25), m2 = CM.startMoney(31, 31), m3 = CM.startMoney(45, 45);
  check(p('startMoney 随面积单调递增且恒为正'), m1 > 0 && m1 < m2 && m2 < m3, [m1, m2, m3].join(' < '));
}

const webCM = loadWeb();
const miniCM = loadEngine();
runSuite(webCM, '浏览器壳');
runSuite(miniCM, '小游戏壳');

/* ---------- 8. 双壳同表：定义体必须深度等价（仅外层包装允许不同） ---------- */
const TABLES = ['TW', 'TH', 'DAY_SECONDS', 'DAYS_PER_MONTH', 'MONTHS_PER_YEAR', 'SPEEDS', 'MAX_SPEED',
  'MAP_MIN', 'MAP_MAX', 'TERRAIN', 'RECLAIM', 'ZONES', 'RES', 'ZONE_LEVELS', 'PUB', 'PUB_GROUPS',
  'SVC', 'COST', 'LAYERS', 'TUTORIAL', 'MODE'];
const drift = [];
TABLES.forEach(function (k) {
  if (JSON.stringify(webCM[k]) !== JSON.stringify(miniCM[k])) drift.push(k);
});
check('双壳定义表深度一致（' + TABLES.length + ' 项常量/表无漂移）', drift.length === 0, drift.join(', '));

console.log(failures === 0
  ? '全部通过：defs 定义表结构一致性与双壳同表共 ' + total + ' 项断言均符合预期'
  : '存在 ' + failures + ' 项失败（共 ' + total + ' 项断言）');
process.exit(failures === 0 ? 0 : 1);