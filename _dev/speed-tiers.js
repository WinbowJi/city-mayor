/* 速度档位多处事实源交叉守护无头回归：
 * CM.SPEEDS（defs 契约）必须与 index.html 顶栏按钮、game.js 键盘 0..N 映射、
 * 两个微信壳暴露的档位表、ui.js 帮助文案顶格档位保持一致。
 * 历史教训：help-text 回归曾记录顶栏停在旧档位 16× 的漂移事故，本测试把
 * "同一组档位散落在 4~5 处硬编码" 的同步关系固化为可机检契约。
 * 浏览器壳用 vm 加载 util/defs 取契约常量；其余经源码正则交叉比对。
 * 无头运行：node _dev/speed-tiers.js（无需浏览器），失败时退出码 1。 */
const fs = require('fs'), vm = require('vm'), nodePath = require('path');

const ROOT = nodePath.join(__dirname, '..');
const JSDIR = nodePath.join(ROOT, 'js');

/* ---------- 浏览器壳：window.CM + IIFE，仅需 util/defs 两个常量模块 ---------- */
const ctx = { window: {}, console: console, Math: Math, Date: Date, JSON: JSON,
  Number: Number, String: String, Array: Array, Object: Object, isFinite: isFinite, isNaN: isNaN };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs'].forEach(function (f) {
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

const SPEEDS = CM.SPEEDS;

/* ---------- A. 契约本身的结构约束 ---------- */
check('SPEEDS 为至少两档的数组', Array.isArray(SPEEDS) && SPEEDS.length >= 2, JSON.stringify(SPEEDS));
check('首档为 0（暂停档）', SPEEDS[0] === 0);
check('每档都是有限非负数', SPEEDS.every(function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; }));
check('档位严格递增', SPEEDS.slice(1).every(function (v, i) { return v > SPEEDS[i]; }));
check('正档从 1× 起逐档二倍递增', SPEEDS[1] === 1 &&
  SPEEDS.slice(2).every(function (v, i) { return v === SPEEDS[i + 1] * 2; }), JSON.stringify(SPEEDS));
check('MAX_SPEED 不低于最高内置档且为正数',
  CM.MAX_SPEED >= SPEEDS[SPEEDS.length - 1] && CM.MAX_SPEED > 0, 'MAX_SPEED=' + CM.MAX_SPEED);

/* ---------- B. index.html 顶栏按钮（顺序、数量、文案） ---------- */
const html = fs.readFileSync(nodePath.join(ROOT, 'index.html'), 'utf8');
const htmlSpeeds = (html.match(/data-speed="\d+"/g) || []).map(function (s) {
  return parseInt(s.match(/\d+/)[0], 10);
});
check('顶栏 data-speed 按钮与 CM.SPEEDS 同序同量', eq(htmlSpeeds, SPEEDS), JSON.stringify(htmlSpeeds));

const badLabels = [];
const btnRe = /<button[^>]*data-speed="(\d+)"[^>]*>([\s\S]*?)<\/button>/g;
let bm;
while ((bm = btnRe.exec(html))) {
  const v = parseInt(bm[1], 10), label = bm[2].trim();
  if (v >= 1 && label !== v + '×') badLabels.push(v + '=>"' + label + '"');
}
check('每个正档按钮文案恰为 N×（暂停档允许用图标）', badLabels.length === 0, badLabels.join(', '));

const untitled = [], badTitle = [];
const spRe = /<button[^>]*data-speed="(\d+)"([^>]*)>/g;
let sm;
while ((sm = spRe.exec(html))) {
  const v = parseInt(sm[1], 10);
  const tm = sm[2].match(/title="([^"]*)"/);
  if (!tm || !tm[1].trim()) { untitled.push(v); continue; }
  if (v >= 1) {
    if (!new RegExp('^' + v + '×：').test(tm[1]) || tm[1].indexOf('一天') < 0) badTitle.push(v + '=>"' + tm[1] + '"');
  } else if (tm[1].indexOf('暂停') < 0) {
    badTitle.push(v + '=>"' + tm[1] + '"');
  }
}
check('每个速度按钮都有 title 提示', untitled.length === 0, untitled.join(', '));
check('正档 title 以 N× 开头并说明一天时长；暂停档标明暂停', badTitle.length === 0, badTitle.join(', '));

/* ---------- C. game.js 键盘 0..N-1 → setSpeed 映射 ---------- */
const gameSrc = fs.readFileSync(nodePath.join(JSDIR, 'game.js'), 'utf8');
const keyMap = {};
const keyRe = /if\s*\(\s*e\.key\s*===\s*'(\d)'\s*\)\s*G\.setSpeed\((\d+)\)/g;
let km;
while ((km = keyRe.exec(gameSrc))) keyMap[km[1]] = parseInt(km[2], 10);
const keyDigits = Object.keys(keyMap).sort();
check('键盘变速绑定数量与 SPEEDS 档数一致', keyDigits.length === SPEEDS.length,
  '绑定=' + keyDigits.length + ' 档数=' + SPEEDS.length);
check('按键编号 0..N-1 连续无缺', eq(keyDigits, SPEEDS.map(function (_, i) { return String(i); })), keyDigits.join(','));
check('键盘 0..N-1 映射值逐档等于 SPEEDS',
  eq(keyDigits.map(function (d) { return keyMap[d]; }), SPEEDS));

/* ---------- D. 两个微信壳：小屏只放部分档位，但必须是 SPEEDS 的严格前缀 ---------- */
function extractVArray(relPath, declRe) {
  const src = fs.readFileSync(nodePath.join(ROOT, relPath), 'utf8');
  const m = src.match(declRe);
  if (!m) return null;
  return (m[1].match(/v:\s*\d+/g) || []).map(function (s) { return parseInt(s.split(':')[1], 10); });
}
const miniGameSpeeds = extractVArray(nodePath.join('minigame', 'platform', 'ui-canvas.js'),
  /const speeds\s*=\s*\[([^\]]*)\]/);
const miniProgSpeeds = extractVArray(nodePath.join('miniprogram', 'pages', 'game', 'game.js'),
  /const SPEEDS\s*=\s*\[([^\]]*)\]/);
check('小游戏壳档位表可解析且非空', Array.isArray(miniGameSpeeds) && miniGameSpeeds.length > 0, JSON.stringify(miniGameSpeeds));
check('小程序壳档位表可解析且非空', Array.isArray(miniProgSpeeds) && miniProgSpeeds.length > 0, JSON.stringify(miniProgSpeeds));
check('小游戏壳档位是 SPEEDS 的严格前缀且首档暂停',
  !!miniGameSpeeds && miniGameSpeeds[0] === 0 && eq(miniGameSpeeds, SPEEDS.slice(0, miniGameSpeeds.length)),
  JSON.stringify(miniGameSpeeds));
check('小程序壳档位是 SPEEDS 的严格前缀且首档暂停',
  !!miniProgSpeeds && miniProgSpeeds[0] === 0 && eq(miniProgSpeeds, SPEEDS.slice(0, miniProgSpeeds.length)),
  JSON.stringify(miniProgSpeeds));

/* ---------- E. ui.js 帮助文案顶格档位 = 最高内置档（纯 node 源级守护，免开浏览器） ---------- */
const uiSrc = fs.readFileSync(nodePath.join(JSDIR, 'ui.js'), 'utf8');
const topTier = SPEEDS[SPEEDS.length - 1];
check('帮助文案包含最高档 ' + topTier + '×', uiSrc.indexOf(topTier + '×') >= 0);

if (failures) {
  console.log('\n回归失败 ' + failures + ' 项（共 ' + total + ' 项断言）');
  process.exit(1);
}
console.log('\n全部通过：速度档位契约/顶栏按钮/键盘映射/双移动壳前缀/帮助文案共 ' + total + ' 项断言均符合预期');