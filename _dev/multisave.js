/* 多存档回归：不限数量命名存档的增删改查 + 旧三槽迁移。
 * 无头运行：node _dev/multisave.js（加载 util/defs/mapgen/sim/game，无需浏览器） */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const JSDIR = nodePath.join(__dirname, '..', 'js');
const mem = new Map();
const localStorage = {
  getItem: function (k) { return mem.has(k) ? mem.get(k) : null; },
  setItem: function (k, v) { mem.set(k, String(v)); },
  removeItem: function (k) { mem.delete(k); }
};
const ctx = { window: {}, console, Math, Date, JSON, localStorage };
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
CM.renderer = { bind: function () { }, canvas: { classList: { toggle: function () { } } } };

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) failures++;
}

const map = CM.mapgen('20261115');
function freshState(day) {
  return {
    v: 4, mode: 'manage', seed: map.seed, W: map.W, H: map.H, hall: map.hall, tiles: map.tiles,
    day: day || 1, tOfDay: 0.28, speed: 1, paused: false, bgRun: false,
    money: 400000, pop: 0, capacity: 0, jobs: 0, employed: 0, labor: 0, unemployment: 0,
    satisfaction: 58, pollution: 0, green: 0, taxRate: 0.1,
    revenue: 0, upkeep: 0, net: 0, demandR: 0.6, demandC: 0.4, demandI: 0.3,
    selected: null, hover: null, tool: 'select', overlay: 'none',
    tut: { step: 0, cleared: 0, sawLayer: false }, tutDone: true,
    summary: { cap: 0, jobs: 0, svcRates: {}, polSources: 0, trees: 0, parks: 0, sea: 0, roads: 0, land: map.W * map.H, reclaimed: 0, coastLand: 0 }
  };
}
const G = CM.game;

/* 1. 干净开局：无存档 */
check('初始无存档', G.listSaves().length === 0);
check('hasSave 为 false', G.hasSave() === false);

/* 2. 旧自动档迁移为普通世界 */
G.state = freshState(10);
G.saveGame('auto');
check('旧自动档写入后 hasSave 为 true', G.hasSave() === true);
const withAuto = G.listSaves();
check('旧自动档迁移成普通世界', withAuto.length === 1 && withAuto[0].id === 'auto' && withAuto[0].name === '旧自动存档' && withAuto[0].isCurrent === false);

/* 3. 连续新建多个命名存档 */
G.state = freshState(30);
const a = G.createSave('北城计划');
G.state = freshState(60);
const b = G.createSave('南城实验');
G.state = freshState(90);
const c = G.createSave('');  /* 空名字走默认命名 */
check('三个手动档创建成功', !!(a && b && c), a && b && c ? a.id + ' / ' + b.id + ' / ' + c.id : 'null');
check('id 互不相同', new Set([a.id, b.id, c.id]).size === 3);
check('空名字回退默认命名（含经营前缀）', c.name.indexOf('经营') === 0, c.name);
const list = G.listSaves();
check('列表长度 = 旧自动档 + 3 个新世界', list.length === 4);
check('新世界排在最前', list[0].id === c.id && list[2].id === a.id);
check('世界名称保留', list[1].name === '南城实验');

/* 4. 读取指定存档恢复对应进度 */
check('读取北城恢复到第 30 天', G.loadGame(a.id) === true && G.state.day === 30);
check('读取南城恢复到第 60 天', G.loadGame(b.id) === true && G.state.day === 60);

/* 5. 覆盖不改变数量与顺序 */
const beforeCount = G.listSaves().length;
G.state = freshState(66);
check('覆盖已有存档成功', G.overwriteSave(b.id) === true);
check('覆盖后数量不变', G.listSaves().length === beforeCount);
check('覆盖内容生效', G.loadGame(b.id) && G.state.day === 66);
check('不能覆盖未登记的 id', G.overwriteSave('m_not_exist_zzzz') === false);

/* 6. 重命名 */
check('重命名成功', G.renameSave(a.id, '北城·二期') === true);
check('新名字出现在列表', G.listSaves().some(function (s) { return s.name === '北城·二期'; }));
check('空名字被拒绝', G.renameSave(a.id, '   ') === false);
check('旧自动档可当普通世界重命名', G.renameSave('auto', '旧自动存档') === true);

/* 7. 删除联动索引 */
G.deleteSave(c.id);
check('删除后数量减一', G.listSaves().length === 3);
check('删除的 id 消失', !G.listSaves().some(function (s) { return s.id === c.id; }));
check('存储键一并清除', mem.get('cm_save_' + c.id) == null);
check('索引里也没有残留', !JSON.parse(mem.get('cm_save_index_v2')).some(function (e) { return e.id === c.id; }));
G.deleteSave('auto');
check('旧自动档可当普通世界删除', !G.listSaves().some(function (s) { return s.id === 'auto'; }) && G.listSaves().length === 2);

/* 8. 旧版固定三槽迁移：预置旧键、不留索引 */
mem.clear();
mem.set('cm_save_s1', JSON.stringify({ v: 4, data: freshState(11) }));
mem.set('cm_save_s2', JSON.stringify({ v: 4, data: freshState(22) }));
const migrated = G.listSaves();
check('两个旧槽被迁移进列表', migrated.length === 2);
check('迁移名称为旧槽位名', migrated[0].name === '存档位 一' && migrated[1].name === '存档位 二');
check('迁移后旧档可读', G.loadGame(migrated[0].id) === true && G.state.day === 11);
check('索引已落盘', Array.isArray(JSON.parse(mem.get('cm_save_index_v2'))));

/* 9. 导入存为新存档 */
const imported = G.importAsNew(freshState(120), '导入的城');
check('导入生成新 id', typeof imported === 'string' && imported.indexOf('m_') === 0);
check('导入档可读且进度正确', G.loadGame(imported) && G.state.day === 120);
check('导入档在列表中', G.listSaves().some(function (s) { return s.name === '导入的城'; }));

/* 10. 旧区划存档迁移：空区划落成 1 档建筑，已有建筑保留并清掉区划标记 */
(function zoneMigration() {
  const st = freshState(50);
  st.tiles = map.tiles.map(function (t) { return Object.assign({}, t); });
  const land = st.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.road && !t.building; });
  land[0].cleared = true; land[0].zone = 'R';
  land[1].cleared = true; land[1].zone = 'C';
  land[2].cleared = true; land[2].zone = 'I';
  land[2].building = { kind: 'I2', active: true, idle: 0 };
  const id = 'migrationzone';
  mem.set('cm_save_' + id, JSON.stringify({ v: 4, data: st }));
  const idx = JSON.parse(mem.get('cm_save_index_v2') || '[]');
  idx.push({ id: id, name: '旧区划城', at: Date.now() });
  mem.set('cm_save_index_v2', JSON.stringify(idx.slice(0, 200)));
  check('旧区划存档可载入', G.loadGame(id) === true);
  check('空区划迁移成对应 1 档建筑',
    G.state.tiles.some(function (t) { return t.building && t.building.kind === 'R1'; }) &&
    G.state.tiles.some(function (t) { return t.building && t.building.kind === 'C1'; }));
  check('迁移后所有 zone 标记已清空', G.state.tiles.every(function (t) { return !t.zone; }));
  check('迁移保留已有建筑并映射旧工业 I2→仓库', G.state.tiles.some(function (t) { return t.building && t.building.kind === 'warehouse'; }));
})();

if (failures) { console.log('\n回归失败 ' + failures + ' 项'); process.exit(1); }
console.log('\n全部通过：多命名存档的建/读/覆盖/改名/删除/旧档迁移/导入均正常');
