const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9398;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const SITE = 'file:///D:/Projects/telson-games';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function httpJson(url) { return new Promise((res, rej) => { http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej); }); }
(async () => {
  await awaitProfileClear(path.join(__dirname, 'profile'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--remote-debugging-port=' + PORT, '--user-data-dir=' + path.join(__dirname, 'profile'), '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
  let ws, id = 0; const pending = new Map(); const errors = [];
  function send(m, p) { return new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error('timeout ' + m)); } }, 20000); }); }
  async function js(e) { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text); return r.result && r.result.value; }
  const checks = []; function check(n, c, d) { checks.push({ n, ok: !!c, d: d === undefined ? '' : d }); }
  async function shot(name, full) { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!full }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64')); }
  try {
    let target = null;
    for (let i = 0; i < 60; i++) { try { const l = await httpJson('http://127.0.0.1:' + PORT + '/json/list'); target = l.find(t => t.type === 'page'); if (target) break; } catch (e) { } await sleep(250); }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result || {}); return; } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' ')); };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: SITE + '/my-city/guide/index.html' });
    await sleep(900);
    await js("try { localStorage.clear(); } catch (e) {}");
    await send('Page.reload');
    await sleep(1000);
    const base = await js(`(function(){ return { h2: document.querySelectorAll('h2').length, tables: document.querySelectorAll('table').length, toc: document.querySelectorAll('.toc a').length, zh: document.querySelector('h1').textContent }; })()`);
    check('指南页包含 14 个章节与目录', base.h2 >= 14 && base.toc >= 14 && base.tables >= 6, JSON.stringify(base));
    await shot('guide-zh.png');
    await js("document.querySelector('.lang-toggle [data-lang=\"en\"]').click()");
    await sleep(400);
    const en = await js(`(function(){var c=document.body.cloneNode(true);c.querySelectorAll('.lang-toggle,script,style').forEach(function(e){e.remove()});return c.textContent.replace(/telson|games|game\\.telson\\.dev|GitHub|My City|TELSON/g,'');})()`);
    check('英文模式无中文残留', !/[\u4e00-\u9fff]/.test(en), (en.match(/.{0,30}[\u4e00-\u9fff]+.{0,30}/g) || []).slice(0, 8));
    await shot('guide-en.png');
    await js("document.querySelector('.lang-toggle [data-lang=\"zh-TW\"]').click()");
    await sleep(300);
    const tw = await js('document.body.innerText');
    check('繁体模式出现繁体文案', /開局與種子|礦井|旅遊區|市政貸款|數值總表/.test(tw));
    /* 手机视口 */
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(400);
    const mob = await js("({ overflow: document.documentElement.scrollWidth <= innerWidth + 1, tableScroll: Array.prototype.every.call(document.querySelectorAll('.table-wrap'), function(e){ return e.scrollWidth >= e.clientWidth; }) })");
    check('手机视口无横向溢出且表格可横滑', mob.overflow && mob.tableScroll, JSON.stringify(mob));
    await shot('guide-mobile.png');
    /* 首页/介绍页入口 */
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: SITE + '/my-city/index.html' });
    await sleep(900);
    check('我的城市页有玩法指南入口', await js("!!document.querySelector('a[href=\"guide/\"]')"));
    await send('Page.navigate', { url: SITE + '/index.html' });
    await sleep(900);
    check('首页有玩法指南入口', await js("!!document.querySelector('a[href=\"my-city/guide/\"]')"));
    check('全程无异常', errors.length === 0, errors.join(' | '));
    console.log(JSON.stringify({ checks, errors }, null, 2));
    process.exitCode = checks.some(c => !c.ok) ? 1 : 0;
  } catch (e) { console.log(JSON.stringify({ fatal: String(e && e.message || e), checks, errors }, null, 2)); process.exitCode = 1; }
  finally { try { ws && ws.close(); } catch (e) { } killChromeTree(chrome, path.join(__dirname, 'profile')); setTimeout(() => process.exit(process.exitCode || 0), 400); }
})();
