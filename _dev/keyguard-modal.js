/* 弹窗快捷键守卫回归：modalOpen 期间数字变速/WASD 与方向键平移/QE 切工具一律屏蔽，
 * 空格保持弹窗内屏蔽语义，Escape 改为关闭弹窗（等同继续/关闭按钮）；弹窗关闭后快捷键立即恢复。
 * 真实 Chrome 无头跑，失败时退出码 1，并截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9355;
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
      return { speed: CM.game.state.speed, tool: CM.game.state.tool,
        camX: CM.renderer.cam.x, camY: CM.renderer.cam.y, prevented: e.defaultPrevented };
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

    /* 1. 弹窗之前，普通快捷键必须全部生效（守卫不能误伤） */
    check('普通数字键变速', (await key({ key: '2' })).speed === 2);
    check('普通 q 键切开荒工具', (await key({ key: 'q' })).tool === 'clear');
    check('Escape 回到查看工具', (await key({ key: 'Escape' })).tool === 'select');
    const camBeforeD = await js('CM.renderer.cam.x');
    check('普通 d 键平移视角', Math.abs((await key({ key: 'd' })).camX - (camBeforeD - 46)) < 0.001);

    /* 2. 打开菜单弹窗（showMenu 同时置 paused=true），记录弹窗下的初始状态 */
    await js('CM.ui.showMenu(CM.game.state)');
    check('弹窗已打开', await js('CM.ui.modalOpen === true'));
    check('菜单显示岗位/就业率/满意度/污染/绿地概况',
      await js("(function () { var t = CM.$('.modal').textContent; return ['岗位', '就业率', '满意度', '污染', '绿地', '城市评分'].every(function (k) { return t.indexOf(k) >= 0; }); })()"),
      await js("CM.$('.modal').textContent"));
    const base = await js(`({ speed: CM.game.state.speed, tool: CM.game.state.tool,
      camX: CM.renderer.cam.x, camY: CM.renderer.cam.y })`);

    /* 3. 弹窗期间游戏快捷键全部屏蔽，底层状态一个都不许变 */
    check('弹窗内数字键不改变速度', (await key({ key: '3' })).speed === base.speed);
    check('弹窗内 0 键不改变速度', (await key({ key: '0' })).speed === base.speed);
    check('弹窗内 e 键不切工具', (await key({ key: 'e' })).tool === base.tool);
    check('弹窗内 q 键不切工具', (await key({ key: 'q' })).tool === base.tool);
    const afterD = await key({ key: 'd' });
    check('弹窗内 d 键不平移视角', afterD.camX === base.camX && afterD.camY === base.camY);
    const afterArrow = await key({ key: 'ArrowRight' });
    check('弹窗内方向键不平移视角', afterArrow.camX === base.camX && afterArrow.camY === base.camY);
    const afterW = await key({ key: 'w' });
    check('弹窗内 w 键不平移视角', afterW.camX === base.camX && afterW.camY === base.camY);

    /* 4. 空格维持弹窗屏蔽语义；Escape 改为关闭弹窗并恢复运行（等同“继续游戏”按钮） */
    const spaceInModal = await key({ key: ' ' });
    check('弹窗内空格拦截页面默认动作', spaceInModal.prevented === true);
    check('弹窗内空格不改变速度', spaceInModal.speed === base.speed);
    check('空格后弹窗仍保持打开', await js('CM.ui.modalOpen === true'));
    const toolBeforeEsc = await js('CM.game.state.tool');
    const pausedBeforeEsc = await js('CM.game.state.paused');
    const escInModal = await key({ key: 'Escape' });
    check('弹窗内 Escape 关闭弹窗', await js('CM.ui.modalOpen === false'));
    check('弹窗内 Escape 不切工具', escInModal.tool === toolBeforeEsc);
    check('Esc 关弹窗后自动恢复运行',
      pausedBeforeEsc === true && await js('CM.game.state.paused === false'));

    /* 5. 弹窗关闭后快捷键立即恢复 */
    check('关窗后数字键恢复变速', (await key({ key: '3' })).speed === 4);
    check('关窗后 e 键恢复切工具', (await key({ key: 'e' })).tool === 'road');
    const camAfterModal = await js('CM.renderer.cam.x');
    check('关窗后 d 键恢复平移', Math.abs((await key({ key: 'd' })).camX - (camAfterModal - 46)) < 0.001);

    /* 6. 开始界面（无对局）弹窗也能 Esc 关闭：覆盖 st 判空之前的监听路径 */
    await js('CM.game.toStart()');
    check('已回到开始界面（无对局）', await js('CM.game.state === null'));
    await js('CM.ui.showSave(null)');
    check('开始界面存档弹窗已打开', await js('CM.ui.modalOpen === true'));
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
    check('开始界面弹窗 Esc 可关闭', await js('CM.ui.modalOpen === false'));

    check('页面无脚本/控制台报错', errors.length === 0, errors.join(' | '));

    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const shotName = 'keyguard-modal-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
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
