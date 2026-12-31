/* 新玩法网页端 UI 冒烟：新工具栏分组、旅游区/矿井/旅游建筑放置、贷款弹窗，并截图到 _shots/。
 * 无头 Chrome 运行：node _dev/new-ui.js，失败时退出码 1。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9391;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const URL = process.argv[2] || ('file://' + ROOT.split(path.sep).join('/') + '/index.html?start=manage&seed=20261115');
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
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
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
    await sleep(1500);
    await js('CM.game.setSpeed(0)');

    check('开局种子与大地图生效', await js("!!CM.game.state && CM.game.state.seed === '20261115' && CM.game.state.W >= 33"));
    const sidebar = await js("document.querySelector('#toolbar').textContent");
    check('左栏含新分组与建筑', ['矿井', '旅游区', '炼油厂', '炼钢厂', '度假酒店', '物流仓库'].every(function (k) { return sidebar.indexOf(k) >= 0; }));

    const placed = await js(`(function () {
      const st = CM.game.state;
      const land = st.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.building && !t.road && !t.tzone; });
      const coast = land.filter(function (t) { return t.coast && t !== land[0]; });
      const a = land[0], b = coast[0], c = land.filter(function (t) { return t !== a && t !== b; })[0];
      function place(tool, t) {
        const btn = document.querySelector('[data-tool="' + tool + '"]');
        if (!btn) return false;
        btn.click();
        const s = CM.renderer.tileScreen(t.x, t.y);
        CM.renderer.canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, buttons: 1, clientX: s.x, clientY: s.y, bubbles: true, cancelable: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { button: 0, buttons: 0, clientX: s.x, clientY: s.y, bubbles: true }));
        return true;
      }
      const r = {};
      r.mineOk = place('clear', a) && place('mine', a) && a.building && a.building.kind === 'mine';
      r.dep = a.deposit ? CM.depositTypes(a.deposit).map(function (k) { return CM.ORE[k].name; }).join('、') : '';
      r.tzOk = place('tzone', b) && b.tzone;
      r.hotelOk = place('clear', b) && place('hotel', b) && b.building && b.building.kind === 'hotel';
      r.steelOk = place('clear', c) && place('steel', c) && c.building && c.building.kind === 'steel';
      CM.ui.refresh(st);
      r.mine = a.building && a.building.kind;
      r.hotel = b.building && b.building.kind;
      r.tz = b.tzone;
      r.dbg = { hotelBtn: !!document.querySelector('[data-tool="hotel"]'), tool: CM.game.state.tool, cleared: b.cleared, coast: b.coast, money: CM.game.state.money };
      return r;
    })()`);
    check('网页端可建矿井并揭示矿种', placed.mineOk && placed.mine === 'mine' && !!placed.dep, JSON.stringify(placed));
    check('网页端可划旅游区并建酒店', placed.hotelOk && placed.hotel === 'hotel' && placed.tz);
    check('网页端可建炼钢厂', placed.steelOk);
    const mineInfo = await js(`(function () {
      const st = CM.game.state;
      const a = st.tiles.filter(function (t) { return t.building && t.building.kind === 'mine'; })[0];
      CM.game.select(a);
      CM.ui.refresh(st);
      const panel = document.querySelector('#infoPanel');
      const txt = panel ? panel.textContent : '';
      const dep = a.deposit;
      const raw = dep ? Object.keys(dep.ores).some(function (k) { return txt.indexOf(String(Math.floor(dep.ores[k]))) >= 0; }) : false;
      return { txt: txt, raw: raw };
    })()`);
    check('矿井详情卡显示多种矿且不泄露储量', mineInfo.txt.indexOf('地下资源') >= 0 && mineInfo.txt.indexOf('储量未知') >= 0 && mineInfo.txt.indexOf('、') >= 0 && !mineInfo.raw, mineInfo.txt.slice(0, 80));
    const sideText = await js("document.querySelector('#sidepanel').textContent");
    check('财政/产业面板显示贸易与贷款入口', sideText.indexOf('贸易') >= 0 && sideText.indexOf('贷款') >= 0 && await js("!!document.querySelector('#btnLoan')"));

    await js("CM.game.setLayer('tourism'); CM.ui.setLayer('tourism');");
    await sleep(250);
    await shot('new-gameplay-main.png');

    await js("(function () { const st = CM.game.state; const a = st.tiles.filter(function (t) { return t.building && t.building.kind === 'mine'; })[0]; a.building.active = true; const r = st.tiles.filter(function (t) { return t.terrain !== 'sea' && !t.building && !t.road; })[0]; r.road = true; r.cleared = true; st.pop = 10; st.jobs = 20; st.satisfaction = 60; st.scenic = 30; st.tourCap = 100; st.loans = [{ id: 'x', principal: 12000, remaining: 12000, rate: 0.02, term: 12, monthsLeft: 12 }]; })()");
    await js("document.querySelector('#btnBill').click()");
    await sleep(250);
    const bill = await js("(document.querySelector('.modal') || {}).textContent || ''");
    check('完整账单弹窗展示收入/支出/结余/今日产业明细',
      ['收入明细', '支出明细', '本月结余', '今日产业', '人口税', '岗位税', '道路维护', '建筑维护'].every(function (k) { return bill.indexOf(k) >= 0; }), bill.slice(0, 100));
    check('建筑维护合计与逐行明细一致', bill.indexOf('建筑维护（1 座运营中）-¥120') >= 0 && bill.indexOf('矿井 ×1-¥120') >= 0, bill.slice(bill.indexOf('建筑维护'), bill.indexOf('建筑维护') + 90));
    check('道路维护按当前道路格数实时统计', bill.indexOf('道路维护（1 格）-¥5') >= 0, bill.slice(bill.indexOf('道路维护'), bill.indexOf('道路维护') + 120));
    check('收入按当前人口/岗位/旅游实时测算', bill.indexOf('人口税（10 人）+¥80') >= 0 && bill.indexOf('岗位税（20 个岗位）+¥260') >= 0 && bill.indexOf('旅游收入（36 游客）+¥12,960') >= 0, bill.slice(0, 260));
    check('账单口径说明与今日贸易净额', bill.indexOf('实时测算') >= 0 && bill.indexOf('当日快照') >= 0 && bill.indexOf('今日贸易净额') >= 0, bill.slice(0, 80));
    check('贷款月供按当前贷款实时测算', bill.indexOf('贷款月供（1 笔）-¥1,240') >= 0 && bill.indexOf('支出合计-¥1,365') >= 0 && bill.indexOf('月净额+¥11,935') >= 0, bill.slice(bill.indexOf('贷款月供'), bill.indexOf('贷款月供') + 80));
    await shot('new-gameplay-bill.png');
    await js("document.querySelector('#billClose').click()");
    await sleep(150);
    check('关闭完整账单后恢复对局', await js("CM.game.state.paused === false"));

    await js("document.querySelector('#btnLoan').click()");
    await sleep(250);
    const modal = await js("(document.querySelector('.modal') || {}).textContent || ''");
    check('贷款弹窗展示额度/余额/月供与报价按钮', modal.indexOf('贷款') >= 0 && modal.indexOf('借款') >= 0 && modal.indexOf('贷款余额') >= 0 && modal.indexOf('当前月供') >= 0, modal.slice(0, 120));
    await shot('new-gameplay-loan.png');
    await js("CM.ui.closeModal()");

    await js("document.querySelector('#btnMenu').click()");
    await sleep(200);
    check('菜单提供完整账单入口', await js("!!document.querySelector('#mBill')"));
    check('菜单提供站点导航入口', await js("document.querySelectorAll('.menu-links a').length >= 4 && !!document.querySelector('.menu-links a[href=\"https://game.telson.dev/my-city/guide/\"]')"));
    check('桌面自动字体缩放为 100%', await js("parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs')) === 1 && document.documentElement.getAttribute('data-fs-mode') === 'auto'"));
    await js("document.querySelector('#mBill').click()");
    await sleep(200);
    check('从菜单可打开完整账单', await js("(document.querySelector('.modal') || {}).textContent.indexOf('完整账单') >= 0"));
    await js("document.querySelector('#billClose').click()");
    await sleep(150);

    await js("document.querySelector('#btnMenu').click()");
    await sleep(150);
    await js("document.querySelector('#mImmersive').click()");
    await sleep(250);
    check('沉浸模式隐藏顶栏/工具栏/面板/图层条',
      await js("document.body.classList.contains('immersive') && CM.renderer.immersive === true && getComputedStyle(document.querySelector('#topbar')).display === 'none' && getComputedStyle(document.querySelector('#toolbar')).display === 'none' && getComputedStyle(document.querySelector('#sidepanel')).display === 'none' && getComputedStyle(document.querySelector('#layerbar')).display === 'none'"));
    await shot('new-immersive.png');
    await js("document.querySelector('#btnExitImmersive').click()");
    await sleep(200);
    check('点退出沉浸恢复界面', await js("!document.body.classList.contains('immersive') && CM.renderer.immersive === false && getComputedStyle(document.querySelector('#topbar')).display !== 'none'"));
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }))");
    await sleep(150);
    check('快捷键 I 进入沉浸模式', await js("document.body.classList.contains('immersive') === true"));
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(150);
    check('Esc 退出沉浸模式', await js("document.body.classList.contains('immersive') === false"));

    check('全程无 console/异常', errors.length === 0, errors.join(' | '));
    const failed = checks.filter(c => !c.ok);
    console.log(JSON.stringify({ checks, errors }, null, 2));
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
