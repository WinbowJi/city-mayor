/* 导入校验回归：validateImport 必须拦住损坏地块/越界市政厅/非法地形，
 * 缺 tut 时自动回填；多种子合法导出不得被误杀，且校验本身不得抛异常。
 * 无头运行：node _dev/import-validate.js（加载 util/defs/mapgen/sim/game，无需浏览器） */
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

/* game.js 启动/读档会调用 UI/渲染器，无头环境打桩 */
CM.ui = {
  resetHud: function () { }, hideStart: function () { }, setTool: function () { },
  setLayer: function () { }, setSpeed: function () { }, syncBg: function () { },
  refresh: function () { }, toast: function () { }
};
CM.renderer = {
  bind: function () { }, markTerrain: function () { },
  canvas: { classList: { toggle: function () { } } }
};

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) failures++;
}

/* 走完整 start -> exportGame 链路取一份真实导出文本 */
function realExport(seed) {
  CM.game.start('manage', seed);
  return CM.game.exportGame();
}

/* 1. 合法存档多种子 round-trip：校验通过且能载入，防止结构校验误杀正常存档 */
['20261115', '8888', '1', '42', '31337'].forEach(function (seed) {
  let chk, crashed = false;
  try { chk = CM.game.validateImport(realExport(seed)); }
  catch (e) { crashed = true; chk = { ok: false, reason: e.message }; }
  check('种子 ' + seed + ' 合法导出通过校验', !crashed && chk.ok === true, chk.reason);
  if (chk.ok) {
    let loadOk = true;
    try {
      CM.game.importIntoSlot(chk.st, 'auto');
      loadOk = CM.game.loadGame('auto') === true;
    } catch (e) { loadOk = false; }
    check('种子 ' + seed + ' 导入后可正常载入', loadOk);
  }
});

/* 2. 畸形存档必须被拒，且校验函数自身不得抛异常 */
function expectReject(name, mutate) {
  const obj = JSON.parse(realExport('20261115'));
  mutate(obj.data);
  let chk, threw = false;
  try { chk = CM.game.validateImport(JSON.stringify(obj)); }
  catch (e) { threw = true; chk = { ok: false, reason: e.message }; }
  check(name, !threw && chk.ok === false, chk.reason);
}
expectReject('空地块（null）被拦截', function (d) { d.tiles[7] = null; });
expectReject('地块缺 terrain 被拦截', function (d) { delete d.tiles[7].terrain; });
expectReject('非法地形值被拦截', function (d) { d.tiles[7].terrain = 'lava'; });
expectReject('地块坐标越界被拦截', function (d) { d.tiles[7].x = 999; });
expectReject('地块坐标非数字被拦截', function (d) { d.tiles[7].x = null; });
expectReject('市政厅坐标越界被拦截', function (d) { d.hall = { x: 999, y: 999 }; });
expectReject('市政厅缺 y 坐标被拦截', function (d) { d.hall = { x: 1 }; });
expectReject('地图尺寸不一致被拦截', function (d) { d.tiles.pop(); });
expectReject('缺地图数据被拦截', function (d) { d.W = 0; d.H = 0; d.tiles = []; });

function expectRejectRaw(name, text) {
  let chk, threw = false;
  try { chk = CM.game.validateImport(text); }
  catch (e) { threw = true; chk = { ok: false, reason: e.message }; }
  check(name, !threw && chk.ok === false, chk.reason);
}
expectRejectRaw('非法 JSON 文本被拦截', '{not json');
(function () {
  const obj = JSON.parse(realExport('20261115'));
  obj.v = 3;
  expectRejectRaw('旧版本号存档被拦截', JSON.stringify(obj));
})();

/* 3. 缺 tut/tutDone：通过校验并回填，载入后 tutCheck 不再空指针 */
(function () {
  const obj = JSON.parse(realExport('20261115'));
  delete obj.data.tut;
  delete obj.data.tutDone;
  const chk = CM.game.validateImport(JSON.stringify(obj));
  check('缺 tut 字段仍通过校验', chk.ok === true, chk.reason);
  check('tut 按新局结构回填', !!chk.st.tut && chk.st.tut.step === 0 && chk.st.tut.sawLayer === false);
  check('tutDone 回填为 true', chk.st.tutDone === true);
  let crashed = false;
  try {
    CM.game.importIntoSlot(chk.st, 'auto');
    CM.game.loadGame('auto');
    CM.game.tutCheck();
  } catch (e) { crashed = true; }
  check('回填后 tutCheck 不再崩溃', !crashed);
})();

console.log(failures === 0 ? '全部通过：导入校验拦截畸形结构，合法存档不误杀' : ('存在 ' + failures + ' 项失败'));
process.exit(failures === 0 ? 0 : 1);