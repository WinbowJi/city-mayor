/**
 * 小游戏入口：主画布装配 + 触摸手势 + Canvas UI + wx 系统弹窗。
 * 引擎（mapgen/sim/render/game）与小程序版共用同一份构建产物。
 */
const env = require('./platform/env.js');
const { CM } = require('./engine/cm.js');
require('./engine/util.js');
require('./engine/defs.js');
require('./engine/mapgen.js');
require('./engine/sim.js');
require('./engine/render.js');
require('./engine/game.js');
const Ui = require('./platform/ui-canvas.js');

const G = CM.game;
const R = CM.renderer;
const ui = new Ui();
const W = env.width, H = env.height;

/* 主画布像素尺寸（dpr），逻辑尺寸走 env.width/height */
const canvas = env.mainCanvas;
canvas.width = Math.floor(W * env.dpr);
canvas.height = Math.floor(H * env.dpr);
const ctx = canvas.getContext('2d');

/* UI 垫片：引擎 toast 接到 Canvas 提示 */
CM.ui.toast = (msg) => ui.toast(msg);

R.init(canvas);
G.init();

/* 城市每帧渲染后叠加 HUD（hook 保证 UI 在游戏画面之上） */
const origFrame = R.frame;
R.frame = function (st, dt) {
  origFrame.call(R, st, dt);
  ctx.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
  ui.drawHud(ctx, W, H, st, null, {
    speed: (v) => G.setSpeed(v),
    tool: (id) => G.setTool(id),
    saves: () => openSaves()
  });
};

/* 无对局时持续画开始界面 */
function startLoop() {
  if (!G.state) {
    ctx.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
    ui.drawStart(ctx, W, H, G.hasSave(), {
      manage: () => startGame('manage'),
      sandbox: () => startGame('sandbox'),
      continue: () => { if (G.loadGame('auto')) afterStart(); }
    });
  }
  env.raf(startLoop);
}
env.raf(startLoop);

function startGame(mode) {
  const seed = String(Date.now()).slice(-8);
  G.start(mode, seed);
  afterStart();
}
function afterStart() {
  ui.toast('新城市已建立');
  G.setTool('select');
}

/* ---------------- 触摸手势 ---------------- */
let gesture = null;   // 双指
let drag = null;      // 单指
const point = (t) => ({ x: t.clientX, y: t.clientY });

env.onTouch('start', (e) => {
  const touches = e.touches;
  /* UI 按钮优先，命中则不进入游戏手势 */
  if (touches.length === 1 && G.state) {
    const btn = ui.hit(touches[0].clientX, touches[0].clientY);
    if (btn) { btn.onTap && btn.onTap(); return; }
  }
  if (!G.state) {
    if (touches.length === 1) {
      const btn = ui.hit(touches[0].clientX, touches[0].clientY);
      if (btn) { btn.onTap && btn.onTap(); }
    }
    return;
  }
  if (touches.length === 2) {
    drag = null;
    const [a, b] = touches;
    gesture = { dist: touchDist(a, b), mid: touchMid(a, b), camx: R.cam.x, camy: R.cam.y, zoom: R.cam.zoom };
    return;
  }
  if (touches.length !== 1 || gesture) return;
  const p = point(touches[0]);
  const st = G.state;
  const t = R.pick(p.x, p.y);
  if (st.tool === 'select') {
    drag = { tool: 'select', x: p.x, y: p.y, camx: R.cam.x, camy: R.cam.y, moved: false, tile: t };
  } else {
    drag = { tool: st.tool, last: null, moved: false, blocked: false };
    if (t && G.applyTool(t, st.tool)) drag.last = t;
    else drag.blocked = true;
  }
});

env.onTouch('move', (e) => {
  if (!G.state) return;
  const touches = e.touches;
  if (touches.length === 2 && gesture) {
    const [a, b] = touches;
    const mid = touchMid(a, b);
    R.cam.x = gesture.camx + (mid.x - gesture.mid.x);
    R.cam.y = gesture.camy + (mid.y - gesture.mid.y);
    const dist = touchDist(a, b);
    if (gesture.dist > 0) { R.cam.zoom = gesture.zoom * (dist / gesture.dist); R.clampCam(); }
    return;
  }
  if (touches.length !== 1 || !drag) return;
  const p = point(touches[0]);
  const st = G.state;
  if (drag.tool === 'select') {
    const dx = p.x - drag.x, dy = p.y - drag.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) { R.cam.x = drag.camx + dx; R.cam.y = drag.camy + dy; R.clampCam(); }
    return;
  }
  const paint = { clear: 1, road: 1, R: 1, C: 1, I: 1, reclaim: 1 };
  if (paint[drag.tool] && !drag.blocked) {
    const t = R.pick(p.x, p.y);
    drag.moved = true;
    if (!t || !drag.last || drag.last === t) return;
    G.lineTiles(drag.last, t, (tt) => { if (tt && G.applyTool(tt, drag.tool)) drag.last = tt; });
    drag.last = t;
  }
});

env.onTouch('end', () => {
  if (gesture) { gesture = null; return; }
  if (!drag) return;
  if (drag.tool === 'select' && !drag.moved && G.state) G.select(G.state.hover);
  drag = null;
});

function touchDist(a, b) {
  const dx = a.clientX - b.clientX, dy = a.clientY - b.clientY;
  return Math.sqrt(dx * dx + dy * dy);
}
function touchMid(a, b) {
  return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
}

/* ---------------- 存档（wx 系统弹窗） ---------------- */
function openSaves() {
  const saves = G.listSaves();
  const labels = saves.map(s => s.name + '（读取）');
  wx.showActionSheet({
    itemList: ['＋ 新建存档', ...labels],
    success: (res) => {
      if (res.tapIndex === 0) newSave();
      else {
        const target = saves[res.tapIndex - 1];
        if (G.loadGame(target.id)) ui.toast('已读取 ' + target.name);
      }
    },
    fail: () => {}
  });
}

function newSave() {
  const st = G.state;
  const cal = CM.sim.calendar(st.day);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const def = (st.mode === 'sandbox' ? '沙盒' : '经营') + ' · 第' + cal.year + '年' + cal.month + '月 · ' +
    pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  wx.showModal({
    title: '新存档名字', editable: true, placeholderText: def,
    success: (res) => {
      if (!res.confirm) return;
      const r = G.createSave(res.content || def);
      ui.toast(r ? '已保存：' + r.name : '保存失败');
    }
  });
}

/* 切后台自动存档 */
wx.onHide && wx.onHide(() => { if (G.state) G.saveGame('auto'); });

/* 全局错误可见化 */
wx.onError && wx.onError((err) => { ui.toast('错误: ' + String(err).slice(0, 40)); });

/* 调试钩子：自动化/控制台可经 GameGlobal.__mc 观测运行时状态 */
GameGlobal.__mc = { CM, G, R, env, ui };
