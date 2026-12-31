/* 新玩法无头回归：任意字符种子（<=32）/ 大地图 / 盲建矿井 / 分类工厂与外购 / 旅游区 / 市政贷款。
 * 与 line-drag 相同，直接加载小游戏壳构建产物（与网页引擎同源）。
 * 无头运行：node _dev/new-gameplay.js（无需浏览器），失败时退出码 1。 */
const path = require('path');

const store = new Map();
function makeCtx() {
  return new Proxy({}, {
    get: function (t, p) {
      if (p === 'measureText') return function () { return { width: 10 }; };
      if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern')
        return function () { return { addColorStop: function () {} }; };
      return typeof p === 'string' ? function () {} : undefined;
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
    return { width: 0, height: 0, style: {}, getContext: function () { return makeCtx(); }, addEventListener: function () {} };
  }
};

const MG = path.join(__dirname, '..', 'minigame');
const { CM } = require(path.join(MG, 'engine', 'cm.js'));
['util', 'defs', 'mapgen', 'sim', 'render', 'game'].forEach(function (f) {
  require(path.join(MG, 'engine', f + '.js'));
});
CM.renderer = {
  bind: function () {}, markTerrain: function () {}, centerOnTile: function () {},
  canvas: { classList: { toggle: function () {} } }
};

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}

/* ---------- 1. 种子：任意字符、最多 32 个、数字种子兼容、留空随机 ---------- */
check('normalizeSeed 去除首尾空白', CM.normalizeSeed('  abc  ') === 'abc');
check('normalizeSeed 截断到 32 字符（按码点）', Array.from(CM.normalizeSeed('城'.repeat(40))).length === 32);
check('normalizeSeed 空值/空白返回空串', CM.normalizeSeed('   ') === '' && CM.normalizeSeed(null) === '');
check('纯数字种子沿用旧整数解析', CM.seedToNum('8888') === 8888);
check('任意字符种子哈希为 32 位正整数', CM.seedToNum('我的城市 #1') > 0 && CM.seedToNum('abc') !== CM.seedToNum('abd'));
check('randomSeed 生成 8 位非空种子', /^[a-z0-9]{8}$/.test(CM.randomSeed()));

const m1 = CM.mapgen('中文种子');
const m2 = CM.mapgen('中文种子');
const m3 = CM.mapgen('中文种子!');
check('任意字符种子可生成且同种子确定', m1.tiles.length === m2.tiles.length && JSON.stringify(m1.tiles) === JSON.stringify(m2.tiles));
check('不同字符串种子生成不同地图', JSON.stringify(m1.tiles) !== JSON.stringify(m3.tiles));
check('mapgen 写回规范化后的 seed', m1.seed === '中文种子' && CM.mapgen('  8888  ').seed === '8888');
check('超长种子按 32 字符生成', Array.from(CM.mapgen('a'.repeat(50)).seed).length === 32);
const e1 = CM.mapgen(''), e2 = CM.mapgen('');
check('留空种子自动随机且不固定', e1.seed.length > 0 && e1.seed.length <= 32 && e1.seed !== '20261115' && e1.seed !== e2.seed);

/* ---------- 2. 世界放大：岛半径与陆地面积同步变大 ---------- */
let minLand = Infinity, sumLand = 0, minW = Infinity;
for (let i = 0; i < 40; i++) {
  const m = CM.mapgen('size' + i);
  let land = 0;
  for (let k = 0; k < m.tiles.length; k++) if (m.tiles[k].terrain !== 'sea') land++;
  minLand = Math.min(minLand, land);
  sumLand += land;
  minW = Math.min(minW, m.W);
}
const avgLand = Math.round(sumLand / 40);
check('每个种子陆地都足够大（>=400 格）', minLand >= 400, 'min=' + minLand);
check('平均陆地面积明显放大（>=700 格）', avgLand >= 700, 'avg=' + avgLand);
check('地图边长随岛放大（>=33）', minW >= 33, 'minW=' + minW);

/* ---------- 3. 矿井：任意陆地都有隐藏矿藏，建好才知道种类，储量始终未知 ---------- */
const G = CM.game;
G.start('sandbox', '20261115');
let st = G.state;
const landTiles = st.tiles.filter(function (t) { return t.terrain !== 'sea'; });
check('开局陆地格均未揭示矿藏', landTiles.every(function (t) { return t.deposit === null; }));
const depTypes = {};
let depOk = true, multi2 = 0, multi3 = 0, all7 = 0;
landTiles.forEach(function (t) {
  const d = CM.mineDeposit(st, t);
  CM.normalizeDeposit(d);
  const types = Object.keys(d.ores);
  if (types.length < 1 || types.length > 7) depOk = false;
  types.forEach(function (k) {
    const od = CM.ORE[k];
    if (!od || !(d.ores[k] > 0) || d.ores[k] > od.reserve[1]) depOk = false;
    depTypes[k] = (depTypes[k] || 0) + 1;
  });
  if (types.length >= 2) multi2++;
  if (types.length >= 3) multi3++;
  if (types.length === 7) all7++;
});
check('任意陆地地块生成 1～7 种合法矿脉', depOk);
check('矿脉全随机：常见 3～5 种且存在七种全有', multi2 > 0 && multi3 > 0 && all7 > 0, 'multi2=' + multi2 + ' multi3=' + multi3 + ' all7=' + all7);
check('矿种分布覆盖全部七种', Object.keys(CM.ORE).every(function (k) { return depTypes[k] > 0; }), JSON.stringify(depTypes));
const dA = CM.mineDeposit(st, landTiles[0]);
const dB = CM.mineDeposit(st, landTiles[0]);
check('同一地块矿藏确定不变', JSON.stringify(dA) === JSON.stringify(dB));
check('多矿种中的地下水仍可作供水源', CM.depositTypes({ ores: { groundwater: 100, iron: 50 } }).indexOf('groundwater') >= 0);
const legacyTile = landTiles[0];
legacyTile.deposit = { type: 'stone', reserve: 50 };
CM.ensureDeposit(st, legacyTile);
check('旧版单矿种矿藏载入后按新规则重抽为多矿种', legacyTile.deposit.v === 2 && Object.keys(legacyTile.deposit.ores).length >= 2, JSON.stringify(legacyTile.deposit));
const singleNew = landTiles[1];
singleNew.deposit = { v: 2, ores: { iron: 30 } };
CM.ensureDeposit(st, singleNew);
check('新规则下单矿种矿藏不会被反复重抽', singleNew.deposit.ores.iron === 30 && Object.keys(singleNew.deposit.ores).length === 1);

const freeLand = landTiles.filter(function (t) { return !t.building && !t.road; });
const mineTile = freeLand[0];
check('未开荒陆地不能直接建矿井', G.applyTool(mineTile, 'mine') === false && !mineTile.building);
check('开荒后可盲建矿井', G.applyTool(mineTile, 'clear') === true && G.applyTool(mineTile, 'mine') === true && mineTile.building.kind === 'mine');
check('建好矿井后才知道矿种，储量写入地下', mineTile.deposit && CM.depositTypes(mineTile.deposit).length >= 1 && Object.keys(mineTile.deposit.ores).every(function (k) { return mineTile.deposit.ores[k] > 0; }));
const info = CM.game.buildInfo ? CM.game.buildInfo(mineTile) : null;
check('地块信息不显示具体储量', !info || Object.keys(mineTile.deposit.ores).every(function (k) { return String(info).indexOf(String(Math.floor(mineTile.deposit.ores[k]))) < 0; }));

/* ---------- 4. 分类工厂：原料不足按市价外购，物流仓库 4 格内 9 折 ---------- */
st = G.state;
const near = st.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.building && !t.road && Math.abs(t.x - mineTile.x) + Math.abs(t.y - mineTile.y) <= 4; });
const factoryTile = near[0];
const whTile = st.tiles.filter(function (t) {
  return t !== factoryTile && t.terrain !== 'sea' && !t.building && !t.road &&
    Math.abs(t.x - factoryTile.x) + Math.abs(t.y - factoryTile.y) <= 4;
})[0];
G.applyTool(factoryTile, 'clear');
G.applyTool(whTile, 'clear');
check('炼钢厂可建在开荒陆地', G.applyTool(factoryTile, 'steel') === true && factoryTile.building.kind === 'steel');
check('物流仓库可建', G.applyTool(whTile, 'warehouse') === true && whTile.building.kind === 'warehouse');
const foodTile = st.tiles.filter(function (t) {
  return t !== factoryTile && t !== whTile && t !== mineTile && t.terrain !== 'sea' && !t.building && !t.road &&
    Math.abs(t.x - factoryTile.x) + Math.abs(t.y - factoryTile.y) <= 4;
})[0];
G.applyTool(foodTile, 'clear');
check('食品厂可建', G.applyTool(foodTile, 'food') === true && foodTile.building.kind === 'food');
const farmTile = st.tiles.filter(function (t) {
  return t !== factoryTile && t !== whTile && t !== mineTile && t !== foodTile && t.terrain !== 'sea' && !t.building && !t.road;
})[0];
G.applyTool(farmTile, 'clear');
check('农场可建', G.applyTool(farmTile, 'farm') === true && farmTile.building.kind === 'farm');
mineTile.deposit = { ores: { iron: 100, coal: 100 } };
CM.sim.recompute(st);
/* 无头局没有铺路通电，直接把三座建筑置为运营中，专测生产结算 */
mineTile.building.active = true;
factoryTile.building.active = true;
whTile.building.active = true;
foodTile.building.active = true;
farmTile.building.active = true;
const stA = JSON.parse(JSON.stringify(st));
const stB = JSON.parse(JSON.stringify(st));
stB.tiles[whTile.y * stB.W + whTile.x].building.active = false;
CM.sim.production(stA);
CM.sim.production(stB);
check('同一矿井同时开采多种矿', stA.dailyMined.iron > 0 && stA.dailyMined.coal > 0, JSON.stringify(stA.dailyMined));
check('炼钢厂产出钢材', stA.dailyMade.steel > 0, JSON.stringify(stA.dailyMade));
check('农场产出粮食与棉花且有 ±10% 确定性波动', stA.dailyMade.grain >= 0.9 && stA.dailyMade.grain <= 1.1 && Math.abs(stA.dailyMade.grain - stA.dailyMade.cotton) < 1e-9 && Math.abs(stA.dailyMade.grain - stB.dailyMade.grain) < 1e-9, JSON.stringify(stA.dailyMade));
check('食品厂优先用本地粮食产出食品', stA.dailyMade.food > 0 && stA.tradeCost > 0, JSON.stringify(stA.dailyMade) + ' cost=' + stA.tradeCost);
check('食品厂/纺织厂造价维护与产出平衡', CM.IND.food.outputs.food === 0.8 && CM.IND.textile.outputs.textile === 0.8 && CM.IND.food.cost === 9000 && CM.IND.textile.cost === 10000 && CM.IND.food.upkeep === 140 && CM.IND.textile.upkeep === 160 && CM.IND.food.inputs.grain === 1 && CM.IND.textile.inputs.cotton === 1 && CM.GOODS.grain.buy === 80 && CM.GOODS.cotton.buy === 90);
check('原料不足按市价外购并计入成本', stA.tradeCost > 0, 'cost=' + stA.tradeCost);
check('外购成本高于有仓库（9 折）', stA.tradeCost < stB.tradeCost, stA.tradeCost + ' < ' + stB.tradeCost);
check('贸易净额 = 收入 - 成本，月化为 ×30', stA.tradeNet === stA.tradeRevenue - stA.tradeCost && stA.tradeIncome === stA.tradeNet * 30);
stA.tiles[mineTile.y * stA.W + mineTile.x].deposit.ores.iron = 0;
stA.tiles[mineTile.y * stA.W + mineTile.x].deposit.ores.coal = 0;
CM.sim.production(stA);
check('所有矿脉枯竭后不再开采', !stA.dailyMined.iron && !stA.dailyMined.coal && !CM.depositAlive(stA.tiles[mineTile.y * stA.W + mineTile.x].deposit), JSON.stringify(stA.dailyMined));
const deadDep = stA.tiles[mineTile.y * stA.W + mineTile.x].deposit;
check('矿藏明细标出已枯竭矿种', CM.depositInfo(deadDep).length === 2 && CM.depositInfo(deadDep).every(function (x) { return x.exhausted; }));
const mixed = CM.depositInfo({ ores: { iron: 50, coal: 0 } });
check('部分枯竭时明细同时区分剩余与枯竭矿种', mixed.length === 2 &&
  mixed.filter(function (x) { return !x.exhausted; }).map(function (x) { return x.key; }).join() === 'iron' &&
  mixed.filter(function (x) { return x.exhausted; }).map(function (x) { return x.key; }).join() === 'coal' &&
  CM.depositTypes({ ores: { iron: 50, coal: 0 } }).join() === 'iron');

/* ---------- 5. 旅游区：先划旅游区，再建旅游建筑，按景观分与接待容量产生收入 ---------- */
st = G.state;
const freeCoast = st.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.building && !t.road && !t.tzone; });
const tzCoast = freeCoast.filter(function (t) { return t.coast; });
const inland = freeCoast.filter(function (t) { return !t.coast; });
check('旅游区可免费划在陆地上', G.applyTool(tzCoast[0], 'tzone') === true && tzCoast[0].tzone === true);
G.applyTool(inland[0], 'clear');
check('旅游建筑不能建在旅游区外', G.applyTool(inland[0], 'hotel') === false && !inland[0].building);
check('临海旅游建筑要求临海地块', G.applyTool(inland[0], 'tzone') === true && G.applyTool(inland[0], 'beach') === false);
G.applyTool(tzCoast[0], 'clear');
check('旅游区内可建度假酒店', G.applyTool(tzCoast[0], 'hotel') === true && tzCoast[0].building.kind === 'hotel');
const tz2 = freeCoast.filter(function (t) { return t.coast && !t.building && !t.tzone; })[0];
G.applyTool(tz2, 'tzone');
G.applyTool(tz2, 'clear');
check('旅游区内可建观景台', G.applyTool(tz2, 'lookout') === true && tz2.building.kind === 'lookout');
check('拆除旅游区会清掉标记', (function () {
  const tz = freeCoast.filter(function (t) { return t.tzone && !t.building; })[0];
  if (!tz) return true;
  return G.applyTool(tz, 'demolish') === true && tz.tzone === false;
})());
/* 用演示开局里已有水电道路的运营中地块改造成酒店，验证景观分→游客→收入 */
G.demo({ seed: '20261115', days: 2 });
st = G.state;
const activeTile = st.tiles.filter(function (t) { return t.building && t.building.active && CM.isPrivate(t.building.kind) && t.building.kind !== 'mine'; })[0];
check('演示城市存在运营中地块', !!activeTile);
activeTile.tzone = true;
activeTile.building = { kind: 'hotel', active: true, idle: 0 };
const extraTz = st.tiles.filter(function (t) { return t.terrain !== 'sea' && t.tzone === false && !t.building; }).slice(0, 3);
extraTz.forEach(function (t) { t.tzone = true; });
CM.sim.recompute(st);
check('旅游区与旅游建筑累计景观分与接待容量', st.scenic >= CM.TOUR.hotel.scenic && st.tourCap >= CM.TOUR.hotel.tcap, 'scenic=' + st.scenic + ' cap=' + st.tourCap);
st.satisfaction = 80;
CM.sim.tick(st);
check('旅游产生游客与收入', st.tourVisitors > 0 && st.tourismIncome > 0, 'visitors=' + st.tourVisitors + ' income=' + st.tourismIncome);
check('财政明细字段拆分自洽', st.revRes >= 0 && st.revBiz >= 0 &&
  Math.abs((st.upkeepRoads + st.upkeepBuildings) - st.upkeep) < 0.01 &&
  Math.abs((st.revRes + st.revBiz + st.tradeIncome + st.tourismIncome) - st.revenue) < 0.01,
  'revRes=' + st.revRes + ' revBiz=' + st.revBiz + ' road=' + st.upkeepRoads + ' bld=' + st.upkeepBuildings);

/* ---------- 6. 市政贷款：随机报价、额度、借款/还款/月供 ---------- */
G.start('manage', '20261115');
st = G.state;
CM.sim.ensureOffers(st);
check('经营模式每期给出 3 条贷款报价', Array.isArray(st.loanOffers) && st.loanOffers.length === CM.LOAN.offerCount);
check('报价利率落在配置区间内', st.loanOffers.every(function (o) { return o.rate >= CM.LOAN.minRate && o.rate <= CM.LOAN.maxRate && o.amount > 0 && o.term > 0; }));
check('授信额度为正', st.creditLimit > 0, 'limit=' + st.creditLimit);
const offer0 = st.loanOffers[0];
const money0 = st.money;
check('借款立即到账并记录贷款', CM.sim.takeLoan(st, offer0.id) === true && st.money === money0 + offer0.amount && st.loans.length === 1);
check('贷款产生月供', CM.sim.loanMonthly(st) > 0, 'monthly=' + CM.sim.loanMonthly(st));
const repayId = st.loans[0].id;
const remaining = st.loans[0].remaining;
check('提前还清扣减金库并移除贷款', CM.sim.repayLoan(st, repayId) === true && st.loans.length === 0 && st.money === money0 + offer0.amount - remaining);
st.loans = [
  { id: 'x1', principal: 10000, remaining: 10000, rate: 0.02, term: 12, monthsLeft: 12 },
  { id: 'x2', principal: 10000, remaining: 10000, rate: 0.02, term: 12, monthsLeft: 12 },
  { id: 'x3', principal: 10000, remaining: 10000, rate: 0.02, term: 12, monthsLeft: 12 }
];
st.day += CM.LOAN.periodDays;
CM.sim.ensureOffers(st);
check('最多同时 3 笔贷款', st.loans.length === 3 && CM.sim.takeLoan(st, st.loanOffers[0].id) === false);
check('报价按期刷新且不同期报价不同', (function () {
  const a = JSON.stringify(st.loanOffers);
  st.loans = [];
  st.day += CM.LOAN.periodDays;
  CM.sim.ensureOffers(st);
  return JSON.stringify(st.loanOffers) !== a;
})());
G.start('sandbox', '20261115');
st = G.state;
CM.sim.ensureOffers(st);
check('沙盒模式不提供贷款', st.loanOffers.length === 0 && st.creditLimit === 0 && CM.sim.takeLoan(st, 'L0_0') === false);

/* 贷款月结：自动扣本金与期数、最后一期移除、金库为负算违约 */
G.start('manage', '20261115');
st = G.state;
st.day = 29;
CM.sim.ensureOffers(st);
CM.sim.takeLoan(st, st.loanOffers[0].id);
const loan0 = st.loans[0];
const rem0 = loan0.remaining, ml0 = loan0.monthsLeft;
st.money = 1000000;
CM.sim.tick(st);
check('月结自动扣减贷款本金与期数', st.day === 30 && st.loans.length === 1 &&
  st.loans[0].remaining < rem0 && st.loans[0].monthsLeft === ml0 - 1 && st.loanDefaults === 0,
  'remaining=' + (st.loans[0] && st.loans[0].remaining) + ' monthsLeft=' + (st.loans[0] && st.loans[0].monthsLeft));
st.money = -1000000;
st.day = 59;
CM.sim.tick(st);
check('金库为负时月结算违约并计数', st.day === 60 && st.loanDefaults === 1, 'defaults=' + st.loanDefaults);
st.loans = [{ id: 'last', principal: 1000, remaining: 1000, rate: 0.01, term: 12, monthsLeft: 1 }];
st.money = 1000000;
st.day = 89;
CM.sim.tick(st);
check('最后一期月结后贷款自动移除', st.loans.length === 0, 'loans=' + st.loans.length);

/* ---------- 7. 旧工业档迁移映射（经导入校验路径触发 normalizeState） ---------- */
G.start('manage', '20261115');
st = G.state;
const legacyTiles = st.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.road; }).slice(0, 3);
legacyTiles.forEach(function (t, i) { t.cleared = true; t.building = { kind: ['I1', 'I2', 'I3'][i], active: true, idle: 0 }; });
const exported = JSON.parse(G.exportGame());
const idxs = legacyTiles.map(function (t) { return t.y * st.W + t.x; });
const imp = G.validateImport(JSON.stringify(exported));
const migrated = idxs.map(function (ix) { return imp.st.tiles[ix].building && imp.st.tiles[ix].building.kind; });
check('旧 I1/I2/I3 迁移为 food/warehouse/steel', imp.ok && JSON.stringify(migrated) === JSON.stringify(['food', 'warehouse', 'steel']), JSON.stringify(migrated));
const legacyBill = JSON.parse(G.exportGame());
const ld = legacyBill.data;
delete ld.revRes; delete ld.revBiz; delete ld.upkeepRoads; delete ld.upkeepBuildings;
ld.pop = 100; ld.jobs = 50; ld.taxRate = 0.1; ld.satisfaction = 60;
ld.summary = ld.summary || {}; ld.summary.roads = 10; ld.upkeep = 500;
const imp2 = G.validateImport(JSON.stringify(legacyBill));
const roadExpect = 10 * CM.COST.roadUpkeep;
check('旧存档账单拆分字段自动回填', imp2.ok && imp2.st.revRes > 0 && imp2.st.revBiz > 0 &&
  imp2.st.upkeepRoads === roadExpect && Math.abs(imp2.st.upkeepBuildings - (500 - roadExpect)) < 0.01,
  imp2.ok ? ('revRes=' + imp2.st.revRes + ' revBiz=' + imp2.st.revBiz + ' road=' + imp2.st.upkeepRoads + ' bld=' + imp2.st.upkeepBuildings) : imp2.reason);

if (failures) { console.log('\n回归失败 ' + failures + ' 项（共 ' + total + ' 项断言）'); process.exit(1); }
console.log('\n全部通过：新玩法（种子/大地图/矿井/工厂/旅游/贷款/迁移）共 ' + total + ' 项断言均符合预期');
