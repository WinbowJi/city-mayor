/* 岛屿版回归自测：真实 Chrome 里验证小岛生成、填海造陆、覆盖、昼夜、存读档 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9351;
const ROOT = 'D:/Projects/city-mayor';
const OUT = path.join(ROOT, '_shots');
const URL_BASE = 'file:///D:/Projects/city-mayor/index.html';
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
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(__dirname, 'profile')}`,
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
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result && r.result.value;
  }
  async function shot(name) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
  }
  async function click(x, y) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(70);
  }
  async function drag(x0, y0, x1, y1, steps) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
    const n = steps || 10;
    for (let i = 1; i <= n; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: x0 + (x1 - x0) * i / n, y: y0 + (y1 - y0) * i / n });
      await sleep(25);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(90);
  }

  const R = {};
  try {
    let target = null;
    for (let i = 0; i < 60; i++) {
      try {
        const list = await httpJson(`http://127.0.0.1:${PORT}/json/list`);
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
    await send('Page.navigate', { url: URL_BASE });
    await sleep(1200);

    R.ready = await js('!!(CM.game && CM.renderer && CM.ui && CM.reclaimCost)');
    /* 开始界面：只有种子；输入种子实时预览岛与地图尺寸 */
    R.noSizeInputUi = await js("!document.querySelector('#mapW') && !document.querySelector('#mapH') && !document.querySelector('#sizePresets')");
    R.seedPreviewDefault = await js("document.querySelector('#seedHint').textContent");
    await js("(()=>{const s=document.querySelector('#seedInput');s.value='8888';s.dispatchEvent(new Event('input'));})()");
    R.seedPreview8888 = await js("document.querySelector('#seedHint').textContent");
    await js("(()=>{const s=document.querySelector('#seedInput');s.value='20261115';s.dispatchEvent(new Event('input'));})()");

    /* 1. 开局：24×24 小岛 */
    await js(`(()=>{document.querySelector('#seedInput').value='20261115';document.querySelector('.mode[data-mode="manage"]').click();document.querySelector('#btnCreateWorld').click();})()`);
    await sleep(700);
    R.island = await js(`(()=>{const st=CM.game.state;
      const sea=st.tiles.filter(t=>t.terrain==='sea').length;
      const beach=st.tiles.filter(t=>t.terrain==='beach').length;
      const land=st.tiles.length-sea;
      const re=st.tiles.filter(t=>t.terrain==='reclaimed').length;
      const hallT=CM.tileAt(st,st.hall.x,st.hall.y);
      return {w:st.W,h:st.H,sea,beach,land,reclaimed:re,landPct:Math.round(land/st.tiles.length*100),
        hallTerrain:hallT.terrain,money:Math.round(st.money),maxDepth:Math.max(...st.tiles.filter(t=>t.terrain==='sea').map(t=>t.depth))};})()`);
    await js('CM.game.setSpeed(0)');
    await shot('isl2-start');

    /* 2. 填海：找一块临陆的浅海 */
    const spot = await js(`(()=>{const st=CM.game.state;
      const landT=st.tiles.find(t=>t.terrain!=='sea'&&CM.seaNeighbor(st,t));
      const seaT=st.tiles.find(t=>t.terrain==='sea'&&t.depth===0&&CM.landNeighbor(st,t));
      if(!seaT)return null;
      const s=CM.renderer.tileScreen(seaT.x,seaT.y);
      const landS=CM.renderer.tileScreen(landT.x,landT.y);
      return {sea:{x:seaT.x,y:seaT.y,s},land:{x:landT.x,y:landT.y,s:landS},cost:CM.reclaimCost(seaT)};})()`);
    R.reclaimTarget = spot;
    await js(`document.querySelector('[data-tool="reclaim"]').click()`);
    R.moneyBefore = await js('Math.round(CM.game.state.money)');
    await click(spot.sea.s.x, spot.sea.s.y);
    R.afterReclaim = await js(`(()=>{const st=CM.game.state;
      const t=CM.tileAt(st,${spot.sea.x},${spot.sea.y});
      return {terrain:t.terrain,cleared:t.cleared,reclaimed:t.reclaimed,depth:t.depth,
        money:Math.round(st.money),reclaimedCount:st.reclaimedCount,depthRecomputed:!st.tiles.some(x=>x.terrain==='sea'&&x.depth<0)};})()`);

    /* 3. 深海不可填：找 depth>=2 的格子点一下，应被拒绝 */
    const deep = await js(`(()=>{const st=CM.game.state;
      const t=st.tiles.find(x=>x.terrain==='sea'&&x.depth>=2&&!CM.landNeighbor(st,x));
      if(!t)return null; const s=CM.renderer.tileScreen(t.x,t.y); return {x:t.x,y:t.y,s,depth:t.depth};})()`);
    R.deepTarget = deep;
    if (deep) {
      await click(deep.s.x, deep.s.y);
      R.afterDeepClick = await js(`(()=>{const st=CM.game.state;const t=CM.tileAt(st,${deep.x},${deep.y});return t.terrain;})()`);
    }

    /* 4. 海面信息面板（点一块尚未填的海） */
    await js(`document.querySelector('[data-tool="select"]').click()`);
    const freshSea = await js(`(()=>{const st=CM.game.state;
      const t=st.tiles.find(x=>x.terrain==='sea'&&x.depth===0&&CM.landNeighbor(st,x));
      if(!t)return null; const s=CM.renderer.tileScreen(t.x,t.y); return {x:t.x,y:t.y,s};})()`);
    if (freshSea) await click(freshSea.s.x, freshSea.s.y);
    R.seaPanel = await js(`(document.querySelector('.ip-title')||{}).textContent`);
    R.seaPanelRows = await js(`(()=>{const r=[...document.querySelectorAll('#infoPanel .row')].map(e=>e.textContent.trim());return r;})()`);
    R.seaBadges = await js(`(()=>{const b=[...document.querySelectorAll('#infoPanel .badge')].map(e=>e.textContent.trim());return b;})()`);

    /* 5. 填海地可以直接修路 */
    await js(`document.querySelector('[data-tool="road"]').click()`);
    await click(spot.sea.s.x, spot.sea.s.y);
    R.roadOnReclaimed = await js(`(()=>{const st=CM.game.state;const t=CM.tileAt(st,${spot.sea.x},${spot.sea.y});return {road:t.road,connected:t.roadConn};})()`);

    /* 6. 陆地常规建设（临陆开荒->划区->水电），跑 200 天 */
    const plan = await js(`(()=>{const st=CM.game.state, H=st.hall;
      const ok=(x,y)=>{const t=CM.tileAt(st,x,y);return t&&t.terrain!=='sea';};
      const scr=(x,y)=>CM.renderer.tileScreen(x,y);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const p=[];
        for(let k=1;k<=4;k++){const x=H.x+dx*k,y=H.y+dy*k; if(!ok(x,y)){p.length=0;break;} p.push({x,y,s:scr(x,y)});}
        if(p.length===4)return p;
      }
      return null;})()`);
    R.route = plan && plan.map(p => [p.x, p.y]);
    if (plan) {
      await js(`document.querySelector('[data-tool="clear"]').click()`);
      for (const p of plan.slice(0, 3)) await click(p.s.x, p.s.y);
      await js(`document.querySelector('[data-tool="road"]').click()`);
      await drag(plan[0].s.x, plan[0].s.y, plan[3].s.x, plan[3].s.y, 12);
      const spots = await js(`(()=>{const st=CM.game.state,out=[];
        const DIRS=[[1,0],[-1,0],[0,1],[0,-1]];
        for(let y=0;y<st.H;y++)for(let x=0;x<st.W;x++){
          const t=CM.tileAt(st,x,y);
          if(!t||t.terrain==='sea'||t.road||t.building)continue;
          if(!DIRS.some(([dx,dy])=>{const o=CM.tileAt(st,x+dx,y+dy);return o&&o.road&&o.roadConn;}))continue;
          out.push({x,y,s:CM.renderer.tileScreen(x,y)});
        }
        return out;})()`);
      await js(`document.querySelector('[data-tool="R1"]').click()`);
      for (const p of spots.slice(0, 4)) await click(p.s.x, p.s.y);
      await js(`document.querySelector('[data-tool="waterSmall"]').click()`);
      if (spots[4]) await click(spots[4].s.x, spots[4].s.y);
      await js(`document.querySelector('[data-tool="wind"]').click()`);
      if (spots[5]) await click(spots[5].s.x, spots[5].s.y);
      R.built = await js(`(()=>{const st=CM.game.state;return {
        roads:st.tiles.filter(t=>t.road).length, conn:st.tiles.filter(t=>t.road&&t.roadConn).length,
        private:st.tiles.filter(t=>t.building&&CM.RES[t.building.kind]).length,
        utils:st.tiles.filter(t=>t.building&&CM.PUB[t.building.kind]).length};})()`);
      R.grown = await js(`(()=>{const st=CM.game.state;for(let i=0;i<200;i++)CM.sim.tick(st);CM.sim.recompute(st);CM.renderer.markTerrain();CM.ui.refresh(st);
        return {day:st.day,pop:Math.round(st.pop),cap:st.capacity,jobs:st.jobs,money:Math.round(st.money),
          sat:Math.round(st.satisfaction),land:st.landArea,sea:st.seaArea,reclaimed:st.reclaimedCount,
          privateB:st.tiles.filter(t=>t.building&&CM.RES[t.building.kind]).length};})()`);
    }

    /* 7. 昼夜截图 */
    await js('CM.game.state.tOfDay=0.45;CM.ui.refresh(CM.game.state)');
    await sleep(300); await shot('isl2-day');
    await js('CM.game.state.tOfDay=0.93;CM.ui.refresh(CM.game.state)');
    await sleep(300); await shot('isl2-night');

    /* 8. 存档往返 */
    R.saveOk = await js(`CM.game.saveGame('s1')`);
    R.loadOk = await js(`CM.game.loadGame('s1')`);
    R.loaded = await js(`(()=>{const st=CM.game.state;return {w:st.W,h:st.H,reclaimed:st.reclaimedCount,day:st.day};})()`);

    /* 9. 大地图 + 另一颗种子 */
    await js('CM.game.toStart()'); await sleep(300);
    await js(`(()=>{document.querySelector('#seedInput').value='8888';document.querySelector('.mode[data-mode="sandbox"]').click();document.querySelector('#btnCreateWorld').click();})()`);
    await sleep(800);
    R.bigMap = await js(`(()=>{const st=CM.game.state;const sea=st.tiles.filter(t=>t.terrain==='sea').length;
      return {w:st.W,h:st.H,sea,land:st.tiles.length-sea,landPct:Math.round((st.tiles.length-sea)/st.tiles.length*100),seed:st.seed,money:st.money};})()`);
    await js('CM.game.setSpeed(0)');
    await shot('isl2-big');

    R.errors = errors;
    console.log(JSON.stringify(R, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ fatal: String(e && e.message || e), errors, R }, null, 2));
  } finally {
    try { ws && ws.close(); } catch (e) { }
    killChromeTree(chrome, path.join(__dirname, 'profile'));
    setTimeout(() => process.exit(0), 400);
  }
})();
