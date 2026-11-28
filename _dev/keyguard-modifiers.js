/* 快捷键修饰键守卫回归：Ctrl/Meta/Alt 组合键不得触发游戏快捷键，普通按键照常生效。
 * 真实 Chrome 无头跑，失败时退出码 1，并截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9354;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const URL = 'file://' + ROOT.split(path.sep).join('/') + '/index.html?start=manage&seed=8888';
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

  /* 在页面里派发 keydown，返回速度/工具/视角与默认动作是否被拦截 */
  async function key(init) {
    return js(`(()=>{
      const e = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, ${JSON.stringify(init)}));
      window.dispatchEvent(e);
      return { speed: CM.game.state.speed, tool: CM.game.state.tool, camX: CM.renderer.cam.x, prevented: e.defaultPrevented };
    })()`);
  }

  const checks = [];
  function check(name, cond, detail) {
    checks.push({ name, ok: !!cond, detail: detail === undefined ? '' : detail });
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
    await send('Page.navigate', { url: URL });
    await sleep(1200);

    check('调试入口已开局', await js('!!CM.game.state'), await js('CM.game.state && CM.game.state.seed'));

    /* 1. 普通按键必须生效（守卫不能误伤） */
    check('普通数字键变速', (await key({ key: '2' })).speed === 2);
    check('普通 q 键切开荒工具', (await key({ key: 'q' })).tool === 'clear');
    check('Escape 回到查看工具', (await key({ key: 'Escape' })).tool === 'select');
    const camBeforeD = await js('CM.renderer.cam.x');
    check('普通 d 键平移视角', Math.abs((await key({ key: 'd' })).camX - (camBeforeD - 46)) < 0.001);

    /* 2. 带修饰键的组合键交给浏览器/系统，游戏状态保持不变 */
    await key({ key: '2' });
    check('Ctrl+数字不改变速度', (await key({ key: '3', ctrlKey: true })).speed === 2);
    await key({ key: 'q' });
    check('Ctrl+E 不切到道路工具', (await key({ key: 'e', ctrlKey: true })).tool === 'clear');
    const camBeforeAlt = await js('CM.renderer.cam.x');
    check('Alt+D 不平移视角', (await key({ key: 'd', altKey: true })).camX === camBeforeAlt);
    const ctrlSpace = await key({ key: ' ', ctrlKey: true });
    check('Ctrl+空格不切换暂停', ctrlSpace.speed === 2);
    check('Ctrl+空格不拦截浏览器默认动作', ctrlSpace.prevented === false);
    check('Meta+数字不改变速度', (await key({ key: '5', metaKey: true })).speed === 2);
    const camBeforeCtrlArrow = await js('CM.renderer.cam.x');
    check('Ctrl+方向键不平移视角', (await key({ key: 'ArrowRight', ctrlKey: true })).camX === camBeforeCtrlArrow);

    /* 3. 组合键之后，普通按键依旧生效 */
    check('守卫后普通数字键仍变速', (await key({ key: '3' })).speed === 4);
    check('守卫后普通 e 键仍切工具', (await key({ key: 'e' })).tool === 'road');
    check('守卫后空格仍暂停', (await key({ key: ' ' })).speed === 0);

    check('页面无脚本/控制台报错', errors.length === 0, errors.join(' | '));

    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const shotName = 'keyguard-modifiers-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
      '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds());
    await shot(shotName);

    const failed = checks.filter(c => !c.ok);
    console.log(JSON.stringify({ url: URL, shot: shotName + '.png', checks, errors }, null, 2));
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
