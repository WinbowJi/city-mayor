/* 无对局时自定义速度回归：开始界面（CM.game.state === null）下，
 * 通过 Tab 聚焦顶栏速度输入框并回车/改值，不许抛空指针、不许触发全局错误兜底。
 * 对局内的正常自定义速度路径也要继续生效。
 * 真实 Chrome 无头跑，失败时退出码 1，并截图到 _shots/。
 * 用法：node _dev/customspeed-nostate.js [index.html 的 file:// URL] [截图名前缀] */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9357;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const BASE_URL = process.argv[2] ||
  'file://' + ROOT.split(path.sep).join('/') + '/index.html';
const SHOT_PREFIX = process.argv[3] || 'customspeed-nostate';
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

(async () => {
  await awaitProfileClear(path.join(__dirname, 'profile'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + path.join(__dirname, 'profile'),
    '--window-size=1600,900', 'about:blank'
  ], { stdio: 'ignore' });

  let ws, id = 0;
  const pending = new Map();
  const errors = [];
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, { resolve, reject });
      ws.send(JSON.stringify({ id: i, method, params: params || {} }));
      setTimeout(() => { if (pending.has(i)) { pending.delete(i); reject(new Error('timeout ' + method)); } }, 20000);
    });
  }
  async function js(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result && r.result.value;
  }
  async function shot(name) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
  }

  const checks = [];
  function check(name, cond, detail) {
    checks.push({ name, ok: !!cond, detail: detail === undefined ? '' : detail });
  }

  /* 在输入框上触发一次交互，try/catch 兜住监听器同步抛出的异常，返回现场状态 */
  async function fire(value, viaEnter) {
    return js(`(()=>{
      const inp = document.querySelector('#customSpeedInput');
      inp.value = ${JSON.stringify(value)};
      let threw = null;
      try {
        if (${viaEnter}) {
          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        } else {
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } catch (e) { threw = String(e && e.message || e); }
      return { threw: threw, title: document.title, stateNull: CM.game.state === null };
    })()`);
  }

  try {
    let target = null;
    for (let i = 0; i < 60; i++) {
      try {
        const list = await httpJson('http://127.0.0.1:' + PORT + '/json/list');
        target = list.find(t => t.type === 'page');
        if (target) break;
      } catch (e) { }
      await sleep(250);
    }
    if (!target) throw new Error('no target');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result || {});
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' '));
      }
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

    /* ---- A. 开始界面：无对局，速度输入框仍可被 Tab 聚焦 ---- */
    await send('Page.navigate', { url: BASE_URL });
    await sleep(1200);
    check('开始界面无对局', await js('CM.game.state === null'));
    check('速度输入框在 DOM 中', await js("!!document.querySelector('#customSpeedInput')"));

    const errBefore = errors.length;
    const viaChange = await fire('3', false);
    check('无对局 change 不抛空指针', viaChange.threw === null, viaChange.threw);
    check('无对局 change 后仍在开始界面', viaChange.stateNull === true);
    check('无对局 change 不触发 ERR 标题兜底', viaChange.title.indexOf('ERR') !== 0, viaChange.title);

    const viaEnter = await fire('5', true);
    check('无对局回车不抛空指针', viaEnter.threw === null, viaEnter.threw);
    check('无对局回车后仍在开始界面', viaEnter.stateNull === true);
    check('无对局回车不触发 ERR 标题兜底', viaEnter.title.indexOf('ERR') !== 0, viaEnter.title);

    const viaBad = await fire('0', false);
    check('无对局非法值同样不抛异常', viaBad.threw === null, viaBad.threw);
    check('无交互期间无未捕获异常/控制台错误', errors.length === errBefore, errors.slice(errBefore).join(' | '));

    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const shotName = SHOT_PREFIX + '-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
      '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds());
    await shot(shotName);

    /* ---- B. 对局内：正常自定义速度路径不受影响 ---- */
    await send('Page.navigate', { url: BASE_URL + '?start=manage&seed=8888' });
    await sleep(1200);
    check('调试入口已开局', await js('!!CM.game.state'), await js('CM.game.state && CM.game.state.seed'));

    const ok3 = await fire('3', false);
    check('对局内自定义速度生效为 3×', await js('CM.game.state.speed === 3'), await js('CM.game.state.speed'));
    check('对局内交互不抛异常', ok3.threw === null, ok3.threw);

    const okDecimal = await fire('2.5', true);
    check('对局内小数速度生效为 2.5×', await js('Math.abs(CM.game.state.speed - 2.5) < 1e-9'), await js('CM.game.state.speed'));
    check('对局内回车交互不抛异常', okDecimal.threw === null, okDecimal.threw);

    const speedBeforeBad = await js('CM.game.state.speed');
    await js("var __imeSpeed = document.querySelector('#customSpeedInput'); __imeSpeed.value = '5'; __imeSpeed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))");
    await sleep(60);
    check('对局内输入法组合回车不改变速度', await js('CM.game.state.speed === ' + speedBeforeBad), await js('CM.game.state.speed'));
    const okBad = await fire('0', false);
    check('对局内非法值被拒绝且速度不变', await js('CM.game.state.speed === ' + speedBeforeBad));
    check('对局内非法值不抛异常', okBad.threw === null, okBad.threw);

    check('全程无脚本/控制台报错', errors.length === 0, errors.join(' | '));

    const failed = checks.filter(c => !c.ok);
    console.log(JSON.stringify({ url: BASE_URL, shot: shotName + '.png', checks, errors }, null, 2));
    process.exitCode = failed.length ? 1 : 0;
  } catch (e) {
    console.log(JSON.stringify({ fatal: String(e && e.message || e), checks, errors }, null, 2));
    process.exitCode = 1;
  } finally {
    try { ws && ws.close(); } catch (e) { }
    killChromeTree(chrome, path.join(__dirname, 'profile'));
    setTimeout(() => process.exit(process.exitCode || 0), 400);
  }
})();
