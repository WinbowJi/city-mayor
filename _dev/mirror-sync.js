/* 线上镜像同步回归：主仓库 js/ 与 telson-games 镜像 play/js/ 必须保持一致，
 * 唯一例外是镜像 game.js 额外携带云存档钩子（主仓库保持纯本地）。
 * 无头运行：node _dev/mirror-sync.js [镜像 play 目录]，失败退出码 1。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIRROR = process.argv[2] || path.join(ROOT, '..', 'telson-games', 'my-city', 'play');
const SRC = path.join(ROOT, 'js');
const DST = path.join(MIRROR, 'js');

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function read(f) { return fs.readFileSync(f, 'utf8'); }
function norm(s) { return s.replace(/\r\n/g, '\n'); }

if (!fs.existsSync(DST)) {
  check('镜像 js 目录存在', false, DST);
  process.exit(1);
}

/* 1. 除 game.js 外，浏览器外壳逐文件一致（忽略 CRLF） */
['util.js', 'defs.js', 'mapgen.js', 'sim.js', 'render.js', 'ui.js', 'main.js'].forEach(function (f) {
  const a = norm(read(path.join(SRC, f)));
  const b = norm(read(path.join(DST, f)));
  check(f + ' 与镜像一致', a === b);
});

/* 2. 镜像 game.js 必须保留云存档钩子 */
const mirrorGame = read(path.join(DST, 'game.js'));
const cityGame = read(path.join(SRC, 'game.js'));
['pushCloud', 'loadCloud', 'applyObj', 'MCCloud.rename', 'MCCloud.del'].forEach(function (k) {
  check('镜像 game.js 保留云钩子 ' + k, mirrorGame.indexOf(k) >= 0);
});
check('镜像 game.js 含云存档存储键 data', mirrorGame.indexOf('MCCloud.save') >= 0);
check('主仓库 game.js 保持纯本地（不引用 MCCloud）', cityGame.indexOf('MCCloud') < 0);
check('镜像 game.js 已同步直接建造与新玩法',
  mirrorGame.indexOf('CM.bdef(tool)') >= 0 &&
  mirrorGame.indexOf('CM.ZONES[tool]') < 0 &&
  mirrorGame.indexOf('CM.ZONE_LEVELS[t.zone]') >= 0 &&
  mirrorGame.indexOf("tool === 'tzone'") >= 0 &&
  mirrorGame.indexOf("tool === 'mine'") >= 0 &&
  mirrorGame.indexOf('normalizeState') >= 0 &&
  mirrorGame.indexOf('ensureOffers') >= 0);

if (failures) {
  console.log('\n镜像同步失败 ' + failures + ' 项');
  process.exit(1);
}
console.log('✓ 线上镜像与主仓库引擎同步，云钩子完整');
