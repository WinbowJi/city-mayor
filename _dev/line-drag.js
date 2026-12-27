/* 拖拽补格 lineTiles（Bresenham）无头回归：浏览器壳的 lineTiles 是闭包私有函数，
 * 本测试经微信小游戏壳构建时暴露的 G.lineTiles 驱动（与小程序/小游戏触摸拖刷、
 * 网页鼠标拖刷同一份引擎代码），守护「按住拖动不跨格、不重复、不越界」契约：
 *   1) 端点必达、逐格八连通（相邻回调切比雪夫距离恒为 1，每步横纵至多移动一格，绝不跨越地块；
 *      水平/垂直等正交拖刷进一步满足四连通，中间一格不漏）；
 *   2) 回调数 = max(|dx|,|dy|)+1，无重复格；同起终点只回调一次；
 *   3) 正反两个方向得到同一条线（可逆）；同地图同输入序列稳定；
 *   4) 回调对象都是 state.tiles 内的真实地块；
 *   5) 端到端：沿最长陆地走廊拖一条路/划一片区，lineTiles + applyTool 后路径每格都生效（无漏格）。
 * 无头运行：node _dev/line-drag.js（require minigame/engine，无需浏览器），失败时退出码 1。 */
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
G.start('sandbox', '20261115');
const st = G.state;
const W = st.W, H = st.H;
const tile = function (x, y) { return st.tiles[y * W + x]; };
const line = function (a, b) { const out = []; G.lineTiles(a, b, function (tt) { out.push(tt); }); return out; };
const manhattan = function (a, b) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); };
/* 切比雪夫距离：Bresenham 每步横/纵各至多移动一格，对角步两者同时 +1，故恒为 1（八连通） */
const chebyshev = function (a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); };

/* ---------- 1. 同起终点：只回调一次且就是该格 ---------- */
const same = line(tile(5, 5), tile(5, 5));
check('同起终点只回调一次', same.length === 1, 'len=' + same.length);
check('回调对象就是该地块', same[0] === tile(5, 5));

/* ---------- 2. 水平 / 垂直 / 对角直线的端点、长度与连通性 ---------- */
function shapeContract(label, a, b) {
  const seq = line(a, b);
  const expLen = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) + 1;
  check(label + '：回调数 = max(|dx|,|dy|)+1', seq.length === expLen, 'got=' + seq.length + ' exp=' + expLen);
  check(label + '：首格是起点', seq[0] === a);
  check(label + '：末格是终点', seq[seq.length - 1] === b);
  let eightConnected = true;
  for (let i = 1; i < seq.length; i++) {
    if (chebyshev(seq[i - 1], seq[i]) !== 1) { eightConnected = false; break; }
  }
  check(label + '：逐格八连通（每步不跨格）', eightConnected);
  const ids = new Set(seq.map(function (t) { return t.y * W + t.x; }));
  check(label + '：无重复地块', ids.size === seq.length);
  return seq;
}
/* 正交线额外要求四连通：常见的横向/纵向拖刷中间一格都不能漏 */
function orthogonalGapless(label, a, b) {
  const seq = line(a, b);
  let gapless = true;
  for (let i = 1; i < seq.length; i++) {
    if (manhattan(seq[i - 1], seq[i]) !== 1) { gapless = false; break; }
  }
  check(label + '：正交拖刷四连通、无漏格', gapless);
}
shapeContract('水平线', tile(3, 4), tile(9, 4));
orthogonalGapless('水平线', tile(3, 4), tile(9, 4));
shapeContract('垂直线', tile(4, 3), tile(4, 9));
orthogonalGapless('垂直线', tile(4, 3), tile(4, 9));
shapeContract('对角斜线', tile(3, 3), tile(8, 8));
shapeContract('反向水平', tile(9, 4), tile(3, 4));
shapeContract('非等比斜线', tile(2, 3), tile(10, 6));

/* ---------- 3. 可逆性：a→b 反转后与 b→a 完全一致 ---------- */
const fwd = line(tile(2, 2), tile(9, 6)).map(function (t) { return t.x + ',' + t.y; });
const rev = line(tile(9, 6), tile(2, 2)).map(function (t) { return t.x + ',' + t.y; });
check('正反方向得到同一条线（可逆）', JSON.stringify(fwd) === JSON.stringify(rev.slice().reverse()));

/* ---------- 4. 全图抽样扫描：端点必达、八连通、长度契约、无重复、对象真实 ---------- */
let bad = 0, checked = 0;
const tileSet = new Set(st.tiles);
for (let y0 = 0; y0 < H; y0 += 2) {
  for (let x0 = 0; x0 < W; x0 += 2) {
    for (let y1 = 0; y1 < H; y1 += 3) {
      for (let x1 = 0; x1 < W; x1 += 3) {
        const a = tile(x0, y0), b = tile(x1, y1);
        const seq = line(a, b);
        checked++;
        const expLen = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1;
        if (seq.length !== expLen || seq[0] !== a || seq[seq.length - 1] !== b) { bad++; continue; }
        const seen = new Set();
        for (let i = 0; i < seq.length; i++) {
          const t = seq[i];
          if (!tileSet.has(t)) { bad++; break; }
          const id = t.y * W + t.x;
          if (seen.has(id)) { bad++; break; }
          seen.add(id);
          if (i > 0 && chebyshev(seq[i - 1], t) !== 1) { bad++; break; }
        }
      }
    }
  }
}
check('全图 ' + checked + ' 对起终点全部满足端点/八连通/长度/去重/真实对象契约', bad === 0, 'bad=' + bad);

/* ---------- 5. 稳定性：同输入重复调用序列逐格一致 ---------- */
const run1 = line(tile(1, 1), tile(11, 7)).map(function (t) { return t.y * W + t.x; });
const run2 = line(tile(1, 1), tile(11, 7)).map(function (t) { return t.y * W + t.x; });
check('同输入重复调用结果稳定一致', JSON.stringify(run1) === JSON.stringify(run2));

/* ---------- 6. 端到端：沿最长水平陆地走廊拖一条路，每格都成路（拖刷不漏格） ---------- */
function longestLandRun() {
  let best = [];
  for (let y = 0; y < H; y++) {
    let cur = [];
    for (let x = 0; x < W; x++) {
      const t = tile(x, y);
      if (CM.isLand(t)) { cur.push(t); if (cur.length > best.length) best = cur.slice(); }
      else cur = [];
    }
  }
  return best;
}
const corridor = longestLandRun();
check('岛上存在至少 5 格连续陆地走廊', corridor.length >= 5, 'len=' + corridor.length);
if (corridor.length >= 2) {
  const a = corridor[0], b = corridor[corridor.length - 1];
  const painted = line(a, b);
  painted.forEach(function (tt) { G.applyTool(tt, 'clear'); });
  let allApplied = true;
  painted.forEach(function (tt) { if (!G.applyTool(tt, 'road')) allApplied = false; });
  check('沙盒沿走廊拖刷道路 applyTool 全部成功', allApplied);
  const allRoad = painted.every(function (tt) { return tt.road === true; });
  check('拖刷路径上每一地块都成路（中间无漏格）', allRoad, 'painted=' + painted.length);
  check('实际成路格数等于补格回调数', painted.length === corridor.length);
}

/* ---------- 7. 端到端：垂直走廊拖刷 R1 住宅楼，路径每格都直接建成 ---------- */
function longestVerticalLandRun() {
  let best = [];
  for (let x = 0; x < W; x++) {
    let cur = [];
    for (let y = 0; y < H; y++) {
      const t = tile(x, y);
      if (CM.isLand(t) && !t.road && !t.building) { cur.push(t); if (cur.length > best.length) best = cur.slice(); }
      else cur = [];
    }
  }
  return best;
}
const vrun = longestVerticalLandRun();
check('岛上存在至少 4 格连续纵向陆地（非道路）', vrun.length >= 4, 'len=' + vrun.length);
if (vrun.length >= 2) {
  const seq = line(vrun[0], vrun[vrun.length - 1]);
  seq.forEach(function (tt) { G.applyTool(tt, 'clear'); });
  let ok = true;
  seq.forEach(function (tt) { if (!G.applyTool(tt, 'R1')) ok = false; });
  check('沙盒纵向拖刷 R1 建筑全部成功', ok);
  check('纵向拖刷路径每格都落成 R1', seq.every(function (tt) { return tt.building && tt.building.kind === 'R1'; }));
}

console.log(failures === 0
  ? '\n全部通过：拖拽补格 lineTiles 几何契约与端到端拖刷共 ' + total + ' 项断言均符合预期'
  : '\n存在 ' + failures + ' 项失败');
process.exit(failures === 0 ? 0 : 1);