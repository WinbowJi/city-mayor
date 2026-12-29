/* 玩法说明文案回归：showHelp 的地形描述必须与 TERRAIN 实际种类一致
 * （自然陆地为草地/林地/缓丘/沙滩，四面环海、无河流），且全程无控制台报错。
 * 真实 Chrome 无头跑，失败时退出码 1，并截图到 _shots/。
 * 用法：node _dev/help-text.js [index.html 的 file:// URL] [截图名前缀] */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9356;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const URL = process.argv[2] ||
  'file://' + ROOT.split(path.sep).join('/') + '/index.html?start=manage&seed=8888';
const SHOT_PREFIX = process.argv[3] || 'help-text';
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

    await js('CM.ui.showHelp(CM.game.state)');
    check('玩法说明弹窗已打开', await js('CM.ui.modalOpen === true'));
    const text = await js('CM.ui.els.modalRoot.innerText');

    /* TERRAIN 里可开垦的自然陆地（clearCost>0 排除人工填海地），文案必须逐一点名 */
    const natural = await js('Object.values(CM.TERRAIN).filter(t => t.land && t.clearCost > 0).map(t => t.name)');
    check('自然陆地四种地形均在文案中', natural.every(n => text.indexOf(n) >= 0), natural.join('/'));
    check('文案含缓丘与沙滩的新表述', text.indexOf('缓丘与沙滩') >= 0);
    check('文案不再出现不存在的河流', text.indexOf('河流') < 0);
    check('文案不再使用含糊的水域说法', text.indexOf('水域') < 0);
    check('文案明确海面不能建', text.indexOf('海面不能建') >= 0);
    /* 速度档位文案必须与顶栏实际档位（CM.SPEEDS）同步，防止再次停在旧档位 16× */
    const maxSpeed = await js('CM.SPEEDS[CM.SPEEDS.length - 1]');
    check('速度文案顶格档位与 CM.SPEEDS 一致', text.indexOf(maxSpeed + '×') >= 0, 'max=' + maxSpeed);
    check('速度文案提及自定义倍率', text.indexOf('自定义倍率') >= 0);
    check('速度文案不再停在 16× 旧表述', text.indexOf('2×/4×/8×/16×') < 0);
    check('文案说明任意 32 字符种子', text.indexOf('32') >= 0 && text.indexOf('留空则随机') >= 0);
    check('文案覆盖分类工厂与多矿种矿井', text.indexOf('分类工厂') >= 0 && text.indexOf('矿井') >= 0 && text.indexOf('七种矿脉') >= 0);
    check('文案覆盖旅游区与旅游建筑', text.indexOf('旅游区') >= 0 && text.indexOf('度假酒店') >= 0);
    check('文案覆盖市政贷款与完整账单', text.indexOf('市政贷款') >= 0 && text.indexOf('查看完整账单') >= 0);
    check('页面无脚本/控制台报错', errors.length === 0, errors.join(' | '));

    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const shotName = SHOT_PREFIX + '-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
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
