const fs=require('fs'),vm=require('vm'),nodePath=require('path');
const ctx={window:{},console,Math,Date,JSON}; ctx.window.window=ctx.window; vm.createContext(ctx);
['util','defs','mapgen'].forEach(f=>vm.runInContext(fs.readFileSync(nodePath.join(__dirname,'..','js',f+'.js'),'utf8'),ctx,{filename:f+'.js'}));
const CM=ctx.window.CM;

function draw(seed){
  const m=CM.mapgen(seed); const W=m.W,H=m.H;
  const lines=[];
  for(let y=0;y<H;y++){
    let s='';
    for(let x=0;x<W;x++){
      const t=m.tiles[y*W+x];
      if(t===m.tiles[m.hall.y*W+m.hall.x]) { s+='H'; continue; }
      let ch = t.terrain==='sea'?'~': t.terrain==='beach'?':': t.terrain==='forest'?'T': t.terrain==='hill'?'^':'.';
      s+=ch;
    }
    lines.push(s);
  }
  return {m, lines};
}

for (const seed of ['1','8888','42']){
  const r=draw(seed);
  console.log('='.repeat(r.m.W));
  console.log('种子 '+seed+' → 地图 '+r.m.W+'×'+r.m.H+'，陆地 '+r.m.landCount+' 格（沙滩 '+r.m.beachCount+'）');
  console.log('='.repeat(r.m.W));
  console.log(r.lines.join('\n'));
  console.log('');
}

// 确定性：同种子两次、不同种子
const crypto=require('crypto');
const h1=crypto.createHash('sha256').update(JSON.stringify(CM.mapgen('20261115').tiles)).digest('hex');
const h2=crypto.createHash('sha256').update(JSON.stringify(CM.mapgen('20261115').tiles)).digest('hex');
const h3=crypto.createHash('sha256').update(JSON.stringify(CM.mapgen('20261116').tiles)).digest('hex');
console.log('同种子两次哈希:', h1.slice(0,24), h2.slice(0,24), h1===h2?'一致 ✓':'不一致 ✗');
console.log('邻居种子哈希  :', h3.slice(0,24), h1!==h3?'不同 ✓':'相同 ✗');
