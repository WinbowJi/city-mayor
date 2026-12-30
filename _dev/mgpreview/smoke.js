/* mgpreview 浏览器预览壳冒烟：临时静态服务 + Headless Chrome 实际加载。
 * 运行：node _dev/mgpreview/smoke.js；失败退出码 1。 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('../chrome-proc');

const ROOT = path.join(__dirname, '..', '..');
const HOST = '127.0.0.1';
const HTTP_PORT = 9362;
const CDP_PORT = 9363;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE = path.join(os.tmpdir(), 'cm-mgpreview-chrome-profile');
const SHOT = path.join(ROOT, '_shots', 'mgpreview-smoke.png');
const GAME_SHOT = path.join(ROOT, '_shots', 'mgpreview-game.png');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.css': 'text/css; charset=utf-8' };

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(ROOT, urlPath === '/' ? '_dev/mgpreview/index.html' : urlPath);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
function httpJson(url) {
  return new Promise((resolve, reject) => http.get(url, res => {
    let data = '';
    res.on('data', c => data += c);
    res.on('end', () => resolve(JSON.parse(data)));
  }).on('error', reject));
}

(async () => {
  await new Promise((resolve, reject) => server.listen(HTTP_PORT, HOST, e => e ? reject(e) : resolve()));
  await awaitProfileClear(PROFILE, 10000);
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
  let ws, id = 0;
  const pending = new Map();
  const errors = [];
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
      setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 20000);
    });
  }
  async function js(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  }
  let failures = 0;
  function check(name, ok, detail) {
    console.log((ok ? '✓ ' : '✗ FAIL ') + name + (detail ? ' — ' + detail : ''));
    if (!ok) failures++;
  }
  try {
    let target;
    for (let i = 0; i < 80; i++) {
      try { target = (await httpJson(`http://${HOST}:${CDP_PORT}/json/list`)).find(t => t.type === 'page'); if (target) break; } catch (_) {}
      await sleep(250);
    }
    if (!target) throw new Error('Chrome DevTools target not found');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result || {});
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push(d.exception?.description || d.text);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
      }
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://${HOST}:${HTTP_PORT}/_dev/mgpreview/index.html` });
    await sleep(600);
    await js("try { localStorage.clear(); } catch (e) {}");
    await send('Page.reload');
    let state = null;
    for (let i = 0; i < 60; i++) {
      state = await js(`(() => ({ ready: !!window.__mgReady, error: window.__mgError || null,
        hasMc: !!(window.GameGlobal && GameGlobal.__mc),
        buttons: window.GameGlobal?.__mc?.ui?.btns?.length || 0,
        canvas: (() => { const c = document.getElementById('main'); return c ? [c.width, c.height] : null; })() }))()`);
      if (state.ready || state.error) break;
      await sleep(250);
    }
    await sleep(1200);
    state = await js(`(() => ({ ready: !!window.__mgReady, error: window.__mgError || null,
      hasMc: !!(window.GameGlobal && GameGlobal.__mc),
      buttons: window.GameGlobal?.__mc?.ui?.btns?.length || 0,
      canvas: (() => { const c = document.getElementById('main'); return c ? [c.width, c.height] : null; })() }))()`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(SHOT), { recursive: true });
    fs.writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
    check('预览壳标记 ready', state.ready === true);
    check('预览壳无加载错误', !state.error, state.error);
    check('小游戏装配对象存在', state.hasMc === true);
    check('开始界面按钮已上架', state.buttons >= 2, `buttons=${state.buttons}`);
    check('主画布已设置像素尺寸', Array.isArray(state.canvas) && state.canvas[0] > 0 && state.canvas[1] > 0, JSON.stringify(state.canvas));
    console.log('开始界面截图：' + SHOT);
    const manageTarget = await js(`(() => {
      const mc = window.GameGlobal && GameGlobal.__mc;
      const b = mc && mc.ui && mc.ui.btns.find(x => x.id === 'mode-manage');
      if (!b) return null;
      window.prompt = function (title) {
        return String(title || '').indexOf('种子') >= 0 ? '20261227' : '预览冒烟城市';
      };
      return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    })()`);
    check('经营模式按钮提供可点击中心点', !!manageTarget && Number.isFinite(manageTarget.x) && Number.isFinite(manageTarget.y),
      JSON.stringify(manageTarget));
    let playState = null;
    if (manageTarget) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: manageTarget.x, y: manageTarget.y });
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed', x: manageTarget.x, y: manageTarget.y,
        button: 'left', buttons: 1, clickCount: 1
      });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased', x: manageTarget.x, y: manageTarget.y,
        button: 'left', buttons: 0, clickCount: 1
      });
      await sleep(1200);
      playState = await js(`(() => {
        const mc = window.GameGlobal && GameGlobal.__mc;
        const st = mc && mc.G && mc.G.state;
        return {
          inGame: !!st,
          worldId: (mc && mc.G.worldId) || '',
          mode: (st && st.mode) || '',
          day: (st && st.day) || 0
        };
      })()`);
      check('鼠标经预览壳触摸桥接创建并进入经营世界',
        !!playState && playState.inGame === true && !!playState.worldId &&
        playState.mode === 'manage' && playState.day >= 1,
        JSON.stringify(playState));

      const gameShot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(GAME_SHOT, Buffer.from(gameShot.data, 'base64'));
      console.log('游戏内截图：' + GAME_SHOT);

      const billShot = path.join(ROOT, '_shots', 'mgpreview-bill.png');
      const billState = await js(`(() => {
        const mc = window.GameGlobal && GameGlobal.__mc;
        const b = mc && mc.ui && mc.ui.btns.find(x => x.id === 'bill');
        if (!b) return { hasBtn: false };
        b.onTap();
        return { hasBtn: true, billOpen: !!mc.ui.billOpen };
      })()`);
      await sleep(300);
      const billBtns = await js(`(() => {
        const mc = window.GameGlobal && GameGlobal.__mc;
        return mc.ui.btns.map(x => x.id);
      })()`);
      const billCap = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(billShot, Buffer.from(billCap.data, 'base64'));
      check('HUD 账单按钮可打开完整账单面板',
        billState.hasBtn === true && billState.billOpen === true &&
        billBtns.indexOf('bl-ok') >= 0 && billBtns.indexOf('bl-close') >= 0,
        JSON.stringify(billState) + ' btns=' + billBtns.join(','));
      console.log('账单面板截图：' + billShot);

      /* 关闭账单 → 更多抽屉 → 贷款面板 */
      await js(`(() => { const mc = GameGlobal.__mc; const b = mc.ui.btns.find(x => x.id === 'bl-close'); if (b) b.onTap(); })()`);
      await sleep(250);
      const moreOpened = await js(`(() => { const mc = GameGlobal.__mc; const b = mc.ui.btns.find(x => x.id === 'tool-more'); if (!b) return false; b.onTap(); return true; })()`);
      await sleep(250);
      const loanOpened = await js(`(() => { const mc = GameGlobal.__mc; const b = mc.ui.btns.find(x => x.id === 'dr-loan'); if (!b) return false; b.onTap(); return true; })()`);
      await sleep(300);
      const loanState = await js(`(() => {
        const mc = GameGlobal.__mc;
        return { loansOpen: !!mc.ui.loansOpen, ids: mc.ui.btns.map(x => x.id) };
      })()`);
      const loanShot = path.join(ROOT, '_shots', 'mgpreview-loans.png');
      const loanCap = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(loanShot, Buffer.from(loanCap.data, 'base64'));
      check('更多抽屉可进入贷款面板并列出报价',
        moreOpened === true && loanOpened === true && loanState.loansOpen === true &&
        loanState.ids.indexOf('ln-offer-L0_0') >= 0 && loanState.ids.indexOf('ln-close') >= 0,
        JSON.stringify(loanState));
      console.log('贷款面板截图：' + loanShot);

      const beforeBorrow = await js(`(() => {
        const st = GameGlobal.__mc.G.state;
        return { money: st.money, loans: (st.loans || []).length };
      })()`);
      await js(`(() => { const mc = GameGlobal.__mc; const b = mc.ui.btns.find(x => x.id === 'ln-offer-L0_0'); if (b) b.onTap(); })()`);
      await sleep(350);
      const afterBorrow = await js(`(() => {
        const mc = GameGlobal.__mc, st = mc.G.state;
        return { money: st.money, loans: (st.loans || []).length, monthly: Math.round(mc.CM.sim.loanMonthly(st)), ids: mc.ui.btns.map(x => x.id) };
      })()`);
      const activeShot = path.join(ROOT, '_shots', 'mgpreview-loans-active.png');
      const activeCap = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(activeShot, Buffer.from(activeCap.data, 'base64'));
      check('点借款后到账并出现提前还清按钮',
        beforeBorrow.loans === 0 && afterBorrow.loans === 1 && afterBorrow.money > beforeBorrow.money &&
        afterBorrow.monthly > 0 && afterBorrow.ids.indexOf('ln-repay-L0_0') >= 0,
        JSON.stringify({ before: beforeBorrow, after: afterBorrow }));
      await js(`(() => { const mc = GameGlobal.__mc; const b = mc.ui.btns.find(x => x.id.indexOf('ln-repay-') === 0); if (b) b.onTap(); })()`);
      await sleep(350);
      const afterRepay = await js(`(() => {
        const mc = GameGlobal.__mc, st = mc.G.state;
        return { money: st.money, loans: (st.loans || []).length };
      })()`);
      check('提前还清后贷款归零', afterRepay.loans === 0, JSON.stringify(afterRepay));
    }
    check('无 Runtime/console 错误', errors.length === 0, errors.join(' | '));
  } finally {
    if (ws) { try { ws.close(); } catch (_) {} }
    killChromeTree(chrome, PROFILE);
    await new Promise(resolve => server.close(resolve));
  }
  if (failures) process.exit(1);
  console.log('mgpreview 冒烟通过');
})().catch(e => { console.error(e); process.exit(1); });