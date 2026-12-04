/* 存档描述与默认命名文本契约无头回归：describeSave（经 listSaves 黑盒观测）的
 * 模式前缀/海岛尺寸/陆地占比/日历/人口取整/种子占位与时间兜底，以及 defaultSaveName
 * （经 createSave/importAsNew 空名回退观测）的完整命名格式。
 * 与 save-slots.js（边界容错）、multisave.js（增删改查主流程）互补：本文件只锁
 * 玩家在存档菜单看到的文案格式，防 UI 文案漂移后菜单描述静默失真。
 * 无头运行：node _dev/save-desc.js（加载 util/defs/mapgen/sim/game，无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const INDEX_KEY = 'cm_save_index_v2';
function slotKey(id) { return 'cm_save_' + id; }

const mem = new Map();
const localStorage = {
  getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
  setItem: function (k, v) { mem.set(k, String(v)); },
  removeItem: function (k) { mem.delete(k); }
};
const ctx = { window: {}, console, Math, Date, JSON, localStorage, isFinite, isNaN, Number, String, Array, Object };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen', 'sim', 'game'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;
CM.ui = {
  resetHud: function () { }, hideStart: function () { }, setTool: function () { },
  setLayer: function () { }, setSpeed: function () { }, syncBg: function () { },
  refresh: function () { }, toast: function () { }
};
CM.renderer = {
  bind: function () { }, markTerrain: function () { },
  canvas: { classList: { toggle: function () { } } }
};
const G = CM.game;

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function find(list, id) { return list.find(function (s) { return s.id === id; }); }
/* zh-CN 24 小时 locale 串在不同 ICU 构建下前缀可能不同，但必然以 HH:MM:SS 收尾 */
const TIME_SUFFIX = /\d{1,2}:\d{2}:\d{2}$/;
/* 默认名墙钟段固定两位补零：MM-DD HH:mm */
const NAME_SUFFIX = /\d{2}-\d{2} \d{2}:\d{2}$/;

/* ---------- 1. describeSave 正常路径：真实对局落盘后经 listSaves 观测 ---------- */
mem.clear();
G.start('manage', '20261115');
let st = G.state;
st.day = 31;                  /* 第 1 年 2 月 1 日 */
st.pop = 12.6;                /* 展示取整为 13 */
G.saveGame('auto');
const landCount = st.tiles.filter(function (t) { return t.terrain !== 'sea'; }).length;
const expectPct = Math.round(landCount / st.tiles.length * 100);
const autoEntry = find(G.listSaves(), 'auto');
const autoDesc = autoEntry.desc;

check('经营档描述以“经营 ·”起头', autoDesc.indexOf('经营 ·') === 0, autoDesc);
check('描述携带海岛尺寸 W×H', autoDesc.indexOf('海岛 ' + st.W + '×' + st.H) !== -1, autoDesc);
check('陆地占比按非海地块实算（' + expectPct + '%）', autoDesc.indexOf('陆地 ' + expectPct + '%') !== -1, autoDesc);
check('日历段取 st.day（第 1 年 2 月 1 日）', autoDesc.indexOf('第 1 年 2 月 1 日') !== -1, autoDesc);
check('人口四舍五入展示（12.6 → 13）', autoDesc.indexOf('人口 13') !== -1, autoDesc);
check('种子值原样展示', autoDesc.indexOf('种子 20261115') !== -1, autoDesc);
check('描述以 24 小时时间串收尾', TIME_SUFFIX.test(autoDesc), autoDesc);
check('自动档条目带 isAuto 标记且走同一套描述格式',
  autoEntry.isAuto === true && autoEntry.exists === true && autoDesc.indexOf('海岛') !== -1);

st.day = 361;                 /* 第 2 年 1 月 1 日 */
const manual = G.createSave('主城');
const manualEntry = find(G.listSaves(), manual.id);
check('手动档 exists=true 且描述跨年日历正确（第 2 年 1 月 1 日）',
  manualEntry.exists === true && manualEntry.desc.indexOf('第 2 年 1 月 1 日') !== -1, manualEntry.desc);

/* ---------- 2. describeSave 边界分支：直接构造原始存档 JSON ---------- */
function craftRaw(id, data) {
  mem.set(slotKey(id), JSON.stringify({ v: 4, data: data }));
  const idx = JSON.parse(mem.get(INDEX_KEY) || '[]');
  idx.unshift({ id: id, name: 'craft-' + id, at: 0 });
  mem.set(INDEX_KEY, JSON.stringify(idx));
}
function grass(x, y) { return { x: x, y: y, terrain: 'grass' }; }

/* 2.1 种子缺失 → 占位符；savedAt 缺失 → Date(0) 兜底不崩溃 */
craftRaw('noseed', {
  W: 2, H: 2, mode: 'manage', day: 1, pop: 0,
  tiles: [grass(0, 0), grass(1, 0), grass(0, 1), grass(1, 1)]
});
const dNoSeed = find(G.listSaves(), 'noseed').desc;
check('种子缺失展示为“种子 —”', dNoSeed.indexOf('种子 —') !== -1, dNoSeed);
check('savedAt 缺失走 Date(0) 兜底，不抛异常且仍以时间串收尾', TIME_SUFFIX.test(dNoSeed), dNoSeed);

/* 2.2 tiles 缺失 → 陆地占比 0%，不解引用崩溃 */
craftRaw('notiles', { W: 2, H: 2, mode: 'manage', day: 1, pop: 0, seed: 7 });
const dNoTiles = find(G.listSaves(), 'notiles').desc;
check('tiles 缺失时陆地占比兜底 0%', dNoTiles.indexOf('陆地 0%') !== -1, dNoTiles);

/* 2.3 沙盒前缀 + 手工 2×2 地图（3 陆 1 海 = 75%）验证占比口径与取整 */
const tiles75 = [grass(0, 0), grass(1, 0), grass(0, 1), { x: 1, y: 1, terrain: 'sea' }];
craftRaw('sb', { W: 2, H: 2, mode: 'sandbox', day: 30, pop: 3.2, seed: null, savedAt: 0, tiles: tiles75 });
const dSb = find(G.listSaves(), 'sb').desc;
check('沙盒档描述以“沙盒 ·”起头', dSb.indexOf('沙盒 ·') === 0, dSb);
check('2×2 中 3 陆 1 海 → 陆地 75%', dSb.indexOf('陆地 75%') !== -1, dSb);
check('尺寸段取存档 W×H（海岛 2×2）', dSb.indexOf('海岛 2×2') !== -1, dSb);
check('手工档人口同样四舍五入（3.2 → 3）', dSb.indexOf('人口 3') !== -1, dSb);

/* ---------- 3. defaultSaveName：空名/纯空白名走默认命名 ---------- */
mem.clear();
G.start('manage', '20261115');
st = G.state;
st.day = 1;
const d1 = G.createSave('');
check('经营空名回退默认名：经营 · 第 1 年 1 月 · MM-DD HH:mm',
  /^经营 · 第 1 年 1 月 · \d{2}-\d{2} \d{2}:\d{2}$/.test(d1.name), d1.name);
check('默认名墙钟段为两位补零的月-日 时:分', NAME_SUFFIX.test(d1.name), d1.name);
check('回退名已写入索引（listSaves 可取回同名）', find(G.listSaves(), d1.id).name === d1.name);

st.day = 31;
const d2 = G.createSave('   ');
check('纯空白名与空名同走默认命名，日历随 st.day（第 1 年 2 月）',
  /^经营 · 第 1 年 2 月 · \d{2}-\d{2} \d{2}:\d{2}$/.test(d2.name), d2.name);

st.day = 361;
const d3 = G.createSave('');
check('跨年后默认名进入第 2 年 1 月', d3.name.indexOf('第 2 年 1 月') !== -1, d3.name);

G.start('sandbox', '20261115');
const d4 = G.createSave('');
check('沙盒空名默认名以“沙盒 ·”起头',
  /^沙盒 · 第 1 年 1 月 · \d{2}-\d{2} \d{2}:\d{2}$/.test(d4.name), d4.name);

/* 3.5 importAsNew 空名同样回退默认命名 */
G.start('manage', '20261115');
const impId = G.importAsNew(G.state, '  ');
const impEntry = find(G.listSaves(), impId);
check('导入时空名同样回退默认命名（经营前缀 + 墙钟后缀）',
  /^经营 · 第 1 年 1 月 · \d{2}-\d{2} \d{2}:\d{2}$/.test(impEntry.name), impEntry.name);

if (failures) {
  console.log('\n回归失败 ' + failures + '/' + total + ' 项');
  process.exit(1);
}
console.log('\n全部通过：存档描述与默认命名文本契约共 ' + total + ' 项断言均符合预期');