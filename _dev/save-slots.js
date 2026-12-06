/* 存档槽位边界与损坏自愈回归：索引 200 上限/坏 JSON 自愈/非法条目过滤/悬空槽位描述，
 * 命名规范化（trim、40 字截断、沙盒默认名），serialize/exportGame 契约，
 * loadGame 拒绝矩阵，slotName 兜底，自动档覆盖分支，以及存储配额失败时的回滚。
 * 与 multisave.js 互补：multisave 锁主流程增删改查，本文件只锁边界与容错路径。
 * 无头运行：node _dev/save-slots.js（加载 util/defs/mapgen/sim/game，无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const INDEX_KEY = 'cm_save_index_v2';
function slotKey(id) { return 'cm_save_' + id; }

function makeCtx(ls) {
  const ctx = { window: {}, console, Math, Date, JSON, localStorage: ls, isFinite, isNaN, Number, String, Array, Object };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  ['util', 'defs', 'mapgen', 'sim', 'game'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(nodePath.join(JSDIR, f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  });
  ctx.window.CM.ui = {
    resetHud: function () { }, hideStart: function () { }, setTool: function () { },
    setLayer: function () { }, setSpeed: function () { }, syncBg: function () { },
    refresh: function () { }, toast: function () { }
  };
  ctx.window.CM.renderer = {
    bind: function () { }, markTerrain: function () { },
    canvas: { classList: { toggle: function () { } } }
  };
  return ctx;
}

const mem = new Map();
const localStorage = {
  getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
  setItem: function (k, v) { mem.set(k, String(v)); },
  removeItem: function (k) { mem.delete(k); }
};
const CM = makeCtx(localStorage).window.CM;
const G = CM.game;

let failures = 0, total = 0;
function check(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}

/* ---------- 1. serialize/exportGame 契约：剔除瞬态字段、selectedIdx 映射、版本号 ---------- */
G.state = null;
check('无对局时 serialize 返回 null', G.serialize() === null);
check('无对局时 exportGame 返回 null', G.exportGame() === null);

G.start('manage', '20261115');
let st = G.state;
let obj = G.serialize();
check('序列化载体版本为 v4', obj.v === 4);
check('data 携带地图尺寸与天数', obj.data.W === st.W && obj.data.H === st.H && obj.data.day === 1);
check('瞬态字段 selected/hover 不进存档', !('selected' in obj.data) && !('hover' in obj.data));
check('未选中地块时 selectedIdx = -1', obj.data.selectedIdx === -1);
check('savedAt 是毫秒时间戳', typeof obj.data.savedAt === 'number' && obj.data.savedAt > 0);

const tile = st.tiles[10];
G.select(tile);
obj = G.serialize();
check('选中地块序列化为 y*W+x 索引', obj.data.selectedIdx === tile.y * st.W + tile.x, String(obj.data.selectedIdx));

const exp = JSON.parse(G.exportGame());
check('导出文本带 app 标识且版本一致', exp.app === 'city-mayor' && exp.v === 4 && Array.isArray(exp.data.tiles));

/* ---------- 2. 命名规范化：trim、40 字截断、默认名、未知 id 拒绝 ---------- */
mem.clear();
G.start('sandbox', '20261115');
const s1 = G.createSave('  北城计划  ');
check('存档名首尾空白被 trim', !!s1 && s1.name === '北城计划', s1 && s1.name);
check('手动档 id 以 m_ 开头', s1.id.indexOf('m_') === 0, s1.id);

const longName = new Array(51).join('城'); /* 50 个字符 */
const s2 = G.createSave(longName);
check('超长存档名截断为 40 字', s2.name.length === 40, String(s2.name.length));

const s3 = G.createSave('   ');
check('纯空白名回退沙盒默认命名', s3.name.indexOf('沙盒') === 0 && s3.name.indexOf('第 1 年 1 月') > 0, s3.name);

check('重命名同样 trim', G.renameSave(s1.id, '  新北城  ') === true && G.slotName(s1.id) === '新北城');
check('重命名超长同样截断 40 字', G.renameSave(s1.id, longName) === true && G.slotName(s1.id).length === 40);
check('空名重命名被拒绝', G.renameSave(s1.id, '   ') === false);
check('未登记 id 重命名被拒绝', G.renameSave('m_ghost_zzz', 'x') === false);

/* ---------- 3. 索引 200 上限与非法条目过滤 ---------- */
mem.clear();
const idx205 = [];
for (let i = 0; i < 205; i++) idx205.push({ id: 'e' + i, name: 'n' + i, at: i });
mem.set(INDEX_KEY, JSON.stringify(idx205));
let list = G.listSaves();
check('读取索引截断到 200 条', list.length === 200, String(list.length));
check('截断保留前面的条目（e0 首、e199 末）', list.length === 200 && list[0].id === 'e0' && !!list[199] && list[199].id === 'e199');
check('第 201 条之后被丢弃', !list.some(function (s) { return s.id === 'e200' || s.id === 'e204'; }));
check('写回后索引仍是 200 且改名生效',
  G.renameSave('e5', '改名') === true &&
  JSON.parse(mem.get(INDEX_KEY)).length === 200 &&
  JSON.parse(mem.get(INDEX_KEY)).find(function (e) { return e.id === 'e5'; }).name === '改名');

mem.set(INDEX_KEY, JSON.stringify([{ id: 'ok', name: 'n', at: 1 }, null, { name: 'noid' }, 42, 'x']));
list = G.listSaves();
check('非法索引条目（null/无 id/非对象）被过滤，只留合法项', list.length === 1 && list[0].id === 'ok');

/* ---------- 4. 坏索引自愈与旧三槽迁移 ---------- */
mem.clear();
mem.set(INDEX_KEY, '损坏{不是json');
let healed = null;
let noThrow = true;
try { healed = G.listSaves(); } catch (e) { noThrow = false; }
check('索引坏 JSON 不抛异常且返回空列表', noThrow && Array.isArray(healed) && healed.length === 0);
check('坏索引已被重写为合法空数组', mem.get(INDEX_KEY) === '[]');

G.start('manage', '20261115');
mem.delete(INDEX_KEY);
mem.set(slotKey('s3'), JSON.stringify(G.serialize()));
const migrated = G.listSaves();
check('旧 s3 槽自动迁移进索引', migrated.length === 1 && migrated[0].id === 's3' && migrated[0].name === '存档位 三');
check('迁移后的旧档可正常读取', G.loadGame('s3') === true && G.state.day === 1);

/* ---------- 5. 悬空槽位与损坏存档的描述兜底 ---------- */
mem.clear();
G.start('manage', '20261115');
const dangling = G.createSave('主城');
mem.delete(slotKey(dangling.id)); /* 索引还在、实体已丢 */
const dEntry = G.listSaves().find(function (s) { return s.id === dangling.id; });
check('悬空索引条目标 exists=false 且描述为“空存档位”', dEntry.exists === false && dEntry.desc === '空存档位');

mem.set(INDEX_KEY, JSON.stringify([{ id: 'broken', name: '坏档', at: 0 }]));
mem.set(slotKey('broken'), '{坏 json');
const bEntry = G.listSaves().find(function (s) { return s.id === 'broken'; });
check('损坏存档不崩溃，描述兜底为“存档损坏”', bEntry.exists === true && bEntry.desc === '存档损坏');

/* ---------- 6. 世界槽名与覆盖分支 ---------- */
mem.clear();
G.start('manage', '20261115');
const world = G.createWorld('测试世界', 'manage', '20261115');
check('世界槽名取索引里的名字', G.slotName(world.id) === '测试世界');
check('未知 id 的 slotName 原样返回 id', G.slotName('m_ghost_zzz') === 'm_ghost_zzz');
check('覆盖世界存档落盘', G.overwriteSave(world.id) === true && G.hasSave() === true);
const worldList = G.listSaves();
check('世界列表含当前世界并标记 isCurrent', worldList.length === 1 && worldList[0].id === world.id && worldList[0].isCurrent === true);
G.deleteSave(world.id);
check('删除当前世界后 hasSave 为 false 且 worldId 清空', G.hasSave() === false && G.worldId === null);

/* ---------- 7. loadGame 拒绝矩阵与合法回档 ---------- */
mem.clear();
G.start('manage', '20261115');
st = G.state;
st.day = 77;
st.speed = 0; /* 暂停态 */
check('合法存档写入成功', G.saveGame('good') === true);
G.state = null;

check('读取不存在的 id 返回 false', G.loadGame('no_such_id') === false);
mem.set(slotKey('badjson'), '{oops');
check('坏 JSON 存档被拒绝', G.loadGame('badjson') === false);
mem.set(slotKey('v3old'), JSON.stringify({ v: 3, data: {} }));
check('非 v4 存档被拒绝', G.loadGame('v3old') === false);
const goodRaw = JSON.parse(mem.get(slotKey('good')));
goodRaw.data.tiles = goodRaw.data.tiles.slice(1);
mem.set(slotKey('badsize'), JSON.stringify(goodRaw));
check('地块数与 W×H 不符被拒绝', G.loadGame('badsize') === false);

check('合法存档回档成功且进度/暂停态保留', G.loadGame('good') === true && G.state.day === 77 && G.state.speed === 0);
check('回档后清理 selectedIdx、重置 hover/paused',
  !('selectedIdx' in G.state) && G.state.hover === null && G.state.paused === false);

/* ---------- 8. 存储配额失败：createSave 不落残档、索引失败回滚 ---------- */
/* 8a. localStorage 整体抛异常：store 降级内存并返回 false，创建直接失败 */
const throwAll = {
  getItem: function () { throw new Error('blocked'); },
  setItem: function () { throw new Error('quota'); },
  removeItem: function () { throw new Error('blocked'); }
};
const CTA = makeCtx(throwAll).window.CM;
CTA.game.start('manage', '20261115');
check('存储全失败时 saveGame 返回 false', CTA.game.saveGame('auto') === false);
/* store 设计为 localStorage 抛异常时降级到会话内存（set 返回 false 但同会话仍可读），
 * 所以这里锁“失败显式上报”契约，持久层残留由 8b 的 backing 断言守护。 */
check('存储全失败时 createSave 返回 null（失败显式上报）', CTA.game.createSave('x') === null);

/* 8b. 仅索引键写入失败：实体已写入也必须回滚删除，不留孤儿存档 */
const backing = new Map();
const throwIndex = {
  getItem: function (k) { return backing.has(k) ? backing.get(k) : null; },
  setItem: function (k, v) { if (k === INDEX_KEY) throw new Error('quota'); backing.set(k, String(v)); },
  removeItem: function (k) { backing.delete(k); }
};
const CTB = makeCtx(throwIndex).window.CM;
CTB.game.start('manage', '20261115');
const rb = CTB.game.createSave('回滚档');
let orphan = false;
backing.forEach(function (v, k) { if (k.indexOf('cm_save_m_') === 0) orphan = true; });
check('索引写入失败时 createSave 返回 null', rb === null);
check('失败回滚删掉已写入的实体，无 cm_save_m_ 孤儿键', orphan === false);
let backingLeftovers = 0;
backing.forEach(function (v, k) { if (k === INDEX_KEY || k.indexOf('cm_save_m_') === 0) backingLeftovers++; });
check('回滚后持久层无索引、无实体残留', backingLeftovers === 0, String(backingLeftovers));

if (failures) {
  console.log('\n回归失败 ' + failures + '/' + total + ' 项');
  process.exit(1);
}
console.log('\n全部通过：存档槽位边界与损坏自愈共 ' + total + ' 项断言均符合预期');