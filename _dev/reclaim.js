/* 填海造陆端到端无头回归：浏览器壳的 applyTool 是闭包私有函数，
 * 本测试改经微信小游戏壳构建时暴露的 G.applyTool / G.lineTiles 驱动真实放置，
 * 守护报价阶梯、原始离岸深度计价（栈桥不变便宜）、地块字段突变、填海地免开荒直接建设、
 * 拒绝矩阵（陆地/远海/资金不足/重复填海）、沙盒免单与存档往返保真。
 * 无头运行：node _dev/reclaim.js（require minigame/engine，无需微信 IDE/浏览器），失败时退出码 1。 */
const path = require('path');

/* ---------------- wx / 画布最小 mock（engine 经 CM.env 间接访问平台） ---------------- */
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

/* 引擎启动/放置会调渲染器与 UI，无头环境打桩（CM.ui 已由 cm.js 提供全套 noop） */
CM.renderer = {
  bind: function () {}, markTerrain: function () {},
  canvas: { classList: { toggle: function () {} } }
};

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}

const G = CM.game;
const R = CM.RECLAIM;
let st;
function findTile(pred) { return st.tiles.find(pred); }
function isSea(t) { return t && t.terrain === 'sea'; }

/* ---------- 1. 报价阶梯：800 + 700 × min(深度, 6)，封顶 5000 ---------- */
check('深度 0 → ¥800（紧邻陆地）', CM.reclaimCost({ seaDepth: 0 }) === R.base);
check('深度 1 → ¥1500', CM.reclaimCost({ seaDepth: 1 }) === R.base + R.perDepth);
check('深度 2 → ¥2200', CM.reclaimCost({ seaDepth: 2 }) === R.base + 2 * R.perDepth);
check('深度 6 → ¥5000', CM.reclaimCost({ seaDepth: 6 }) === R.base + 6 * R.perDepth);
check('深度 9 按 maxDepth=6 封顶 ¥5000', CM.reclaimCost({ seaDepth: 9 }) === R.base + R.maxDepth * R.perDepth);
check('无 seaDepth 字段时回退 depth', CM.reclaimCost({ depth: 2 }) === R.base + 2 * R.perDepth);
check('seaDepth=null 时回退 depth', CM.reclaimCost({ seaDepth: null, depth: 3 }) === R.base + 3 * R.perDepth);

G.start('manage', '20261115');
st = G.state;
(function sweepLadder() {
  let ok = true, bad = null;
  for (let i = 0; i < st.tiles.length; i++) {
    const t = st.tiles[i];
    if (t.terrain !== 'sea') continue;
    const expect = R.base + Math.min(t.seaDepth, R.maxDepth) * R.perDepth;
    if (CM.reclaimCost(t) !== expect) { ok = false; bad = t; break; }
  }
  check('全图海格报价均符合 800+700×min(原始深度,6)', ok, bad ? ('x=' + bad.x + ' y=' + bad.y) : null);
})();

/* ---------- 2. 端到端填海：邻陆深度 0 海格 ---------- */
const A = findTile(function (t) { return isSea(t) && t.seaDepth === 0 && CM.landNeighbor(st, t); });
if (!A) throw new Error('样例地图缺少邻陆深度 0 海格，前置假设不成立');
const moneyBefore = st.money;
check('邻陆深度 0 海格填海成功（applyTool 返回 true）', G.applyTool(A, 'reclaim') === true);
check('地块地形变为 reclaimed', A.terrain === 'reclaimed');
check('reclaimed 标记置位', A.reclaimed === true);
check('填海即平整：cleared=true（后续建设免开荒）', A.cleared === true);
check('当前深度 depth 归零', A.depth === 0);
check('扣款正好 ¥800', st.money === moneyBefore - R.base, '实际扣款 ' + (moneyBefore - st.money));
check('sim 统计 summary.reclaimed 计入该格', st.summary.reclaimed === 1);
check('填海格仍邻海，带 coast 海岸标记', A.coast === true);

/* ---------- 3. 原始离岸深度计价：沿栈桥外扩不会变便宜 ---------- */
const B = findTile(function (t) { return isSea(t) && t.seaDepth === 1 && CM.landNeighbor(st, t); });
if (!B) throw new Error('填掉 A 后缺少可接续的原始深度 1 海格');
check('接续格当前深度已随 BFS 重算为 0（紧邻新陆地）', B.depth === 0);
check('接续格原始深度 seaDepth 仍锁定为 1', B.seaDepth === 1);
const moneyB = st.money;
check('第二格填海成功', G.applyTool(B, 'reclaim') === true);
check('按原始深度扣款 ¥1500，而非当前深度价 ¥800',
  st.money === moneyB - (R.base + R.perDepth), '实际扣款 ' + (moneyB - st.money));
check('第二格转为填海地且标记置位', B.terrain === 'reclaimed' && B.reclaimed === true);
check('summary.reclaimed 累计 2 格', st.summary.reclaimed === 2);

/* ---------- 4. 填海地已平整：修路/建楼只收本体费，无 35% 开荒加急费 ---------- */
const moneyRoad = st.money;
check('填海地上直接修路成功', G.applyTool(A, 'road') === true);
check('修路只扣道路费 ¥400，无开荒加急费', st.money === moneyRoad - CM.COST.road,
  '实际扣款 ' + (moneyRoad - st.money));
check('道路标记置位且仍保持已平整', A.road === true && A.cleared === true);
const moneyBld = st.money;
check('另一块填海地上直接建低层住宅楼成功', G.applyTool(B, 'R1') === true);
check('建楼只扣建筑造价，无开荒加急费', st.money === moneyBld - CM.RES.R1.cost,
  '实际扣款 ' + (moneyBld - st.money));
check('地块落成 R1 建筑', !!B.building && B.building.kind === 'R1');

/* ---------- 5. 拒绝矩阵：陆地/远海/资金不足/重复填海 ---------- */
const grass = findTile(function (t) { return t.terrain === 'grass'; });
const moneyGrass = st.money;
check('陆地上使用填海工具被拒', G.applyTool(grass, 'reclaim') === false);
check('陆地地形与资金均不变', grass.terrain === 'grass' && st.money === moneyGrass);

const far = findTile(function (t) { return isSea(t) && !CM.landNeighbor(st, t); });
if (!far) throw new Error('样例地图缺少不邻陆的远海格');
check('远海（四邻无陆地）填海被拒', G.applyTool(far, 'reclaim') === false);
check('远海地形保持 sea 不变', far.terrain === 'sea');

const near = findTile(function (t) { return isSea(t) && CM.landNeighbor(st, t); });
if (!near) throw new Error('两次填海后地图上应仍有其他邻陆海格');
st.money = 100;
check('资金不足（¥100 < ¥800）时填海被拒', G.applyTool(near, 'reclaim') === false);
check('资金不足不扣款且地块保持海域', st.money === 100 && near.terrain === 'sea');
st.money = moneyGrass;
check('同一格二次填海被拒（已是陆地）', G.applyTool(A, 'reclaim') === false);

/* ---------- 6. 沙盒模式：填海免单 ---------- */
G.start('sandbox', '20261115');
st = G.state;
const sA = findTile(function (t) { return isSea(t) && t.seaDepth === 0 && CM.landNeighbor(st, t); });
if (!sA) throw new Error('沙盒样例地图缺少邻陆深度 0 海格');
const moneySandbox = st.money;
check('沙盒首格（深度 0）填海成功', G.applyTool(sA, 'reclaim') === true);
/* 深度 1 海格初始不邻陆，填出 sA 后才成为可接续的邻陆海格 */
const sB = findTile(function (t) { return isSea(t) && t.seaDepth === 1 && CM.landNeighbor(st, t); });
if (!sB) throw new Error('沙盒首格填海后缺少可接续的原始深度 1 海格');
check('沙盒沿栈桥第二格（原始深度 1）填海成功', G.applyTool(sB, 'reclaim') === true);
check('沙盒模式资金分文不扣', st.money === moneySandbox);
check('沙盒两格同样转为填海地', sA.terrain === 'reclaimed' && sB.terrain === 'reclaimed');

/* ---------- 7. 存档往返：导出 → 校验 → 导入新档 → 读档，填海信息保真 ---------- */
const remain = findTile(function (t) { return isSea(t) && t.seaDepth === 2; });
if (!remain) throw new Error('样例地图缺少原始深度 2 的剩余海格');
const text = G.exportGame();
const validated = G.validateImport(text);
check('含填海地的存档通过导入校验', validated.ok === true, validated.ok ? null : validated.reason);
const slotId = G.importAsNew(validated.st, '填海回归档');
check('导入为新命名存档成功（返回槽位 id）', !!slotId);
G.start('manage', '1');
check('从新槽位读档成功', G.loadGame(slotId) === true);
const backA = CM.tileAt(G.state, sA.x, sA.y);
const backB = CM.tileAt(G.state, sB.x, sB.y);
check('读档后两块填海地地形保真', backA.terrain === 'reclaimed' && backB.terrain === 'reclaimed');
check('读档后 reclaimed 标记保真', backA.reclaimed === true && backB.reclaimed === true);
const backRemain = CM.tileAt(G.state, remain.x, remain.y);
check('剩余海格保持海域且原始深度 seaDepth 保真',
  backRemain.terrain === 'sea' && backRemain.seaDepth === 2);

CM.env.destroy();
console.log(failures ? '\n失败 ' + failures + ' / ' + total + ' 项' : '\n全部通过：填海造陆端到端回归共 ' + total + ' 项断言均符合预期');
process.exit(failures ? 1 : 0);