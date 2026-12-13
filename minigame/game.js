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

/* 市政厅图标（开始界面用；加载失败不影响游戏） */
let icon = null;
try {
  icon = wx.createImage();
  icon.src = 'images/cityhall.png';
  icon.onload = () => { startDirty = true; };
} catch (e) { icon = null; }

/* 启动阶段异常直接画到主画布，避免只剩黑屏 */
function fatal(err) {
  try {
    ctx.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f0a1a1';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const msg = String((err && err.message) || err);
    let y = 24;
    for (let i = 0; i < msg.length && y < H - 40; i += 30, y += 20) {
      ctx.fillText(msg.slice(i, i + 30), 16, y);
    }
  } catch (e2) { }
}
wx.onError && wx.onError((err) => {
  fatal(err);
  ui.toast('错误: ' + String(err).slice(0, 40));
});

/* UI 垫片：引擎 toast 接到 Canvas 提示 */
CM.ui.toast = (msg) => ui.toast(msg);

try {
  R.init(canvas);
  G.init();
} catch (e) {
  fatal(e);
}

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

/* 开始界面世界列表缓存 + 脏标记：按最近保存排序，变化/图标加载/提示时重绘 */
let worldList = [];
let worldPage = 0;
let startDirty = true;
let lastToastActive = false;
function sortedWorlds() {
  return G.listSaves().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
}
function takeReadError() {
  if (!env.storage.readError) return false;
  env.storage.readError = false;
  ui.toast('读取存档失败：存储不可用');
  return true;
}

function refreshWorlds() {
  worldList = sortedWorlds();
  const pages = Math.max(1, Math.ceil(worldList.length / 3));
  if (worldPage >= pages) worldPage = pages - 1;
  if (worldPage < 0) worldPage = 0;
  startDirty = true;
  takeReadError();
}

function startLoop() {
  if (!G.state) {
    const toastActive = !!(ui.toastMsg && CM.now() < ui.toastUntil);
    if (toastActive || lastToastActive) startDirty = true;
    lastToastActive = toastActive;
    if (startDirty) {
      startDirty = false;
      try {
        ctx.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
        ui.drawStart(ctx, W, H, worldList, {
          manage: () => createWorld('manage'),
          sandbox: () => createWorld('sandbox'),
          world: (id) => {
            if (G.loadGame(id)) afterStart('已进入世界');
            else ui.toast('世界读取失败：存档损坏或版本不符');
          },
          page: (d) => {
            const pages = Math.max(1, Math.ceil(worldList.length / 3));
            worldPage = Math.min(Math.max(worldPage + d, 0), pages - 1);
            startDirty = true;
          },
          removeBroken: removeBrokenWorld
        }, icon, worldPage);
      } catch (e) {
        fatal(e);
      }
    }
  } else {
    lastToastActive = false;
  }
  env.raf(startLoop);
}
refreshWorlds();
env.raf(startLoop);

function createWorld(mode) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const def = (mode === 'sandbox' ? '沙盒世界' : '经营世界') + ' · ' +
    pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  wx.showModal({
    title: '世界名称', editable: true, placeholderText: def,
    success: (res) => {
      if (!res.confirm) return;
      const name = String(res.content || '').trim().slice(0, 40) || def;
      wx.showModal({
        title: '地图种子（留空随机）', editable: true, placeholderText: '例如 20261115',
        success: (res2) => {
          if (!res2.confirm) return;
          const seed = String(res2.content || '').trim().slice(0, 16) || String(Date.now()).slice(-8);
          const r = G.createWorld(name, mode, seed);
          if (!r) { ui.toast('创建失败：存储已满'); return; }
          worldPage = 0;
          refreshWorlds();
          let info = '（种子 ' + seed + '）';
          try {
            const map = CM.mapgen(seed);
            info = '（' + map.W + '×' + map.H + '，种子 ' + seed + '）';
          } catch (e) { /* 种子异常时保留简化提示 */ }
          afterStart('已创建世界：' + r.name + info);
        }
      });
    }
  });
}
function afterStart(msg) {
  if (msg) ui.toast(msg);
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

/* 最近保存时间的简短文案 */
function relTime(at) {
  if (!at) return '';
  const d = Date.now() - at;
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
  if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
  return Math.floor(d / 86400000) + ' 天前';
}
function worldLabel(w) {
  const raw = String(w.name || '');
  const name = raw.length > 14 ? raw.slice(0, 14) + '…' : raw;
  return (w.isCurrent ? '● ' : '') + name + (w.at ? ' · ' + relTime(w.at) : '');
}

/* ---------------- 世界存档（wx 系统弹窗） ---------------- */
function openSaves() {
  const worlds = sortedWorlds();
  takeReadError();
  /* ActionSheet 最多 6 项：固定 3 项 + 2 个世界，余下走「更多世界」分页 */
  const slice = worlds.slice(0, 2);
  const items = ['保存并退出到世界列表', '重命名当前世界', '删除当前世界']
    .concat(slice.map(worldLabel));
  if (worlds.length > slice.length) items.push('更多世界（还有 ' + (worlds.length - slice.length) + ' 个）');
  wx.showActionSheet({
    itemList: items,
    success: (res) => {
      const i = res.tapIndex;
      if (i === 0) {
        if (G.state && G.worldId && !G.saveCurrent()) {
          ui.toast('保存失败：存储已满');
          return;
        }
        worldPage = 0;
        G.toStart();
        refreshWorlds();
        ui.toast('已保存并退出');
        return;
      }
      if (i === 1) { renameCurrent(); return; }
      if (i === 2) { deleteCurrent(); return; }
      const w = slice[i - 3];
      if (w) { enterWorld(w); return; }
      if (i === 3 + slice.length) pickWorlds(slice.length);
    },
    fail: () => {}
  });
}

function pickWorlds(offset) {
  const worlds = sortedWorlds();
  takeReadError();
  const slice = worlds.slice(offset, offset + 5);
  const items = slice.map(worldLabel);
  if (worlds.length > offset + slice.length) items.push('更多世界（还有 ' + (worlds.length - offset - slice.length) + ' 个）');
  if (!items.length) { ui.toast('没有更多世界'); return; }
  wx.showActionSheet({
    itemList: items,
    success: (res) => {
      const i = res.tapIndex;
      if (i < slice.length) { enterWorld(slice[i]); return; }
      pickWorlds(offset + slice.length);
    },
    fail: () => {}
  });
}

function enterWorld(w) {
  if (G.loadGame(w.id)) ui.toast('已进入世界：' + w.name);
  else ui.toast('世界读取失败：存档损坏或版本不符');
}

function renameCurrent() {
  if (!G.worldId) { ui.toast('当前没有世界'); return; }
  wx.showModal({
    title: '重命名世界', editable: true, placeholderText: G.slotName(G.worldId),
    success: (res) => {
      if (!res.confirm) return;
      if (G.renameSave(G.worldId, res.content)) {
        refreshWorlds();
        ui.toast('已重命名');
      } else {
        ui.toast('名字不能为空');
      }
    }
  });
}

function deleteCurrent() {
  if (!G.worldId) { ui.toast('当前没有世界'); return; }
  const name = G.slotName(G.worldId);
  wx.showModal({
    title: '删除世界', content: '确定删除「' + name + '」？此操作不可恢复。',
    success: (res) => {
      if (!res.confirm) return;
      G.deleteSave(G.worldId);
      worldPage = 0;
      G.toStart();
      refreshWorlds();
      ui.toast('已删除世界');
    }
  });
}

/* 开始界面的损坏条目：确认后移除索引与残留数据 */
function removeBrokenWorld(id) {
  if (!id) return;
  const name = G.slotName(id);
  wx.showModal({
    title: '清理损坏世界', content: '「' + name + '」已损坏，确定移除？',
    success: (res) => {
      if (!res.confirm) return;
      G.deleteSave(id);
      refreshWorlds();
      ui.toast('已移除损坏条目');
    }
  });
}

/* 切后台自动写回当前世界 */
/* 切后台自动写回；失败先记录，回到前台再提示，避免静默丢档 */
let pendingSaveError = false;
wx.onHide && wx.onHide(() => {
  if (G.state && G.worldId && !G.saveCurrent()) pendingSaveError = true;
});
wx.onShow && wx.onShow(() => {
  if (!pendingSaveError) return;
  pendingSaveError = false;
  ui.toast('后台保存失败：存储已满');
});

/* 全局错误可见化（初始化阶段已在顶部注册，这里仅保留声明位） */

/* 调试钩子：自动化/控制台可经 GameGlobal.__mc 观测运行时状态 */
GameGlobal.__mc = { CM, G, R, env, ui, removeBrokenWorld, refreshWorlds, getWorldPage: () => worldPage };
