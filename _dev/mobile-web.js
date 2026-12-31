/* 手机 / 平板 / 电脑多机型适配回归：布局不溢出、抽屉开关、触屏手势（平移/点击选中/开荒/双指缩放）。
 * 真实 Headless Chrome 跑，失败退出码 1，截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9397;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const BASE = process.argv[2] || ('file://' + ROOT.split(path.sep).join('/') + '/index.html');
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
  async function setViewport(w, h, mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 2 : 1 });
    await sleep(350);
  }
  async function touch(type, pts) {
    await send('Input.dispatchTouchEvent', { type: type, touchPoints: pts.map(function (p, i) { return { x: p.x, y: p.y, id: p.id != null ? p.id : i }; }) });
  }
  const checks = [];
  function check(name, cond, detail) {
    checks.push({ name: name, ok: !!cond, detail: detail === undefined ? '' : detail });
  }
  const noOverflow = `(function(){return document.documentElement.scrollWidth<=innerWidth+1 && document.body.scrollWidth<=innerWidth+1;})()`;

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

    /* ---------- 1. 多尺寸开始界面与游戏内布局 ---------- */
    const sizes = [
      { name: 'desktop-1600', w: 1600, h: 900, mobile: false, mode: 'desktop' },
      { name: 'laptop-1280', w: 1280, h: 800, mobile: false, mode: 'desktop' },
      { name: 'tablet-land-1024', w: 1024, h: 768, mobile: true, mode: 'tablet-land' },
      { name: 'tablet-port-768', w: 768, h: 1024, mobile: true, mode: 'tablet-port' },
      { name: 'phone-390', w: 390, h: 844, mobile: true, mode: 'phone' },
      { name: 'phone-375', w: 375, h: 667, mobile: true, mode: 'phone' },
      { name: 'phone-320', w: 320, h: 568, mobile: true, mode: 'phone' }
    ];
    for (const sz of sizes) {
      await setViewport(sz.w, sz.h, sz.mobile);
      await send('Page.navigate', { url: BASE });
      await sleep(1000);
      const startLay = await js(`(function(){
        const c=document.querySelector('.start-card'); const b=c?c.getBoundingClientRect():null;
        return { overflow: document.documentElement.scrollWidth<=innerWidth+1,
          cardOk: !!b && b.left>=-1 && b.right<=innerWidth+1,
          scrollable: (function(){ const s=document.querySelector('#startScreen'); return s.scrollHeight<=s.clientHeight+2 || getComputedStyle(s).overflowY==='auto' || getComputedStyle(s).overflowY==='scroll'; })() };
      })()`);
      check(sz.name + ' 开始界面不横向溢出且可纵向滚动', startLay.overflow && startLay.cardOk && startLay.scrollable, JSON.stringify(startLay));
      check(sz.name + ' 开始界面提供站点导航入口', await js("document.querySelectorAll('.start-links a').length >= 4 && !!document.querySelector('.start-links a[href=\"https://game.telson.dev/my-city/guide/\"]')"));
      await send('Page.navigate', { url: BASE + '?start=manage&seed=20261115' });
      await sleep(1300);
      await js('CM.game.setSpeed(0)');
      const lay = await js(`(function(){
        const vis = function(sel){ const e=document.querySelector(sel); if(!e) return false; const cs=getComputedStyle(e); return cs.display!=='none' && cs.visibility!=='hidden'; };
        const r = function(sel){ const e=document.querySelector(sel); if(!e) return null; const b=e.getBoundingClientRect(); return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height}; };
        return {
          overflow: document.documentElement.scrollWidth<=innerWidth+1,
          topbar: r('#topbar'), topbarOverflow: document.querySelector('#topbar').scrollWidth<=innerWidth+1,
          toolbar: vis('#toolbar'), side: vis('#sidepanel'),
          btnTools: vis('#btnTools'), btnSide: vis('#btnSide'),
          layer: r('#layerbar'), layerOk: (function(){ const b=document.querySelector('#layerbar').getBoundingClientRect(); return b.left>=-1 && b.right<=innerWidth+1 && b.bottom<=innerHeight+1; })(),
          canvas: [CM.renderer.vw, CM.renderer.vh], ui: CM.renderer.ui
        };
      })()`);
      check(sz.name + ' 页面无横向溢出', lay.overflow && lay.topbarOverflow, JSON.stringify({ overflow: lay.overflow, topbarOverflow: lay.topbarOverflow }));
      check(sz.name + ' 层级条完整落在视口内', lay.layerOk, JSON.stringify(lay.layer));
      if (sz.name === 'phone-390') {
        const fs0 = await js("({v: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs')), mode: document.documentElement.getAttribute('data-fs-mode'), chip: parseFloat(getComputedStyle(document.querySelector('.chip .v')).fontSize)})");
        check(sz.name + ' 自动字体缩放对手机生效', fs0.mode === 'auto' && fs0.v >= 0.84 && fs0.v <= 0.9 && fs0.chip < 13.5, JSON.stringify(fs0));
        const inpFs = await js("parseFloat(getComputedStyle(document.querySelector('#worldNameInput')).fontSize)");
        check(sz.name + ' 输入框字号不低于 16px（避免 iOS 聚焦放大）', inpFs >= 16, String(inpFs));
        await js("document.querySelector('#btnMenu').click()");
        await sleep(150);
        await js("document.querySelector('.fs-opt[data-fs-mode=\"large\"]').click()");
        await sleep(150);
        const fs1 = await js("({v: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs')), mode: document.documentElement.getAttribute('data-fs-mode'), chip: parseFloat(getComputedStyle(document.querySelector('.chip .v')).fontSize), saved: localStorage.getItem('cm_font_mode')})");
        const fsHint = await js("(document.querySelector('#fsHint') || {}).textContent || ''");
        check(sz.name + ' 菜单可手动切换字体大小并保存', fs1.mode === 'large' && Math.abs(fs1.v - 1.15) < 0.01 && fs1.chip > fs0.chip && fs1.saved === 'large' && fsHint.indexOf('115%') >= 0, JSON.stringify(fs1) + ' hint=' + fsHint);
        await js("document.querySelector('.fs-opt[data-fs-mode=\"auto\"]').click()");
        await sleep(120);
        await js("CM.ui.closeModal()");
        await sleep(100);
      }
      if (sz.mode === 'desktop') {
        check(sz.name + ' 桌面显示左工具栏与右侧栏', lay.toolbar && lay.side && !lay.btnTools && !lay.btnSide);
      } else if (sz.mode === 'tablet-land') {
        check(sz.name + ' 平板横屏保留工具栏、侧栏走抽屉按钮', lay.toolbar && !lay.side && !lay.btnTools && lay.btnSide);
      } else if (sz.mode === 'tablet-port') {
        check(sz.name + ' 平板竖屏工具栏与侧栏均走抽屉按钮', !lay.toolbar && !lay.side && lay.btnTools && lay.btnSide);
      } else {
        check(sz.name + ' 手机端工具栏与侧栏默认收起、抽屉按钮可见', !lay.toolbar && !lay.side && lay.btnTools && lay.btnSide);
      }
      if (sz.mode === 'tablet-land') {
        check(sz.name + ' 画布为左侧工具栏留位、右侧不再为侧栏留白', lay.ui.left === 244 && lay.ui.right === 12, JSON.stringify(lay.ui));
      } else if (sz.mode !== 'desktop') {
        check(sz.name + ' 窄屏画布不再为固定侧栏留白', lay.ui.left === 12 && lay.ui.right === 12 && lay.ui.top >= 50, JSON.stringify(lay.ui));
      }
      if (sz.name === 'phone-390' || sz.name === 'tablet-port-768' || sz.name === 'desktop-1600') {
        await shot('mobile-' + sz.name + '.png');
      }
      if (sz.mode === 'tablet-port' || sz.mode === 'phone') {
        /* 工具抽屉 */
        await js("document.querySelector('#btnTools').click()");
        await sleep(200);
        const toolsOpen = await js("getComputedStyle(document.querySelector('#toolbar')).display!=='none' && document.body.classList.contains('tools-open') && getComputedStyle(document.querySelector('#drawerMask')).display!=='none'");
        const tbRect = await js("(function(){const b=document.querySelector('#toolbar').getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom};})()");
        check(sz.name + ' 工具抽屉可打开且在视口内', toolsOpen && tbRect.l >= -1 && tbRect.r <= sz.w + 1 && tbRect.b <= sz.h + 1, JSON.stringify(tbRect));
        if (sz.name === 'phone-390') await shot('mobile-phone-tools.png');
        /* 点工具后自动收起 */
        await js("document.querySelector('#toolbar [data-tool=\"road\"]').click()");
        await sleep(150);
        check(sz.name + ' 选完工具自动收起工具抽屉', await js("!document.body.classList.contains('tools-open') && getComputedStyle(document.querySelector('#toolbar')).display==='none'"));
        /* 面板抽屉 */
        await js("document.querySelector('#btnSide').click()");
        await sleep(200);
        const sideOpen = await js("(function(){const e=document.querySelector('#sidepanel');const cs=getComputedStyle(e);const b=e.getBoundingClientRect();return {vis:cs.display!=='none',l:b.left,r:b.right,w:b.width,open:document.body.classList.contains('side-open')};})()");
        check(sz.name + ' 面板抽屉可打开且在视口内', sideOpen.vis && sideOpen.open && sideOpen.l >= -1 && sideOpen.r <= sz.w + 1 && sideOpen.w <= sz.w, JSON.stringify(sideOpen));
        if (sz.name === 'phone-390') await shot('mobile-phone-side.png');
        if (sz.name === 'phone-390') {
          const dc = await js("(function(){const b=document.querySelector('#drawerClose');const cs=getComputedStyle(b);const r=b.getBoundingClientRect();return {vis:cs.display!=='none',w:r.width,h:r.height,l:r.left,r:r.right};})()");
          check(sz.name + ' 抽屉显示关闭按钮', dc.vis && dc.w >= 40 && dc.h >= 30 && dc.l >= 0 && dc.r <= sz.w + 1, JSON.stringify(dc));
          await js("document.querySelector('#drawerClose').click()");
          await sleep(150);
          check(sz.name + ' 点关闭按钮收起面板抽屉', await js("!document.body.classList.contains('side-open') && getComputedStyle(document.querySelector('#sidepanel')).display==='none' && getComputedStyle(document.querySelector('#drawerClose')).display==='none'"));
        } else {
          await js("document.querySelector('#drawerMask').click()");
          await sleep(150);
          check(sz.name + ' 点遮罩关闭面板抽屉', await js("!document.body.classList.contains('side-open') && getComputedStyle(document.querySelector('#sidepanel')).display==='none'"));
        }
        if (sz.name === 'phone-390') {
          /* 手机端详情卡与菜单/账单弹窗也要落在视口内 */
          await js("(function(){const st=CM.game.state; const t=st.tiles[st.hall.y*st.W+st.hall.x]; CM.game.select(t);})()");
          await sleep(150);
          const ip = await js("(function(){const e=document.querySelector('#infoPanel'); const cs=getComputedStyle(e); const b=e.getBoundingClientRect(); return {vis:cs.display!=='none',l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height};})()");
          check(sz.name + ' 地块详情卡完整落在视口内', ip.vis && ip.l >= -1 && ip.r <= sz.w + 1 && ip.t >= 0 && ip.b <= sz.h + 1, JSON.stringify(ip));
          const closeSize = await js("(function(){const b=document.querySelector('#infoPanel .ip-close').getBoundingClientRect();return {w:b.width,h:b.height};})()");
          check(sz.name + ' 详情卡关闭按钮触控尺寸足够', closeSize.w >= 30 && closeSize.h >= 30, JSON.stringify(closeSize));
          await js("document.querySelector('.ip-close').click()");
          await js("document.querySelector('#btnMenu').click()");
          await sleep(200);
          const mm = await js("(function(){const e=document.querySelector('.modal'); const b=e.getBoundingClientRect(); return {l:b.left,r:b.right,t:b.top,b:b.bottom,sw:e.scrollWidth,cw:e.clientWidth};})()");
          check(sz.name + ' 菜单弹窗不横向溢出且在视口内', mm.l >= -1 && mm.r <= sz.w + 1 && mm.t >= -1 && mm.b <= sz.h + 1 && mm.sw <= mm.cw + 1, JSON.stringify(mm));
          await js("document.querySelector('#mBill').click()");
          await sleep(200);
          const bm = await js("(function(){const e=document.querySelector('.modal'); const b=e.getBoundingClientRect(); return {l:b.left,r:b.right,t:b.top,b:b.bottom,sw:e.scrollWidth,cw:e.clientWidth};})()");
          check(sz.name + ' 完整账单弹窗不横向溢出且在视口内', bm.l >= -1 && bm.r <= sz.w + 1 && bm.t >= -1 && bm.b <= sz.h + 1 && bm.sw <= bm.cw + 1, JSON.stringify(bm));
          await shot('mobile-phone-bill.png');
          await js("document.querySelector('#billClose').click()");
          await sleep(150);
          /* 手机沉浸模式：菜单进入，顶栏隐藏，右上角退出按钮可点 */
          await js("document.querySelector('#btnMenu').click()");
          await sleep(150);
          await js("document.querySelector('#mImmersive').click()");
          await sleep(250);
          const imm = await js("(function(){const b=document.querySelector('#btnExitImmersive').getBoundingClientRect();const cs=getComputedStyle(document.querySelector('#btnExitImmersive'));return {cls:document.body.classList.contains('immersive'),top:getComputedStyle(document.querySelector('#topbar')).display,vis:cs.display!=='none',l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height};})()");
          check(sz.name + ' 沉浸模式隐藏顶栏且退出按钮在视口内', imm.cls && imm.top === 'none' && imm.vis && imm.l >= 0 && imm.r <= sz.w + 1 && imm.t >= 0 && imm.b <= sz.h + 1 && imm.w >= 40 && imm.h >= 30, JSON.stringify(imm));
          await shot('mobile-phone-immersive.png');
          await js("document.querySelector('#btnExitImmersive').click()");
          await sleep(200);
          check(sz.name + ' 点退出沉浸恢复顶栏', await js("!document.body.classList.contains('immersive') && getComputedStyle(document.querySelector('#topbar')).display!=='none'"));
          /* 跨断点旋转：工具抽屉打开时放大到平板宽度应自动收起，缩回手机后工具栏重新隐藏 */
          await js("document.querySelector('#btnTools').click()");
          await sleep(150);
          await setViewport(1024, 768, true);
          await sleep(250);
          check(sz.name + ' 放大到平板宽度后自动收起工具抽屉', await js("!document.body.classList.contains('tools-open') && getComputedStyle(document.querySelector('#toolbar')).display!=='none'"));
          await setViewport(390, 844, true);
          await sleep(250);
          check(sz.name + ' 缩回手机宽度后工具栏重新收起', await js("getComputedStyle(document.querySelector('#toolbar')).display==='none'"));
        }
      }
      if (sz.mode === 'tablet-land') {
        await js("document.querySelector('#btnSide').click()");
        await sleep(200);
        check(sz.name + ' 面板抽屉可打开', await js("document.body.classList.contains('side-open') && getComputedStyle(document.querySelector('#sidepanel')).display!=='none'"));
        await js("document.querySelector('#drawerMask').click()");
      }
    }

    /* ---------- 2. 手机触屏手势 ---------- */
    await setViewport(390, 844, true);
    await send('Page.navigate', { url: BASE + '?start=manage&seed=20261115' });
    await sleep(1300);
    await js('CM.game.setSpeed(0)');
    await js("CM.game.setTool('select')");
    const cam0 = await js('({x:CM.renderer.cam.x,y:CM.renderer.cam.y,zoom:CM.renderer.cam.zoom})');
    await touch('touchStart', [{ x: 195, y: 430, id: 1 }]);
    await touch('touchMove', [{ x: 245, y: 470, id: 1 }]);
    await touch('touchEnd', []);
    await sleep(150);
    const cam1 = await js('({x:CM.renderer.cam.x,y:CM.renderer.cam.y,zoom:CM.renderer.cam.zoom})');
    check('单指拖动平移视角', Math.abs((cam1.x - cam0.x) - 50) < 6 && Math.abs((cam1.y - cam0.y) - 40) < 6, JSON.stringify({ cam0, cam1 }));

    /* 轻触选中市政厅 */
    const hallPos = await js('(function(){const st=CM.game.state;const s=CM.renderer.tileScreen(st.hall.x,st.hall.y);return {x:s.x,y:s.y};})()');
    await touch('touchStart', [{ x: hallPos.x, y: hallPos.y, id: 1 }]);
    await touch('touchEnd', []);
    await sleep(150);
    const sel = await js('(function(){const st=CM.game.state;return st.selected?{x:st.selected.x,y:st.selected.y}:null;})()');
    check('轻触地块选中市政厅', !!sel && sel.x === (await js('CM.game.state.hall.x')) && sel.y === (await js('CM.game.state.hall.y')), JSON.stringify({ hallPos, sel }));

    /* 双指捏合缩放 */
    const z0 = await js('CM.renderer.cam.zoom');
    await touch('touchStart', [{ x: 165, y: 430, id: 1 }, { x: 225, y: 430, id: 2 }]);
    await touch('touchMove', [{ x: 135, y: 430, id: 1 }, { x: 255, y: 430, id: 2 }]);
    await touch('touchEnd', []);
    await sleep(150);
    const z1 = await js('CM.renderer.cam.zoom');
    check('双指捏合放大视角', z1 > z0 * 1.5 && z1 <= 2.6, JSON.stringify({ z0, z1 }));

    /* 触屏开荒：点一块未开荒陆地 */
    await js("CM.game.setTool('clear')");
    const clearTarget = await js(`(function(){
      const st=CM.game.state;
      const top=document.querySelector('#topbar').getBoundingClientRect().bottom+20;
      for (let i=0;i<st.tiles.length;i++){
        const t=st.tiles[i];
        if (t.terrain==='sea'||t.cleared||t.building||t.road) continue;
        const s=CM.renderer.tileScreen(t.x,t.y);
        if (s.x>40 && s.x<innerWidth-40 && s.y>top && s.y<innerHeight-120) return {x:t.x,y:t.y,sx:s.x,sy:s.y};
      }
      return null;
    })()`);
    check('手机视口内存在可开荒陆地', !!clearTarget, JSON.stringify(clearTarget));
    if (clearTarget) {
      await touch('touchStart', [{ x: clearTarget.sx, y: clearTarget.sy, id: 1 }]);
      await touch('touchEnd', []);
      await sleep(150);
      check('触屏点击开荒生效', await js('CM.tileAt(CM.game.state,' + clearTarget.x + ',' + clearTarget.y + ').cleared===true'));
    }
    await shot('mobile-phone-touch.png');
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
