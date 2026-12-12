/* 性能探针：纯 JS 帧成本（不经 rAF，避免 headless 合成器限制） */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9356;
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
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, { resolve, reject });
      ws.send(JSON.stringify({ id: i, method, params: params || {} }));
      setTimeout(() => { if (pending.has(i)) { pending.delete(i); reject(new Error('timeout ' + method)); } }, 60000);
    });
  }
  async function js(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result && r.result.value;
  }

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
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result || {});
      }
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

    const cases = [
      { seed: '777', label: '最大岛' },
      { seed: '20261115', label: '默认岛' }
    ];
    const out = [];
    for (const c of cases) {
      await send('Page.navigate', { url: 'file:///D:/Projects/city-mayor/index.html?start=sandbox&seed=' + c.seed });
      await sleep(1500);

      /* 铺满城市 + 快进 200 天，做“最坏情况”基准 */
      await js(`(()=>{const st=CM.game.state;st.tutDone=true;st.money=9e8;
        for(let y=2;y<st.H-2;y++)for(let x=2;x<st.W-2;x++){const t=CM.tileAt(st,x,y); if(t&&t.terrain!=='sea'){t.cleared=true; if(t.terrain!=='beach')t.terrain='grass';}}
        for(let y=2;y<st.H-2;y++){const t=CM.tileAt(st,Math.floor(st.W/2),y); if(t&&t.terrain!=='sea')t.road=true;}
        const cx=st.hall.x, cy=st.hall.y;
        const put=(x,y,k)=>{const t=CM.tileAt(st,x,y); if(t&&t.terrain!=='sea'&&!t.road){t.cleared=true;t.building={kind:k,active:true,idle:0};}};
        put(cx-3,cy-3,'water'); put(cx+3,cy-3,'power'); put(cx,cy-4,'school2'); put(cx+5,cy+2,'hospital'); put(cx-5,cy+2,'park2');
        for(let y=2;y<st.H-2;y++)for(let x=2;x<st.W-2;x++){const t=CM.tileAt(st,x,y);
          if(!t||t.terrain==='sea'||t.road||t.building)continue;
          if(Math.abs(x-cx)+Math.abs(y-cy)>14)continue;
          t.cleared=true; t.building={kind:y<cy?'R1':'C1',active:true,idle:0};}
        CM.sim.recompute(st); for(let i=0;i<200;i++)CM.sim.tick(st);
        CM.renderer.markTerrain(); CM.ui.refresh(st);})()`);
      await sleep(500);

      const info = await js(`(()=>{const st=CM.game.state;return {
        w:st.W,h:st.H,tiles:st.tiles.length,
        buildings:st.tiles.filter(t=>t.building).length,
        roads:st.tiles.filter(t=>t.road).length,
        privateB:st.tiles.filter(t=>t.building&&CM.RES[t.building.kind]).length,
        pop:Math.round(st.pop)};})()`);

      await js('CM.PROFILE = true; CM.renderer.stats = {};');
      const stages = await js(`(()=>{
        const st=CM.game.state;
        for(let i=0;i<20;i++) CM.renderer.frame(st,0.016);
        CM.renderer.stats={};
        for(let i=0;i<80;i++) CM.renderer.frame(st,0.016);
        const s = CM.renderer.takeStats();
        const n = Math.max(1, s.frames);
        const out = {};
        for (const k in s.acc) out[k] = +(s.acc[k]/n).toFixed(2);
        return out;})()`);
      await js('CM.PROFILE = false;');

      /* 纯渲染成本：连续 120 帧 */
      const renderCost = await js(`(()=>{
        const st=CM.game.state;
        for(let i=0;i<10;i++) CM.renderer.frame(st,0.016); // 预热
        const t0=performance.now();
        for(let i=0;i<120;i++) CM.renderer.frame(st,0.016);
        return +((performance.now()-t0)/120).toFixed(2);})()`);

      /* 渲染 + 界面刷新（最坏情况：每帧都刷 UI） */
      const frameWithUi = await js(`(()=>{
        const st=CM.game.state;
        for(let i=0;i<10;i++){CM.renderer.frame(st,0.016);CM.ui.refresh(st);}
        const t0=performance.now();
        for(let i=0;i<120;i++){CM.renderer.frame(st,0.016);CM.ui.refresh(st);}
        return +((performance.now()-t0)/120).toFixed(2);})()`);

      /* 真实光栅化成本（含 getImageData 强制提交） */
      const flushCost = await js(`(()=>{
        const st=CM.game.state;
        for(let i=0;i<10;i++) CM.renderer.frameCost(st,0.016);
        const t0=performance.now();
        for(let i=0;i<40;i++) CM.renderer.frameCost(st,0.016);
        return +((performance.now()-t0)/40).toFixed(2);})()`);

      /* 模拟一天（经济+人口+开发）的成本 */
      const simCost = await js(`(()=>{
        const st=CM.game.state;
        for(let i=0;i<5;i++)CM.sim.tick(st);
        const t0=performance.now();
        for(let i=0;i<60;i++)CM.sim.tick(st);
        return +((performance.now()-t0)/60).toFixed(2);})()`);

      out.push({ label: c.label, seed: c.seed, ...info,
        renderMsPerFrame: renderCost, framePlusUiMs: frameWithUi, rasterFlushMs: flushCost, stagesByFrame: stages,
        simMsPerDay: simCost,
        budget60fps: 16.67 });
    }
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.log('FATAL: ' + (e && e.message || e));
  } finally {
    try { ws && ws.close(); } catch (e) { }
    killChromeTree(chrome, path.join(__dirname, 'profile'));
    setTimeout(() => process.exit(0), 400);
  }
})();
