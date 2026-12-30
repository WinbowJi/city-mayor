/* 画笔工具拖出地图边界的回归：道路/区划按住拖拽经过 pick() 返回 null 的屏幕区域
 * （网格外、顶栏/侧栏上方）时不应抛异常，松开后画笔状态正常清理、后续刷地照常生效。
 * 真实 Chrome 无头跑，失败时退出码 1，并截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9358;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const URL = 'file://' + ROOT.split(path.sep).join('/') + '/index.html?start=manage&seed=20261115';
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
    await js('CM.game.setSpeed(0)');
    await js("window.__errs=[];window.addEventListener('error',e=>window.__errs.push(e.message))");

    /* 找一块无建筑无道路的陆地，以及一个 pick() 必返回 null 的网格外屏幕点 */
    const tile = await js(`(()=>{
      const st=CM.game.state;
      const t=st.tiles.find(x=>x.terrain!=='sea'&&!x.building&&!x.road);
      t.cleared=true;
      const s=CM.renderer.tileScreen(t.x,t.y);
      return {x:t.x,y:t.y,s};
    })()`);
    const outside = await js(`(()=>{
      for(let v=0;v<2000;v+=40){ if(CM.renderer.pick(-v,-v)===null) return {x:-v,y:-v}; }
      return {x:-3000,y:-3000};
    })()`);
    check('网格外存在 pick 为 null 的屏幕点', await js('CM.renderer.pick(' + outside.x + ',' + outside.y + ')===null'));

    /* 在页面里派发一组真实鼠标事件（mousedown 在 canvas，move/up 在 window，与游戏监听一致） */
    async function mouse(targetSel, type, x, y, button) {
      return js(`(()=>{
        const el=${targetSel};
        el.dispatchEvent(new MouseEvent('${type}',{button:${button||0},buttons:${type==='mouseup'?0:1},
          clientX:${x},clientY:${y},bubbles:true,cancelable:true}));
      })()`);
    }

    /* 1. 道路工具：在地块上按下，拖到网格外再松开 */
    await js("document.querySelector('[data-tool=\"road\"]').click()");
    await mouse('CM.renderer.canvas', 'mousedown', tile.s.x, tile.s.y);
    check('起点格已铺成道路', await js('CM.tileAt(CM.game.state,' + tile.x + ',' + tile.y + ').road===true'));
    await mouse('window', 'mousemove', outside.x, outside.y);
    check('拖出网格后无脚本异常', (await js('window.__errs.length')) === 0, await js('JSON.stringify(window.__errs)'));
    await mouse('window', 'mouseup', outside.x, outside.y);
    check('松开后画笔拖拽状态已清理', await js('CM.game.drag===null'));

    /* 2. 私营建筑工具再来一轮，确认异常后刷地能力恢复、同样不报错 */
    const tile2 = await js(`(()=>{
      const st=CM.game.state;
      const t=st.tiles.find(x=>x.terrain!=='sea'&&!x.building&&!x.road);
      t.cleared=true;
      const s=CM.renderer.tileScreen(t.x,t.y);
      return {x:t.x,y:t.y,s};
    })()`);
    await js("document.querySelector('[data-tool=\"R1\"]').click()");
    await mouse('CM.renderer.canvas', 'mousedown', tile2.s.x, tile2.s.y);
    await mouse('window', 'mousemove', outside.x, outside.y);
    await mouse('window', 'mouseup', outside.x, outside.y);
    check('建筑拖出网格后无脚本异常', (await js('window.__errs.length')) === 0, await js('JSON.stringify(window.__errs)'));
    check('第二块地刷地照常生效', await js('CM.tileAt(CM.game.state,' + tile2.x + ',' + tile2.y + ').building&&CM.tileAt(CM.game.state,' + tile2.x + ',' + tile2.y + ').building.kind==="R1"'));

    check('CDP 层面无 exceptionThrown / console error', errors.length === 0, errors.join(' | '));

    const stamp = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const shotName = 'paint-drag-out-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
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
