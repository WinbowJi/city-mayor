/* 云存档与账号区回归：介绍页账号区合并为单卡片；开始界面世界列表并入云端存档并可点击载入。
 * 无头 Chrome 运行：node _dev/cloud-list.js；失败退出码 1。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const http = require('http');
const path = require('path');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9397;
const HTTP_PORT = 9367;
const ROOT = path.join(__dirname, '..');
const SITE = path.resolve(ROOT, '..', 'telson-games');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function httpJson(url) { return new Promise((res, rej) => { http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej); }); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  let file = path.join(SITE, urlPath === '/' ? 'index.html' : urlPath);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!file.startsWith(SITE) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((resolve, reject) => server.listen(HTTP_PORT, '127.0.0.1', e => e ? reject(e) : resolve()));
  await awaitProfileClear(path.join(__dirname, 'profile'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--remote-debugging-port=' + PORT, '--user-data-dir=' + path.join(__dirname, 'profile'), '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
  let ws, id = 0; const pending = new Map(); const errors = [];
  function send(m, p) { return new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error('timeout ' + m)); } }, 20000); }); }
  async function js(e) { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text); return r.result && r.result.value; }
  const checks = []; function check(n, c, d) { checks.push({ n, ok: !!c, d: d === undefined ? '' : d }); }
  try {
    let target = null;
    for (let i = 0; i < 60; i++) { try { const l = await httpJson('http://127.0.0.1:' + PORT + '/json/list'); target = l.find(t => t.type === 'page'); if (target) break; } catch (e) { } await sleep(250); }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result || {}); return; } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' ')); };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + HTTP_PORT + '/my-city/index.html' });
    await sleep(1200);
    const card = await js("(function(){const a=document.querySelector('#authCard');const b=document.querySelector('#cloudBody');return {cloudCard:!!document.querySelector('#cloudCard'), cards:document.querySelectorAll('#account .card').length, bodyInAuth: !!(a&&b&&a.contains(b)), ticks:document.querySelectorAll('#authCard .ticks li').length};})()");
    check('介绍页账号区合并为单卡片', !card.cloudCard && card.cards === 1 && card.bodyInAuth && card.ticks >= 3, JSON.stringify(card));

    await send('Page.navigate', { url: 'http://127.0.0.1:' + HTTP_PORT + '/my-city/play/index.html' });
    await sleep(1400);
    const list = await js(`(function(){
      CM.game.cloudUser = { username: 'tester' };
      CM.game.cloudSaves = [{ id: 'c1', name: '云端城市', meta: { mode: 'manage', seed: '8888', day: 40, pop: 120 }, updatedAt: Math.floor(Date.now() / 1000), bytes: 2048 }];
      CM.ui.renderWorlds();
      var item = document.querySelector('.world-item[data-world="c1"]');
      return { found: !!item, text: item ? item.textContent : '', count: document.querySelectorAll('.world-item').length };
    })()`);
    check('开始界面世界列表并入云端存档', list.found && list.text.indexOf('云端城市') >= 0 && list.text.indexOf('云端') >= 0, JSON.stringify(list));
    check('云端独有存档的显示名取自云端名称', await js("CM.game.slotName('c1')") === '云端城市', await js("CM.game.slotName('c1')"));
    await js("window.__cl = null; CM.game.loadCloud = function (id) { window.__cl = id; return Promise.resolve(true); };");
    await js("document.querySelector('.world-item[data-world=\"c1\"]').click()");
    await sleep(300);
    const loaded = await js("({id: window.__cl, hidden: document.querySelector('#startScreen').classList.contains('hidden')})");
    check('点击云端存档条目会调用云端读档并进入游戏', loaded.id === 'c1' && loaded.hidden === true, JSON.stringify(loaded));
    const cloudOps = await js(`(function(){
      window.__clren = null; window.__cldel = null;
      MCCloud.rename = function (id, n) { window.__clren = id + ':' + n; return Promise.resolve(); };
      MCCloud.del = function (id) { window.__cldel = id; return Promise.resolve(); };
      var ok = CM.game.renameSave('c1', '云端新名');
      var name = (CM.game.cloudSaves[0] || {}).name;
      CM.game.deleteSave('c1');
      return { ok: ok, name: name, ren: window.__clren, del: window.__cldel, left: CM.game.cloudSaves.length };
    })()`);
    check('云端存档条目可重命名与删除并同步云端', cloudOps.ok === true && cloudOps.name === '云端新名' && cloudOps.ren === 'c1:云端新名' && cloudOps.del === 'c1' && cloudOps.left === 0, JSON.stringify(cloudOps));
    const brokenFallback = await js(`(function(){
      CM.game.cloudUser = { username: 'tester' };
      CM.game.cloudSaves = [{ id: 'c2', name: '云端二号', meta: { mode: 'manage', seed: '7', day: 2, pop: 3 }, updatedAt: Math.floor(Date.now() / 1000), bytes: 100 }];
      localStorage.setItem('cm_save_index_v2', JSON.stringify([{ id: 'c2', name: '旧索引名', at: 1 }]));
      var list = CM.game.listSaves();
      var item = list.find(function (x) { return x.id === 'c2'; });
      localStorage.removeItem('cm_save_index_v2');
      return { exists: !!(item && item.exists), cloud: !!(item && item.cloud), desc: item ? item.desc : '' };
    })()`);
    check('本机只有索引无实体时按云端存档展示', brokenFallback.exists && brokenFallback.cloud && brokenFallback.desc.indexOf('云端') >= 0, JSON.stringify(brokenFallback));

    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + HTTP_PORT + '/my-city/index.html' });
    await sleep(900);
    check('手机视口账号单卡片不横向溢出', await js("document.documentElement.scrollWidth <= innerWidth + 1"));
    check('全程无 console/异常', errors.length === 0, errors.join(' | '));
    console.log(JSON.stringify({ checks, errors }, null, 2));
    process.exitCode = checks.some(c => !c.ok) ? 1 : 0;
  } catch (e) { console.log(JSON.stringify({ fatal: String(e && e.message || e), checks, errors }, null, 2)); process.exitCode = 1; }
  finally { try { ws && ws.close(); } catch (e) { } killChromeTree(chrome, path.join(__dirname, 'profile')); await new Promise(r => server.close(r)); setTimeout(() => process.exit(process.exitCode || 0), 400); }
})();
