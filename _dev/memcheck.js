const { spawn } = require('child_process');
const http = require('http');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const path = require('path');
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT=9357;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function httpJson(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
(async()=>{
 await awaitProfileClear(path.join(__dirname, 'profile2'));
 const chrome=spawn(CHROME,['--headless=new','--disable-gpu','--hide-scrollbars',`--remote-debugging-port=${PORT}`,`--user-data-dir=${path.join(__dirname,'profile2')}`,'--window-size=1600,900','about:blank'],{stdio:'ignore'});
 let ws,id=0;const pend=new Map();
 const send=(m,p)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p||{}}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},30000)});
 const js=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value};
 try{
  let t=null;for(let i=0;i<60;i++){try{const l=await httpJson(`http://127.0.0.1:${PORT}/json/list`);t=l.find(x=>x.type==='page');if(t)break}catch(e){}await sleep(250)}
  ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej});
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(m.error.message)):p.res(m.result||{})}};
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:'file:///D:/Projects/city-mayor/index.html?start=sandbox&seed=20261115'});
  await sleep(1600);
  // 跑完一整天（12 档 × 多次），检查缓存键数量与画布内存
  const r1 = await js(`new Promise(res=>{
    const st=CM.game.state; let n=0;
    const t0=performance.now();
    function step(){ // 手动推进时刻并渲染一帧
      st.tOfDay = (st.tOfDay + 1/240) % 1;
      CM.renderer.frame(st, 0.016);
      n++;
      if(n<240 && performance.now()-t0<4000) requestAnimationFrame(step); else res({frames:n, cacheKeys:Object.keys(CM.renderer.cache||{}).length, caches:Object.keys(CM.renderer.cache||{})});
    }
    requestAnimationFrame(step);
  })`);
  console.log(JSON.stringify(r1));
  const r2 = await js(`(()=>{const c=CM.renderer.cache||{};return {
    keys:Object.keys(c),
    bgW:c.bg?c.bg.width:0, bgH:c.bg?c.bg.height:0,
    vigW:c.vignette?c.vignette.width:0,
    approxMB:+(((c.bg?c.bg.width*c.bg.height:0)+(c.vignette?c.vignette.width*c.vignette.height:0))*4/1048576).toFixed(2),
    slabCachedKeys:Object.keys(c).filter(k=>k.indexOf('slabBg')===0).length};})()`);
  console.log(JSON.stringify(r2));
 }catch(e){console.log('FATAL '+e.message)}finally{try{ws&&ws.close()}catch(e){};killChromeTree(chrome, path.join(__dirname, 'profile2'));setTimeout(()=>process.exit(0),300)}
})();
