const fs=require('fs'),vm=require('vm'),nodePath=require('path');
const ctx={window:{},console,Math,Date,JSON}; ctx.window.window=ctx.window; vm.createContext(ctx);
['util','defs','mapgen'].forEach(f=>vm.runInContext(fs.readFileSync(nodePath.join(__dirname,'..','js',f+'.js'),'utf8'),ctx,{filename:f+'.js'}));
const CM=ctx.window.CM;

// 复算种子内部参数，证明尺寸/形状确实由种子导出
function params(seed){
  const rnd = CM.rng((parseInt(seed,10)>>>0) * 7919 + 17);
  const islandR0 = 8 + rnd()*6.5;
  const stretch = 1 + rnd()*0.34;
  const angle = rnd()*Math.PI*2;
  rnd(); rnd();  // cosA/sinA 不消耗 rnd
  // lobes 消耗 8 次
  for(let i=0;i<8;i++) rnd();
  const wobble = 0.018 + rnd()*0.032;
  const beachBand = 0.10 + rnd()*0.05;
  return {islandR0:+islandR0.toFixed(2), stretch:+stretch.toFixed(2), angleDeg:Math.round(angle*180/Math.PI), wobble:+wobble.toFixed(4), beachBand:+beachBand.toFixed(3)};
}

console.log('种子'.padEnd(11)+'岛基准半径'.padEnd(12)+'拉伸'.padEnd(7)+'朝向'.padEnd(7)+'海岸抖动'.padEnd(10)+'沙滩带'.padEnd(9)+'地图'.padEnd(8)+'陆地'.padEnd(7)+'海域'.padEnd(7)+'陆地占比');
for (const s of ['20261115','1','8888','7','99','5','2026','12345','42','31337']){
  const p = params(s);
  const m = CM.mapgen(s);
  console.log(s.padEnd(11)+String(p.islandR0).padEnd(12)+String(p.stretch).padEnd(7)+(p.angleDeg+'°').padEnd(7)+String(p.wobble).padEnd(10)+String(p.beachBand).padEnd(9)+(m.W+'×'+m.H).padEnd(8)+String(m.landCount).padEnd(7)+String(m.seaCount).padEnd(7)+(Math.round(m.landCount/m.tiles.length*100)+'%'));
}
