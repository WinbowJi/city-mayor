/* 纯函数回归：日历/时钟/评分、util 数学与格式化、defs 派生数值、地图生成与查询辅助、sim.recompute 道路连通/统计口径/地价。
 * 这些函数被 HUD 日期、存档命名、工具栏报价、颜色渲染等广泛依赖，
 * 此前只有信息性脚本（island/cost 等）而无断言保护。
 * 无头运行：node _dev/purefunc.js（加载 util/defs/mapgen/sim，无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const ctx = { window: {}, console, Math, Date, JSON };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/* ---------- 1. 日历：12 个月 × 30 天的 360 天年，边界滚动 ---------- */
check('第 1 天 = 1 年 1 月 1 日', eq(CM.sim.calendar(1), { year: 1, month: 1, day: 1 }));
check('第 30 天仍在 1 月末日', eq(CM.sim.calendar(30), { year: 1, month: 1, day: 30 }));
check('第 31 天滚到 2 月 1 日', eq(CM.sim.calendar(31), { year: 1, month: 2, day: 1 }));
check('第 360 天 = 1 年末日', eq(CM.sim.calendar(360), { year: 1, month: 12, day: 30 }));
check('第 361 天滚到 2 年 1 月 1 日', eq(CM.sim.calendar(361), { year: 2, month: 1, day: 1 }));
check('第 720 天 = 2 年末日', eq(CM.sim.calendar(720), { year: 2, month: 12, day: 30 }));
check('第 721 天滚到 3 年', eq(CM.sim.calendar(721), { year: 3, month: 1, day: 1 }));
check('day=0 按 max(1, day) 兜底为首日', eq(CM.sim.calendar(0), { year: 1, month: 1, day: 1 }));

(function sweepCalendar() {
  let ok = true, prev = { year: 0, month: 12, day: 30 };
  for (let day = 1; day <= 1080; day++) {
    const c = CM.sim.calendar(day);
    if (c.month < 1 || c.month > 12 || c.day < 1 || c.day > 30 || c.year < 1) { ok = false; break; }
    /* 日期必须严格逐日递增（允许同日内部，不允许回跳/跳号） */
    const seq = c.year * 360 + (c.month - 1) * 30 + c.day;
    const pseq = prev.year * 360 + (prev.month - 1) * 30 + prev.day;
    if (seq !== pseq + 1) { ok = false; break; }
    prev = c;
  }
  check('连续 1080 天日历逐日递增且月/日始终合法', ok);
})();

/* ---------- 2. 24 小时时钟文本 ---------- */
check('tOfDay=0 → 00:00', CM.sim.clockText(0) === '00:00', CM.sim.clockText(0));
check('tOfDay=0.5 → 12:00', CM.sim.clockText(0.5) === '12:00', CM.sim.clockText(0.5));
check('tOfDay=0.28 → 06:43（新局默认时刻）', CM.sim.clockText(0.28) === '06:43', CM.sim.clockText(0.28));
check('tOfDay 接近 1 → 23:58 而不是 24:xx', CM.sim.clockText(0.999) === '23:58', CM.sim.clockText(0.999));
(function sweepClock() {
  /* tOfDay 的生产契约是 [0,1)：advance() 每次推进后取模，时钟采样不包含 1 */
  let ok = true;
  for (let i = 0; i < 100; i++) {
    const t = i / 100;
    const s = CM.sim.clockText(t);
    if (!/^\d{2}:\d{2}$/.test(s)) { ok = false; break; }
    const hh = parseInt(s.slice(0, 2), 10), mm = parseInt(s.slice(3, 5), 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) { ok = false; break; }
  }
  check('全天 100 个采样点时钟格式与时分范围合法', ok);
})();

/* ---------- 3. 城市评分：四项加权、钳在 0~100、四舍五入 ---------- */
check('全零指标评分为 0', CM.sim.score({ pop: 0, satisfaction: 0, money: 0, green: 0 }) === 0);
check('满项指标评分为 100', CM.sim.score({ pop: 400, satisfaction: 100, money: 300000, green: 100 }) === 100);
check('半项指标评分恰为 50', CM.sim.score({ pop: 200, satisfaction: 50, money: 150000, green: 50 }) === 50);
check('超量指标不突破 100 分上限', CM.sim.score({ pop: 99999, satisfaction: 999, money: 9e9, green: 999 }) === 100);
check('负金库按 0 计、不出负分', CM.sim.score({ pop: -10, satisfaction: -50, money: -99999, green: -30 }) === 0);

/* ---------- 4. 数学工具 ---------- */
check('clamp 下界/区间/上界', eq([CM.clamp(-5, 0, 10), CM.clamp(5, 0, 10), CM.clamp(50, 0, 10)], [0, 5, 10]));
check('lerp 端点与插值', eq([CM.lerp(0, 10, 0), CM.lerp(0, 10, 1), CM.lerp(0, 10, 0.25)], [0, 10, 2.5]));

/* rng 是地图确定性的根：同种子序列必须逐值相同，换种子必须不同 */
(function rngCheck() {
  const a = CM.rng(1), b = CM.rng(1), c = CM.rng(2);
  const sa = [a(), a(), a(), a(), a()], sb = [b(), b(), b(), b(), b()];
  let inRange = sa.every(function (v) { return v >= 0 && v < 1; });
  check('mulberry32 同种子序列逐值一致', eq(sa, sb));
  check('随机数始终落在 [0,1)', inRange);
  check('换种子序列不同', c() !== sa[0]);
  check('零种子回退为 1 而不是 NaN', Number.isFinite(CM.rng(0)()));
})();

/* hash2 是海岸抖动/建筑色差的稳定二维散列 */
(function hashCheck() {
  check('hash2 同输入稳定', CM.hash2(5, 7, 9) === CM.hash2(5, 7, 9));
  check('hash2(0,0,0) = 0', CM.hash2(0, 0, 0) === 0);
  let ok = true, min = 1, max = 0;
  for (let i = 0; i < 1000; i++) {
    const h = CM.hash2(i, i * 3 + 1, i % 13);
    if (!(h >= 0 && h < 1)) { ok = false; break; }
    min = Math.min(min, h); max = Math.max(max, h);
  }
  check('1000 次散列全部落在 [0,1) 且有散开', ok && min < 0.1 && max > 0.9, 'min=' + min + ' max=' + max);
  let negOk = true;
  try { const h = CM.hash2(-12, -7, 3); negOk = h >= 0 && h < 1; } catch (e) { negOk = false; }
  check('负坐标散列不崩溃且仍在 [0,1)', negOk);
})();

/* ---------- 5. 数字与金额格式化 ---------- */
check('num(0) = "0"', CM.num(0) === '0');
check('num 千分位与四舍五入', CM.num(1234567.8) === '1,234,568', CM.num(1234567.8));
check('num 负数带千分位', CM.num(-1234) === '-1,234', CM.num(-1234));
check('num null/undefined 兜底为 0', CM.num(null) === '0' && CM.num(undefined) === '0');
check('shareUrl 去掉原查询串与哈希', CM.shareUrl('https://telson.dev/games/my-city/?x=1#y', 'manage', '42') === 'https://telson.dev/games/my-city/?start=manage&seed=42', CM.shareUrl('https://telson.dev/games/my-city/?x=1#y', 'manage', '42'));
check('shareUrl 兼容 file:// 双击路径', CM.shareUrl('file:///D:/Projects/city-mayor/index.html?demo=1', 'sandbox', '8888') === 'file:///D:/Projects/city-mayor/index.html?start=sandbox&seed=8888', CM.shareUrl('file:///D:/Projects/city-mayor/index.html?demo=1', 'sandbox', '8888'));
check('shareUrl 对种子做 URL 编码', CM.shareUrl('file:///x/index.html', 'manage', 'a b&c') === 'file:///x/index.html?start=manage&seed=a%20b%26c', CM.shareUrl('file:///x/index.html', 'manage', 'a b&c'));
check('shareUrl 无查询串时直接拼接', CM.shareUrl('https://x.example/games/my-city/index.html', 'manage', '7') === 'https://x.example/games/my-city/index.html?start=manage&seed=7', CM.shareUrl('https://x.example/games/my-city/index.html', 'manage', '7'));
check('money(0) = "¥0"', CM.money(0) === '¥0');
check('money 正数带千分位与 ¥', CM.money(1234567) === '¥1,234,567', CM.money(1234567));
check('money 负数为 -¥ 前缀且绝对值千分位', CM.money(-5000) === '-¥5,000', CM.money(-5000));

/* ---------- 6. HTML 转义 ---------- */
check('esc 转义 & < > " \' 五个字符', CM.esc('<a&b>"\'c') === '&lt;a&amp;b&gt;&quot;&#39;c', CM.esc('<a&b>"\'c'));
check('esc 普通字符串原样返回', CM.esc('城市 2026') === '城市 2026');
check('esc 非字符串入参安全 String 化', CM.esc(123) === '123');

/* ---------- 7. 颜色工具 ---------- */
check('三位 hex 展开为六位 RGB', eq(CM.hex2rgb('#abc'), [170, 187, 204]));
check('三位与六位写法等价', eq(CM.hex2rgb('#abc'), CM.hex2rgb('#aabbcc')));
check('shade 系数 1 为原色（身份）', CM.shade('#808080', 1) === '#808080', CM.shade('#808080', 1));
check('shade 系数 0 压暗到纯黑', CM.shade('#ffffff', 0) === '#000000', CM.shade('#ffffff', 0));
check('shade 系数 ≥1.6 提亮到纯白', CM.shade('#000000', 1.6) === '#ffffff', CM.shade('#000000', 1.6));
check('mix 两端分别取两原色', CM.mix('#000000', '#ffffff', 0) === '#000000' && CM.mix('#000000', '#ffffff', 1) === '#ffffff');
check('mix 中点为灰 #808080', CM.mix('#000000', '#ffffff', 0.5) === '#808080', CM.mix('#000000', '#ffffff', 0.5));
check('rgba 输出标准 rgba() 字符串', CM.rgba('#ff0000', 0.5) === 'rgba(255,0,0,0.5)', CM.rgba('#ff0000', 0.5));

/* ---------- 8. defs 派生数值 ---------- */
check('startMoney 按 10 万 + 每格 250 计算', CM.startMoney(31, 31) === 340250, String(CM.startMoney(31, 31)));
check('roadRangeOf：无半径/空定义返回 0', CM.roadRangeOf(null) === 0 && CM.roadRangeOf({ radius: 0 }) === 0);
check('roadRangeOf：默认 round(半径×1.6)', CM.roadRangeOf({ radius: 5 }) === 8, String(CM.roadRangeOf({ radius: 5 })));
check('roadRangeOf：roadRange 显式覆写', CM.roadRangeOf({ radius: 5, roadRange: 10 }) === 10);

/* 填海报价：底价 800、每深一格 +700、6 格封顶，seaDepth 优先于 depth */
check('无深度字段按 0 深底价 800', CM.reclaimCost({}) === 800);
check('深度 1 → 1500', CM.reclaimCost({ seaDepth: 1 }) === 1500);
check('深度 6 → 5000（封顶档）', CM.reclaimCost({ seaDepth: 6 }) === 5000);
check('深度 99 仍封顶 5000', CM.reclaimCost({ seaDepth: 99 }) === 5000);
check('只有 depth 字段时回退取 depth', CM.reclaimCost({ depth: 2 }) === 2200);
check('seaDepth 与 depth 并存时以原始 seaDepth 为准', CM.reclaimCost({ seaDepth: 2, depth: 0 }) === 2200);

/* ---------- 9. 地图生成：种子确定性、地图边界、市政厅落点与主岛连通 ---------- */
function connectedLandCount(m) {
  const seen = new Set();
  const start = m.hall.y * m.W + m.hall.x;
  const q = [start];
  seen.add(start);
  while (q.length) {
    const id = q.shift();
    const x = id % m.W, y = Math.floor(id / m.W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.W || ny >= m.H) continue;
      const nid = ny * m.W + nx;
      if (!seen.has(nid) && m.tiles[nid].terrain !== 'sea') {
        seen.add(nid);
        q.push(nid);
      }
    }
  }
  return seen.size;
}

const mapSeeds = ['20261115', '1', '8888', '7', '99', '5', '2026', '12345', '42', '31337', '777', '600'];
let mapShapeOk = true, mapCountOk = true, mapHallOk = true, mapMarginOk = true, mapDepthOk = true, mapConnectOk = true;
for (const seed of mapSeeds) {
  const m = CM.mapgen(seed);
  const hallTile = CM.tileAt(m, m.hall.x, m.hall.y);
  const coordsOk = m.tiles.every(function (t, i) { return t.x === i % m.W && t.y === Math.floor(i / m.W); });
  if (!(m.W >= CM.MAP_MIN && m.W <= CM.MAP_MAX && m.H >= CM.MAP_MIN && m.H <= CM.MAP_MAX &&
        m.W === m.H && m.W % 2 === 1 && coordsOk)) mapShapeOk = false;

  const seaCount = m.tiles.filter(t => t.terrain === 'sea').length;
  const beachCount = m.tiles.filter(t => t.terrain === 'beach').length;
  if (!(m.tiles.length === m.W * m.H && seaCount === m.seaCount &&
        beachCount === m.beachCount && m.tiles.length - seaCount === m.landCount)) mapCountOk = false;

  let aroundHall = true;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (CM.tileAt(m, m.hall.x + dx, m.hall.y + dy).terrain !== 'grass') aroundHall = false;
    }
  }
  if (!(hallTile.terrain === 'grass' && hallTile.cleared &&
        hallTile.building && hallTile.building.kind === 'cityhall' && aroundHall)) mapHallOk = false;

  const marginOk = m.tiles.every(t => Math.min(t.x, t.y, m.W - 1 - t.x, m.H - 1 - t.y) >= 3 || t.terrain === 'sea');
  if (!marginOk) mapMarginOk = false;

  const depthOk = m.tiles.every(function (t) {
    return t.terrain === 'sea' ? t.depth >= 0 && t.seaDepth === t.depth : t.depth === 0;
  });
  if (!depthOk) mapDepthOk = false;

  if (connectedLandCount(m) !== m.mainIsland) mapConnectOk = false;
}
check('抽样种子地图尺寸为边界内奇数方阵且坐标连续', mapShapeOk);
check('地图统计字段与 tiles 实际地形一致', mapCountOk);
check('市政厅落在已平整草地且 3×3 周边均为草地', mapHallOk);
check('地图外沿保留至少 3 格海域', mapMarginOk);
check('海域深度与原始 seaDepth 初始化正确', mapDepthOk);
check('mainIsland 等于从市政厅四连通可达的陆地数', mapConnectOk);

const canonicalSeed = '20261115';
const canonicalMap = JSON.stringify(CM.mapgen(canonicalSeed));
check('同一种子重复地图生成逐字节一致', canonicalMap === JSON.stringify(CM.mapgen(canonicalSeed)));
check('数字种子与等价字符串种子生成一致', canonicalMap === JSON.stringify(CM.mapgen(Number(canonicalSeed))));
check('相邻种子生成不同地图', canonicalMap !== JSON.stringify(CM.mapgen('20261116')));
check('任意字符串种子可生成且与数字种子不同', canonicalMap !== JSON.stringify(CM.mapgen('not-a-number')));
const emptySeedMap = CM.mapgen('');
check('空种子自动随机并写回 seed 字段', typeof emptySeedMap.seed === 'string' && emptySeedMap.seed.length > 0 && emptySeedMap.seed.length <= 32, emptySeedMap.seed);
const longSeedMap = CM.mapgen('abcdefghijklmnopqrstuvwxyz0123456789');
check('超长种子按 32 字符截断', longSeedMap.seed.length === 32, longSeedMap.seed);

/* ---------- 10. 地图查询辅助：tileAt/isLand/landNeighbor/seaNeighbor 与深度重算 ---------- */

/* 手工拼 3×3 微型地图，精确锁定邻居判定的每个分支，不依赖随机地图形态 */
function miniMap(rows) {
  const W = 3, H = 3, tiles = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      tiles.push({ x: x, y: y, terrain: rows[y][x], depth: 0, coast: false });
    }
  }
  return { W: W, H: H, tiles: tiles, hall: { x: 1, y: 1 } };
}
const seaOnly = miniMap([
  ['sea', 'sea', 'sea'],
  ['sea', 'grass', 'sea'],
  ['sea', 'sea', 'sea']
]);
const cornerLand = miniMap([
  ['grass', 'grass', 'sea'],
  ['grass', 'grass', 'sea'],
  ['sea', 'sea', 'sea']
]);

/* tileAt：命中返回同一对象（按 y*W+x 索引），四边与四角越界一律 null */
check('tileAt 命中地块且与 tiles 索引为同一对象', CM.tileAt(seaOnly, 1, 1) === seaOnly.tiles[1 * 3 + 1]);
check('tileAt 取 (0,0) 角落地块坐标正确', CM.tileAt(seaOnly, 0, 0).x === 0 && CM.tileAt(seaOnly, 0, 0).y === 0);
(function tileAtBounds() {
  const bad = [[-1, 0], [0, -1], [3, 0], [0, 3], [3, 3], [-1, -1]];
  check('tileAt 四边/四角越界与负坐标统一返回 null', bad.every(function (p2) { return CM.tileAt(seaOnly, p2[0], p2[1]) === null; }));
})();

/* isLand：空值安全、海陆二元 */
check('isLand 对 null/undefined 安全返回 false', CM.isLand(null) === false && CM.isLand(undefined) === false);
check('isLand 海格为 false、草地为 true', CM.isLand(CM.tileAt(seaOnly, 0, 0)) === false && CM.isLand(CM.tileAt(seaOnly, 1, 1)) === true);

/* 孤岛草地四邻皆海：无陆地邻居、有海域邻居；角落海格同理无陆地邻居 */
check('孤岛草地 landNeighbor=false 且 seaNeighbor=true',
  CM.landNeighbor(seaOnly, CM.tileAt(seaOnly, 1, 1)) === false &&
  CM.seaNeighbor(seaOnly, CM.tileAt(seaOnly, 1, 1)) === true);
check('角落海格 landNeighbor=false 且 seaNeighbor=true',
  CM.landNeighbor(seaOnly, CM.tileAt(seaOnly, 0, 0)) === false &&
  CM.seaNeighbor(seaOnly, CM.tileAt(seaOnly, 0, 0)) === true);
/* 内陆草地两邻皆陆地；岸线草地同时挨着陆地与海 */
check('内陆草地 landNeighbor=true 且 seaNeighbor=false',
  CM.landNeighbor(cornerLand, CM.tileAt(cornerLand, 0, 0)) === true &&
  CM.seaNeighbor(cornerLand, CM.tileAt(cornerLand, 0, 0)) === false);
check('岸线草地两类邻居同时成立',
  CM.landNeighbor(cornerLand, CM.tileAt(cornerLand, 1, 1)) === true &&
  CM.seaNeighbor(cornerLand, CM.tileAt(cornerLand, 1, 1)) === true);

/* recomputeDepths：BFS 分层、海岸标记、幂等与返回值 */
const depthSt = miniMap([
  ['sea', 'sea', 'sea'],
  ['sea', 'grass', 'sea'],
  ['sea', 'sea', 'sea']
]);
const depthRet = CM.recomputeDepths(depthSt);
check('recomputeDepths 返回原地图对象（可链式调用）', depthRet === depthSt);
check('与陆地相邻的海 BFS 深度为 0', CM.tileAt(depthSt, 1, 0).depth === 0 && CM.tileAt(depthSt, 0, 1).depth === 0);
check('四角远海 BFS 深度为 1', CM.tileAt(depthSt, 0, 0).depth === 1 && CM.tileAt(depthSt, 2, 2).depth === 1);
check('陆地深度恒为 0 且孤岛格被标 coast', CM.tileAt(depthSt, 1, 1).depth === 0 && CM.tileAt(depthSt, 1, 1).coast === true);
check('coastLand 统计等于实际海岸陆地数（孤岛=1）', depthSt.coastLand === 1);
(function depthIdempotent() {
  const snap = depthSt.tiles.map(function (t) { return t.depth + ':' + t.coast; });
  CM.recomputeDepths(depthSt);
  const again = depthSt.tiles.map(function (t) { return t.depth + ':' + t.coast; });
  check('recomputeDepths 重复执行逐格结果一致（幂等）', eq(snap, again) && depthSt.coastLand === 1);
})();

/* 真实生成地图上的一致性：coast 标记与 seaNeighbor 互不矛盾，深度全部已赋值 */
(function realMapInvariants() {
  const m = CM.mapgen('20261115');
  let coastConsistent = true, seaDepthOk = true, landDepthOk = true;
  for (const t of m.tiles) {
    if (t.terrain === 'sea') {
      if (!(t.depth >= 0)) seaDepthOk = false;
    } else {
      if (t.depth !== 0) landDepthOk = false;
      if (t.coast !== CM.seaNeighbor(m, t)) coastConsistent = false;
    }
  }
  const coastCount = m.tiles.filter(function (t) { return t.coast; }).length;
  check('生成地图陆地深度恒 0、海域深度全部 ≥0', landDepthOk && seaDepthOk);
  check('coast 标记与 seaNeighbor() 完全一致且计数等于 coastLand',
    coastConsistent && coastCount === m.coastLand);
  check('市政厅在 3×3 草地保护下不是海岸格', CM.tileAt(m, m.hall.x, m.hall.y).coast === false);
})();
/* ---------- 11. sim.recompute：道路连通 BFS、重算重置、统计口径、地价与建筑运转 ---------- */

/* 规整网格地图：地块字段对齐 mapgen.makeTile 的生产契约，默认全草地 */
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

/* 11.1 道路连通：只有从市政厅四邻出发、沿道路 BFS 可达的路才 roadConn/access */
const roadSt = gridMap(5, 5);
CM.tileAt(roadSt, 2, 1).road = true;   // 紧邻市政厅 (2,2)
CM.tileAt(roadSt, 2, 0).road = true;   // 经 (2,1) 串联的远端路口
CM.tileAt(roadSt, 0, 0).road = true;   // 与市政厅无路网连接的孤立路
CM.sim.recompute(roadSt);
check('市政厅所在地块恒为可到达', CM.tileAt(roadSt, 2, 2).access === true);
check('紧邻市政厅的道路连通且可到达',
  CM.tileAt(roadSt, 2, 1).roadConn === true && CM.tileAt(roadSt, 2, 1).access === true);
check('道路连通沿 BFS 逐格传播到远端路口',
  CM.tileAt(roadSt, 2, 0).roadConn === true && CM.tileAt(roadSt, 2, 0).access === true);
check('孤立道路不连通、不可到达',
  CM.tileAt(roadSt, 0, 0).roadConn === false && CM.tileAt(roadSt, 0, 0).access === false);
check('无道路的普通地块 roadConn 恒 false', CM.tileAt(roadSt, 3, 3).roadConn === false);

/* 11.2 重算先重置：上一轮残留的 cov/access/roadConn/污染/地价全部清掉再重算 */
const resetSt = gridMap(5, 5);
const staleRoad = CM.tileAt(resetSt, 0, 0);
staleRoad.road = true;
staleRoad.roadConn = true; staleRoad.access = true;
staleRoad.cov = { water: true, power: true }; staleRoad.pollution = 77; staleRoad.value = 999;
const staleLand = CM.tileAt(resetSt, 4, 4);
staleLand.cov = { park: true }; staleLand.pollution = 33;
CM.sim.recompute(resetSt);
check('孤立路的旧连通状态被重置为 false', staleRoad.roadConn === false && staleRoad.access === false);
check('旧覆盖表被清空为空白对象', eq(staleRoad.cov, {}) && eq(staleLand.cov, {}));
check('旧污染清零且地价按公式重算（不再是残留值，落在 [6,180]）',
  staleRoad.pollution === 0 && staleLand.pollution === 0 &&
  staleRoad.value !== 999 && staleRoad.value >= 6 && staleRoad.value <= 180);

/* 11.3 summary 统计口径：道路/海陆计数、绿地率，无建筑时容量岗位污染为 0 */
check('summary.roads 等于实际道路格数', roadSt.summary.roads === 3);
check('全草地地图 land=25、sea=0', roadSt.summary.land === 25 && roadSt.summary.sea === 0);
const seaSt = gridMap(5, 5, function (x, y) { return y === 0 ? 'sea' : 'grass'; });
CM.sim.recompute(seaSt);
check('含海地图海陆计数正确（sea=5、land=20）',
  seaSt.summary.sea === 5 && seaSt.summary.land === 20);
check('无建筑时容量/岗位/污染指数全部为 0',
  roadSt.capacity === 0 && roadSt.jobs === 0 && roadSt.pollution === 0);
check('无林地无公园时绿地率为 0', roadSt.green === 0);
CM.tileAt(roadSt, 0, 4).terrain = 'forest';   // 未开垦林地，不计建筑
CM.sim.recompute(roadSt);
check('1 格未开垦林地：绿地率 = round(1/25×100)=4', roadSt.green === 4, String(roadSt.green));

/* 11.4 地价：海面恒 0；陆地钳在 6~180；海岸 +16、沙滩 +4 的加成可复算 */
const valSt = gridMap(5, 5);
CM.tileAt(valSt, 0, 2).coast = true;        // 临海草地：与 (4,2) 同距厅 2 格
CM.tileAt(valSt, 2, 0).terrain = 'beach';   // 沙滩但不临海
CM.sim.recompute(valSt);
let landRangeOk = true;
for (const t of valSt.tiles) {
  if (t.terrain === 'sea') { if (t.value !== 0) landRangeOk = false; }
  else if (t.value < 6 || t.value > 180) landRangeOk = false;
}
check('海面地价恒为 0', CM.tileAt(seaSt, 0, 0).value === 0);
check('所有陆地地价落在 [6,180] 钳制区间', landRangeOk);
check('同距厅地块：海岸草地 68、普通草地 52，差恰为海岸加成 16',
  CM.tileAt(valSt, 0, 2).value === 68 && CM.tileAt(valSt, 4, 2).value === 52,
  CM.tileAt(valSt, 0, 2).value + ' vs ' + CM.tileAt(valSt, 4, 2).value);
check('不临海沙滩在普通地价上 +4（56）', CM.tileAt(valSt, 2, 0).value === 56,
  String(CM.tileAt(valSt, 2, 0).value));

/* 11.5 私人建筑：不通路不运转；通路但缺水电同样不 active、不计容量 */
const bldSt = gridMap(5, 5);
CM.tileAt(bldSt, 2, 1).road = true;                    // 唯一一条连通路
CM.tileAt(bldSt, 4, 4).building = { kind: 'R1' };      // 四邻无路
CM.tileAt(bldSt, 1, 1).building = { kind: 'R1' };      // 邻接连通路 (2,1)，但无水电覆盖
CM.sim.recompute(bldSt);
check('不通路住宅 access=false 且不运转',
  CM.tileAt(bldSt, 4, 4).access === false && CM.tileAt(bldSt, 4, 4).building.active === false);
check('通路但缺水电：access=true 仍 active=false',
  CM.tileAt(bldSt, 1, 1).access === true && CM.tileAt(bldSt, 1, 1).building.active === false);
check('没有 active 住宅时容量与住宅数不计入', bldSt.capacity === 0 && bldSt.summary.resN === 0);

/* 11.6 幂等：重复 recompute 逐格字段与 summary 完全一致 */
(function recomputeIdempotent() {
  function snap() {
    return roadSt.tiles.map(function (t) {
      return [t.access, t.roadConn, t.pollution, t.value, JSON.stringify(t.cov)].join('|');
    }).concat(JSON.stringify(roadSt.summary));
  }
  const before = snap();
  CM.sim.recompute(roadSt);
  check('recompute 重复执行逐格字段与 summary 一致（幂等）', eq(before, snap()));
})();
if (failures) { console.log('回归失败 ' + failures + ' 项'); process.exit(1); }
console.log('全部通过：日历/时钟/评分、util/defs 工具函数、地图生成与查询辅助共 ' + total + ' 项断言均符合预期');