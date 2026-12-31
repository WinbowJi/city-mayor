/* 岛屿版数值推演：模拟一个玩家在岛上经营 400 天 */
const fs = require('fs');
const vm = require('vm');
const nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const ctx = { window: {}, console, Math, Date, JSON };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;

const map = CM.mapgen('20261115');
const W = map.W, H = map.H;
const st = {
  v: 4, mode: 'manage', seed: map.seed, W: W, H: H, hall: map.hall, tiles: map.tiles,
  day: 1, money: 400000, pop: 0, satisfaction: 58, pollution: 0, green: 0, taxRate: 0.1,
  revenue: 0, upkeep: 0, net: 0, summary: { cap: 0, jobs: 0, svcRates: {} }
};
CM.recomputeDepths(st);

const T = (x, y) => CM.tileAt(st, x, y);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
let spent = 0;
const land = (t) => t && t.terrain !== 'sea';
const roadAdj = (t) => DIRS.some(([dx, dy]) => { const o = T(t.x + dx, t.y + dy); return o && o.road && o.roadConn; });

function clear(t) { if (!land(t) || t.cleared) return false; t.cleared = true; spent += CM.TERRAIN[t.terrain].clearCost; return true; }
function road(t) { if (!land(t) || t.road || t.building) return false; clear(t); t.road = true; t.zone = null; spent += CM.COST.road; return true; }
function res(t, z) {
  if (!land(t) || t.road || t.building) return false;
  clear(t);
  const kind = z === 'C' ? 'C1' : (z === 'I' ? 'food' : 'R1');
  t.zone = null;
  t.building = { kind: kind, active: true, idle: 0 };
  spent += CM.bdef(kind).cost;
  return true;
}
function build(t, k) { if (!land(t) || t.road || t.building) return false; clear(t); t.zone = null; t.building = { kind: k, active: true, idle: 0 }; spent += CM.PUB[k].cost; return true; }
function factory(t, k) { if (!land(t) || t.road || t.building) return false; clear(t); t.zone = null; t.building = { kind: k, active: true, idle: 0 }; spent += CM.bdef(k).cost; return true; }

/* 在陆地中轴上铺两条横街 + 连接 */
const cx = st.hall.x, cy = st.hall.y;
for (const yy of [cy - 3, cy + 1, cy + 5]) {
  for (let x = cx - 9; x <= cx + 9; x++) road(T(x, yy));
}
for (x of [cx - 6, cx + 6]) {
  for (let y = cy - 3; y <= cy + 5; y++) road(T(x, y));
}
road(T(cx, cy + 1)); road(T(cx - 1, cy + 1)); road(T(cx + 1, cy + 1));
CM.sim.recompute(st);   // 先算道路连通，后面 roadAdj 才有效

/* 设施：找路边空地 */
function placeNear(px, py, kinds, maxD) {
  const made = [];
  for (const kind of kinds) {
    let best = null, bestD = 999;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = T(x, y);
      if (!land(t) || t.road || t.building || t.zone) continue;
      if (!roadAdj(t)) continue;
      const d = Math.abs(x - px) + Math.abs(y - py);
      if (d < bestD) { bestD = d; best = t; }
    }
    if (best && bestD <= (maxD || 8)) { build(best, kind); made.push(kind); }
  }
  return made;
}
placeNear(cx - 4, cy - 4, ['water', 'wind'], 6);
placeNear(cx + 4, cy - 4, ['power', 'school'], 6);
placeNear(cx - 6, cy + 3, ['police', 'park'], 6);
placeNear(cx + 6, cy + 3, ['fire', 'clinic'], 6);
/* 工业区单独补一组水电，避免工厂全部停摆 */
placeNear(cx, cy + 4, ['wind', 'water'], 5);

/* 私营建筑：沿街两侧直接建成；工业街每 5 座里配 1 座农场，让食品厂/纺织厂用本地粮食与棉花 */
let zc = 0, farmN = 0;
for (const yy of [cy - 3, cy + 1, cy + 5]) {
  for (let x = cx - 9; x <= cx + 9; x++) {
    for (const dy of [-1, 1]) {
      const t = T(x, yy + dy);
      if (!land(t) || t.road || t.building) continue;
      if (!roadAdj(t)) continue;
      const z = (yy === cy + 1 && dy === 1) ? 'C' : (yy === cy + 5 ? 'I' : 'R');
      if (z === 'I' && zc % 5 === 0) { factory(t, 'farm'); farmN++; }
      else res(t, z);
      zc++;
    }
  }
}
CM.sim.recompute(st);
st.money -= spent;
console.log('初始建设：花', spent, '元，剩', Math.round(st.money), '| 私营建筑', zc, '栋 | 农场', farmN, '座');

const rows = [];
function expand(round) {
  if (round === 1) { placeNear(cx - 8, cy - 1, ['school2', 'hospital'], 7); }
  if (round === 2) { placeNear(cx + 8, cy - 1, ['waste', 'park2'], 7); }
  if (round === 3) { placeNear(cx - 2, cy + 7, ['waterSmall', 'wasteSmall'], 7); }
}
let term = false;
for (let d = 1; d <= 400; d++) {
  CM.sim.tick(st);
  if (d % 100 === 0) {
    expand(d / 100);
    CM.sim.recompute(st);
    rows.push({
      天: d, 天序: d,
      人口: Math.round(st.pop), 容量: st.summary.cap, 岗位: st.summary.jobs,
      失业率: Math.round((st.unemployment || 0) * 100),
      金库: Math.round(st.money), 月收: Math.round(st.revenue), 月支: Math.round(st.upkeep),
      满意度: Math.round(st.satisfaction), 污染: Math.round(st.pollution),
      陆地: st.landArea, 填海: st.reclaimedCount
    });
  }
}
console.table(rows);
console.log('末态', JSON.stringify({
  人口: Math.round(st.pop), 金库: Math.round(st.money), 满意度: Math.round(st.satisfaction),
  评分: CM.sim.score(st), 建筑: st.summary.resN + '/' + st.summary.ciN
}));

/* 岛屿 ASCII */
const out = [];
for (let y = 0; y < H; y++) {
  let line = '';
  for (let x = 0; x < W; x++) {
    const t = T(x, y);
    let ch;
    if (t.terrain === 'sea') ch = '~';
    else if (t.terrain === 'beach') ch = ':';
    else if (t.terrain === 'reclaimed') ch = '+';
    else if (t.terrain === 'forest') ch = 'T';
    else if (t.terrain === 'hill') ch = '^';
    else ch = '.';
    if (t.cleared) ch = ',';
    if (t.road) ch = '#';
    if (t.building) ch = t.building.kind === 'cityhall' ? 'H' : (CM.RES[t.building.kind] ? t.building.kind[0] : '*');
    line += ch;
  }
  out.push(line);
}
console.log(out.join('\n'));
