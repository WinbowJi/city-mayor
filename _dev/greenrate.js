/* 绿地率统计回归：三种 svc==='park' 的设施（街心公园 / 中央公园 / 社区服务中心）
 * 都必须计入 st.summary.parks 与 st.green；非绿地公共设施不得计入。
 * 无头运行：node _dev/greenrate.js（只加载 util/defs/mapgen/sim，无需浏览器） */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const ctx = { window: {}, console, Math, Date, JSON };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) failures++;
}

const map = CM.mapgen('20261115');
const st = {
  v: 4, mode: 'sandbox', seed: map.seed, W: map.W, H: map.H, hall: map.hall,
  tiles: map.tiles, day: 1, money: 1e9, pop: 0, satisfaction: 58, pollution: 0,
  green: 0, taxRate: 0.1, revenue: 0, upkeep: 0, net: 0,
  summary: { cap: 0, jobs: 0, svcRates: {} }
};
CM.recomputeDepths(st);

/* 按曼哈顿环找市政厅附近的空闲非沙滩陆地，避免依赖固定坐标 */
function freeLandNear(maxR) {
  const out = [];
  for (let r = 1; r <= maxR && out.length < 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) + Math.abs(dy) !== r) continue;
        const t = CM.tileAt(st, st.hall.x + dx, st.hall.y + dy);
        if (t && t.terrain !== 'sea' && t.terrain !== 'beach' && !t.building) out.push(t);
      }
    }
  }
  return out;
}
const spots = freeLandNear(6);
check('找到至少 4 块候选陆地', spots.length >= 4, '实际 ' + spots.length);

function place(t, kind) {
  t.cleared = true;
  t.zone = null;
  t.building = { kind: kind, active: true, idle: 0 };
  CM.sim.recompute(st);
}
function expectedGreen() {
  return Math.round(CM.clamp((st.summary.trees + st.summary.parks) / st.summary.land * 100, 0, 100));
}

CM.sim.recompute(st);
check('初始 parks 为 0', st.summary.parks === 0, 'parks=' + st.summary.parks);
check('初始绿地率与统计公式一致', st.green === expectedGreen(), st.green + ' vs ' + expectedGreen());

place(spots[0], 'park');
check('街心公园计入 parks', st.summary.parks === 1, 'parks=' + st.summary.parks);
check('街心公园后绿地率与公式一致', st.green === expectedGreen(), 'green=' + st.green);

place(spots[1], 'park2');
check('中央公园计入 parks（回归点）', st.summary.parks === 2, 'parks=' + st.summary.parks);

place(spots[2], 'community');
check('社区服务中心计入 parks（回归点）', st.summary.parks === 3, 'parks=' + st.summary.parks);
check('三类公园设施后绿地率与公式一致', st.green === expectedGreen(), 'green=' + st.green);

place(spots[3], 'wind');
check('风力发电机不计入 parks', st.summary.parks === 3, 'parks=' + st.summary.parks);
check('非绿地设施不改变绿地率', st.green === expectedGreen(), 'green=' + st.green);

if (failures) { console.log('回归失败 ' + failures + ' 项'); process.exit(1); }
console.log('全部通过：三种公园类设施均纳入绿地率统计');