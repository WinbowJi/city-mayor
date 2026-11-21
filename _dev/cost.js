const fs=require('fs'),vm=require('vm'),nodePath=require('path');
const ctx={window:{},console,Math,Date,JSON}; ctx.window.window=ctx.window; vm.createContext(ctx);
['util','defs','mapgen','sim'].forEach(f=>vm.runInContext(fs.readFileSync(nodePath.join(__dirname,'..','js',f+'.js'),'utf8'),ctx,{filename:f+'.js'}));
const CM=ctx.window.CM;
const m = CM.mapgen('20261115',24,24);
const st = {tiles:m.tiles,W:m.W,H:m.H,hall:m.hall,seed:m.seed};
CM.recomputeDepths(st);
// 造价阶梯
const byDepth = {};
m.tiles.filter(t=>t.terrain==='sea').forEach(t=>{ (byDepth[t.seaDepth]=byDepth[t.seaDepth]||[]).push(CM.reclaimCost(t)); });
console.log('填海造价（按原始深度）:');
Object.keys(byDepth).sort((a,b)=>a-b).forEach(d=>{
  const c=byDepth[d][0];
  console.log('  深度 '+d+' → ¥'+c+'  （共 '+byDepth[d].length+' 格）');
});
// 模拟连续填海：沿海面向外填 3 格，检查总价是否递增
let seaTile = m.tiles.find(t=>t.terrain==='sea'&&t.seaDepth===0&&CM.landNeighbor(st,t));
let path=[]; 
let cur=seaTile;
for (let i=0;i<3 && cur;i++){
  const cost = CM.reclaimCost(cur);
  path.push({x:cur.x,y:cur.y,seaDepth:cur.seaDepth,cost});
  cur.terrain='reclaimed'; CM.recomputeDepths(st);
  const next = m.tiles.find(t=>t.terrain==='sea'&&CM.landNeighbor(st,t)&&t.x===cur.x-1);
  cur = next;
}
console.log('沿一个方向连续填海 3 格：', JSON.stringify(path));
