/* 种子弹窗开图链接回归：无头 Chrome 打开带查询串与哈希的地址后，
 * 验证弹窗里展示的链接 == 当前地址去查询串/哈希 + start/seed，
 * 不残留原查询参数；复制按钮不抛错并给出反馈；关闭后恢复对局。
 * 用法：node _dev/seed-link.js [index.html 的 file:// URL] [截图名前缀]
 * 失败时退出码 1，并截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9361;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const BASE = process.argv[2] || ('file://' + ROOT.split(path.sep).join('/') + '/index.html');
const SHOT_PREFIX = process.argv[3] || 'seed-link';
const URL_UNDER_TEST = BASE + (BASE.indexOf('?') >= 0 ? '&' : '?') + 'start=manage&seed=8888&from=test#frag';
const EXPECTED = new URL(URL_UNDER_TEST.split(/[?#]/)[0] + '?start=manage&seed=8888').href;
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

    await send('Page.navigate', { url: URL_UNDER_TEST });
    await sleep(1500);
    check('带 start/seed 地址直接开局', await js('!!CM.game.state && String(CM.game.state.seed) === "8888"'));

    await js("CM.$('#btnSeed').click()");
    await sleep(250);
    const modal = await js(`(()=>{
      const root = CM.ui.els.modalRoot;
      const codes = CM.$$('code', root);
      return {
        open: CM.ui.modalOpen === true,
        paused: CM.game.state.paused === true,
        codeCount: codes.length,
        seedText: codes[0] ? codes[0].textContent : null,
        link: codes[1] ? codes[1].textContent : null
      };
    })()`);
    check('点「种子」弹出弹窗', modal.open);
    check('弹窗期间对局暂停', modal.paused);
    check('弹窗内恰有两段 code（种子 + 链接）', modal.codeCount === 2, '实际 ' + modal.codeCount);
    check('种子展示为 8888', modal.seedText === '8888', String(modal.seedText));
    check('开图链接去掉原查询串与哈希', modal.link === EXPECTED, String(modal.link));
    check('开图链接不残留 from=test', String(modal.link).indexOf('from=test') < 0);
    check('开图链接只有一个查询问号', String(modal.link).split('?').length === 2);
    check('开图链接不含哈希', String(modal.link).indexOf('#') < 0);

    await js("CM.$('#seedLink').click()");
    await sleep(250);
    const toast = await js("document.querySelector('#toasts').textContent");
    check('复制按钮给出反馈且不抛错', !!toast && (toast.indexOf('开图链接') >= 0 || toast.indexOf('复制失败') >= 0), String(toast));

    await shot(SHOT_PREFIX);
    await js("CM.$('#seedClose').click()");
    await sleep(150);
    check('关闭弹窗恢复对局', await js('CM.ui.modalOpen === false && CM.game.state.paused === false'));
    check('全程无 console/异常', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('测试执行未抛异常', false, String(e && e.message || e));
  } finally {
    try { ws && ws.close(); } catch (e) { }
    killChromeTree(chrome.pid);
  }

  let failures = 0;
  checks.forEach(c => {
    console.log((c.ok ? '✓ ' : '✗ FAIL ') + c.name + (c.detail ? ' — ' + c.detail : ''));
    if (!c.ok) failures++;
  });
  console.log('共 ' + checks.length + ' 项断言，失败 ' + failures + ' 项');
  process.exit(failures ? 1 : 0);
})();
