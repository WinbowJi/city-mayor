/* askText 嵌套弹窗的暂停态回归：从存档弹窗唤起命名/重命名输入框后，
 * 取消（按钮或 Esc）必须随父弹窗一起解除对局暂停；确认路径则重开存档弹窗并保持暂停。
 * 回归点：askText 曾用 openModal(html, null) 覆盖父弹窗 onClose，取消后游戏卡在暂停态且无弹窗。
 * 真实 Chrome 无头跑，失败时退出码 1，并截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9359;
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
    const world = await js("CM.game.createWorld('回归世界','manage','20261115')");
    check('创建世界成功（供重命名链路使用）', !!(world && world.id), JSON.stringify(world));

    /* 1. 重命名世界 → 取消按钮：弹窗关闭且暂停必须解除 */
    await js('CM.ui.showSave(CM.game.state)');
    check('存档弹窗已打开并暂停对局', await js('CM.ui.modalOpen === true && CM.game.state.paused === true'));
    await js("CM.$('[data-rename]', CM.ui.els.modalRoot).click()");
    check('重命名唤起 askText 输入框', await js("!!CM.$('#askTextInput', CM.ui.els.modalRoot)"));
    await js("CM.$('#askCancel', CM.ui.els.modalRoot).click()");
    check('取消后弹窗关闭', await js('CM.ui.modalOpen === false'));
    check('取消后对局自动恢复运行（回归点）', await js('CM.game.state.paused === false'),
      await js('String(CM.game.state.paused)'));

    /* 2. 重命名世界 → Esc 键：同样要解除暂停 */
    await js('CM.ui.showSave(CM.game.state)');
    await js("CM.$('[data-rename]', CM.ui.els.modalRoot).click()");
    check('Esc 前 askText 已打开', await js("!!CM.$('#askTextInput', CM.ui.els.modalRoot) && CM.ui.modalOpen === true"));
    await js("CM.$('#askTextInput', CM.ui.els.modalRoot).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
    check('Esc 后弹窗关闭', await js('CM.ui.modalOpen === false'));
    check('Esc 后对局自动恢复运行（回归点）', await js('CM.game.state.paused === false'),
      await js('String(CM.game.state.paused)'));

    /* 3. 重命名 → 取消：先造一个命名存档，再走 data-rename 链路 */
    const made = await js("CM.game.createSave('回归测试档')");
    check('命名存档创建成功', !!(made && made.id), JSON.stringify(made));
    await js('CM.ui.showSave(CM.game.state)');
    await js("CM.$('[data-rename]', CM.ui.els.modalRoot).click()");
    check('重命名唤起 askText 输入框', await js("!!CM.$('#askTextInput', CM.ui.els.modalRoot)"));
    await js("var __ime = CM.$('#askTextInput', CM.ui.els.modalRoot); __ime.value = '不应提交'; __ime.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))");
    check('输入法组合回车不提交重命名', await js("CM.ui.modalOpen === true && !!CM.$('#askTextInput', CM.ui.els.modalRoot)"));
    await js("CM.$('#askCancel', CM.ui.els.modalRoot).click()");
    check('重命名取消后弹窗关闭', await js('CM.ui.modalOpen === false'));
    check('重命名取消后对局自动恢复运行（回归点）', await js('CM.game.state.paused === false'),
      await js('String(CM.game.state.paused)'));

    /* 4. 确认路径不回退：输入名字回车后重开存档弹窗，暂停语义保持；最后关闭要恢复运行 */
    await js('CM.ui.showSave(CM.game.state)');
    await js("CM.$('[data-rename]', CM.ui.els.modalRoot).click()");
    await js("var __inp = CM.$('#askTextInput', CM.ui.els.modalRoot); __inp.value = 'askText 回归档'; __inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))");
    check('确认后重开存档弹窗', await js('CM.ui.modalOpen === true && !!CM.$("#svSaveQuit", CM.ui.els.modalRoot)'));
    check('重开后对局保持暂停', await js('CM.game.state.paused === true'));
    check('确认的存档已落盘', await js("CM.game.listSaves().some(function (s) { return s.name === 'askText 回归档'; })"));
    await js("CM.$('#svClose', CM.ui.els.modalRoot).click()");
    check('关闭存档弹窗后恢复运行', await js('CM.ui.modalOpen === false && CM.game.state.paused === false'));

    check('页面无脚本/控制台报错', errors.length === 0, errors.join(' | '));

    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const shotName = 'asktext-pause-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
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