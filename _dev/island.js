/* 岛屿版统计：种子决定岛的大小与地图尺寸；检查连通性与确定性 */
const fs = require('fs');
const vm = require('vm');
const nodePath = require('path');

const ctx = { window: {}, console, Math, Date, JSON };
ctx.window.window = ctx.window;
vm.createContext(ctx);
['util', 'defs', 'mapgen'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(nodePath.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
});
const CM = ctx.window.CM;

const seeds = ['20261115', '1', '8888', '7', '99', '5', '2026', '12345', '42', '31337', '777', '600'];

function connectivity(m) {
  const W = m.W, H = m.H;
  const seen = {}, q = [m.hall.y * W + m.hall.x];
  seen[q[0]] = 1;
  let cnt = 0;
  while (q.length) {
    const id = q.shift();
    cnt++;
    const x = id % W, y = Math.floor(id / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const o = ny * W + nx;
      if (seen[o]) continue;
      if (m.tiles[o].terrain === 'sea') continue;
      seen[o] = 1;
      q.push(o);
    }
  }
  return cnt;
}

console.log('种子'.padEnd(11) + '地图'.padEnd(9) + '陆地'.padEnd(7) + '海域'.padEnd(7) + '沙滩'.padEnd(7) + '陆地占比'.padEnd(10) + '最大水深'.padEnd(9) + '连通性');
let minW = 999, maxW = 0, minLand = 9999, maxLand = 0;
for (const s of seeds) {
  const m = CM.mapgen(s);
  const sea = m.tiles.filter(t => t.terrain === 'sea').length;
  const beach = m.tiles.filter(t => t.terrain === 'beach').length;
  const land = m.tiles.length - sea;
  const maxDepth = Math.max(...m.tiles.filter(t => t.terrain === 'sea').map(t => t.depth));
  const reach = connectivity(m);
  const hallOk = m.tiles[m.hall.y * m.W + m.hall.x].terrain === 'grass';
  minW = Math.min(minW, m.W); maxW = Math.max(maxW, m.W);
  minLand = Math.min(minLand, land); maxLand = Math.max(maxLand, land);
  console.log(
    s.padEnd(11) + (m.W + '×' + m.H).padEnd(9) + String(land).padEnd(7) + String(sea).padEnd(7) +
    String(beach).padEnd(7) + (Math.round(land / m.tiles.length * 100) + '%').padEnd(10) +
    String(maxDepth).padEnd(9) +
    (reach === land ? '全部连通 ✓' : '孤岛 ✗ ' + reach + '/' + land) +
    (hallOk ? '' : ' 市政厅不在草地 ✗')
  );
}
console.log('地图尺寸范围:', minW + ' ~ ' + maxW, '| 陆地格数范围:', minLand + ' ~ ' + maxLand);

console.log('\n---- 同种子重复生成是否逐字节一致 ----');
const s1 = '20261115';
const a = JSON.stringify(CM.mapgen(s1));
const b = JSON.stringify(CM.mapgen(s1));
console.log('一致:', a === b, '| 序列化字节数', a.length);
console.log('换种子是否不同:', a !== JSON.stringify(CM.mapgen('20261116')));

console.log('\n---- 市政厅落点是否始终为草地（200 个种子抽样）----');
let badHall = 0, minL = 9999, maxL = 0, minSz = 999, maxSz = 0;
for (let i = 0; i < 200; i++) {
  const m = CM.mapgen(String(1000 + i));
  const t = m.tiles[m.hall.y * m.W + m.hall.x];
  if (t.terrain !== 'grass' || !t.cleared) badHall++;
  const land = m.tiles.length - m.tiles.filter(x => x.terrain === 'sea').length;
  minL = Math.min(minL, land); maxL = Math.max(maxL, land);
  minSz = Math.min(minSz, m.W); maxSz = Math.max(maxSz, m.W);
}
console.log('市政厅异常数:', badHall, '| 陆地', minL + '~' + maxL, '| 尺寸', minSz + '~' + maxSz);
