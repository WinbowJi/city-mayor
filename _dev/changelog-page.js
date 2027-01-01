/* 更新日志页回归：GitHub API 读取 / 被阻断时回退本地快照、三语切换、手机视口。
 * 无头 Chrome 运行：node _dev/changelog-page.js；失败退出码 1，截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const http = require('http');
const path = require('path');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9398;
const HTTP_PORT = 9366;
const ROOT = path.join(__dirname, '..');
const SITE = path.resolve(ROOT, '..', 'telson-games');
const OUT = path.join(ROOT, '_shots');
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
  async function shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64')); }
  const checks = []; function check(n, c, d) { checks.push({ n, ok: !!c, d: d === undefined ? '' : d }); }
  try {
    let target = null;
    for (let i = 0; i < 60; i++) { try { const l = await httpJson('http://127.0.0.1:' + PORT + '/json/list'); target = l.find(t => t.type === 'page'); if (target) break; } catch (e) { } await sleep(250); }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result || {}); return; } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' ')); };
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + HTTP_PORT + '/my-city/changelog/' });
    await sleep(3500);
    const live = await js("(function(){return {items:document.querySelectorAll('.cl-item').length,source:document.querySelector('#clSource').textContent,days:document.querySelectorAll('.cl-day').length};})()");
    check('更新日志可加载提交记录（GitHub 或回退快照）', live.items >= 10 && live.days >= 2 && /GitHub|快照/.test(live.source), JSON.stringify(live));
    const upd = await js("(document.querySelector('#clUpdated') || {}).textContent || ''");
    check('更新日志显示最近更新时间', /最近更新：\d{4}/.test(upd), upd);
    await shot('changelog-zh.png');

    /* 阻断 GitHub API，验证本地快照回退 */
    await send('Network.setBlockedURLs', { urls: ['*api.github.com*'] });
    await js("try{sessionStorage.removeItem('cm_changelog_v1')}catch(e){}");
    await send('Page.reload');
    await sleep(2500);
    const fb = await js("(function(){return {items:document.querySelectorAll('.cl-item').length,source:document.querySelector('#clSource').textContent};})()");
    check('GitHub 接口不可用时回退本地快照', fb.items >= 10 && fb.source.indexOf('快照') >= 0, JSON.stringify(fb));

    /* 英文模式动态徽章与静态文案 */
    await js("document.querySelector('.lang-toggle [data-lang=\"en\"]').click()");
    await sleep(300);
    const en = await js("({h1:document.querySelector('h1').textContent, source:document.querySelector('#clSource').textContent, badges:Array.from(document.querySelectorAll('.cl-badge')).slice(0,6).map(function(b){return b.textContent;})})");
    const enUpd = await js("(document.querySelector('#clUpdated') || {}).textContent || ''");
    check('英文模式静态文案与提交徽章切换', en.h1.indexOf('Changelog') >= 0 && /snapshot|GitHub/.test(en.source) && en.badges.every(function (b) { return !/[\u4e00-\u9fff]/.test(b); }) && /Last updated:/.test(enUpd), JSON.stringify(en) + ' upd=' + enUpd);

    /* 手机视口 */
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(400);
    const mob = await js("document.documentElement.scrollWidth <= innerWidth + 1");
    check('手机视口无横向溢出', mob === true);
    await shot('changelog-mobile.png');
    check('全程无 console/异常', errors.length === 0, errors.join(' | '));
    console.log(JSON.stringify({ checks, errors }, null, 2));
    process.exitCode = checks.some(c => !c.ok) ? 1 : 0;
  } catch (e) { console.log(JSON.stringify({ fatal: String(e && e.message || e), checks, errors }, null, 2)); process.exitCode = 1; }
  finally { try { ws && ws.close(); } catch (e) { } killChromeTree(chrome, path.join(__dirname, 'profile')); await new Promise(r => server.close(r)); setTimeout(() => process.exit(process.exitCode || 0), 400); }
})();
