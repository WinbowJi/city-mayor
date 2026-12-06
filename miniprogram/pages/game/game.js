/* 我的城市·小程序页面：引擎装配 + 触摸输入 + HUD 数据绑定 */
const { CM } = require('../../engine/cm.js');
require('../../engine/util.js');
require('../../engine/defs.js');
require('../../engine/mapgen.js');
require('../../engine/sim.js');
require('../../engine/render.js');
require('../../engine/game.js');

const G = CM.game;
const R = CM.renderer;

const TOOLS = [
  { id: 'select', name: '查看' },
  { id: 'clear', name: '开荒' },
  { id: 'road', name: '道路' },
  { id: 'R', name: '住宅' },
  { id: 'C', name: '商业' },
  { id: 'I', name: '工业' },
  { id: 'reclaim', name: '填海' }
];
const SPEEDS = [
  { v: 0, label: '暂停' }, { v: 1, label: '1×' }, { v: 2, label: '2×' },
  { v: 4, label: '4×' }, { v: 8, label: '8×' }, { v: 16, label: '16×' }
];

Page({
  data: {
    started: false,
    worlds: [],
    worldNameInput: '',
    seedInput: '',
    tools: TOOLS,
    speeds: SPEEDS,
    hud: { money: '¥0', pop: 0, year: 1, month: 1, clock: '06:00', speed: 1, tool: 'select' },
    saveOpen: false,
    saves: [],
    toast: '',
    toastKind: 'good',
    fatalError: ''
  },

  onLoad() {
    this.gesture = null;     // 双指手势状态
    this.drag = null;        // 单指工具拖拽
    this.hudTimer = null;
    this.refreshWorlds();

    /* 引擎 UI 垫片接到小程序原生反馈 */
    CM.ui.toast = (msg, kind) => this.showToast(msg, kind === 'bad' ? 'bad' : 'good');

    /* 真机错误可见化：捕获未处理异常并显示在屏幕上，便于定位白屏/无画面 */
    wx.onError && wx.onError((err) => {
      this.setData({ fatalError: String(err).slice(0, 500) });
    });
    wx.onUnhandledRejection && wx.onUnhandledRejection((res) => {
      this.setData({ fatalError: 'Promise: ' + String(res && res.reason).slice(0, 480) });
    });
  },

  onReady() {
    // 真机上节点布局可能晚于 onReady，带重试直到拿到有效 canvas
    let tries = 0;
    const initCanvas = () => {
      wx.createSelectorQuery().select('#world').fields({ node: true, size: true }).exec((res) => {
        if (!res || !res[0] || !res[0].node || !res[0].width) {
          if (++tries < 20) { setTimeout(initCanvas, 100); return; }
          this.showToast('画布初始化失败', 'bad');
          return;
        }
        const canvas = res[0].node;
        const dpr = CM.env.dpr;
        // 用节点真实布局尺寸（而非 window 尺寸），避免异形屏/导航栏偏差
        const w = res[0].width, h = res[0].height;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        // 节点在真机无 style 时静默跳过，显示尺寸由 WXSS 的 100vw/100vh 保证
        try {
          canvas.style.width = w + 'px';
          canvas.style.height = h + 'px';
        } catch (e) { /* 依赖 WXSS 视口尺寸 */ }
        CM.env.width = w;
        CM.env.height = h;
        this.canvas = canvas;
        try {
          R.init(canvas);
          G.init();               // 启动帧循环（不碰 DOM 的小程序版）
          this.startHudSync();
        } catch (e) {
          this.setData({ fatalError: '引擎初始化失败: ' + (e && e.message) });
        }
      });
    };
    initCanvas();
  },

  onShow() {
    CM.env.hidden = false;
    if (G.state) G.lastWall = Date.now();
  },

  onHide() {
    CM.env.hidden = true;
    if (G.state && G.worldId) G.saveCurrent();
  },

  onUnload() {
    if (this.hudTimer) clearInterval(this.hudTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    G.destroy && G.destroy();
  },

  /* ---------------- 世界 ---------------- */
  refreshWorlds() {
    this.setData({ worlds: G.listSaves() });
  },

  onWorldNameInput(e) { this.setData({ worldNameInput: e.detail.value }); },
  onSeedInput(e) { this.setData({ seedInput: e.detail.value }); },

  onCreateWorld(e) {
    const mode = e.currentTarget.dataset.mode;
    const seed = (this.data.seedInput || '').trim() || String(Date.now()).slice(-8);
    const r = G.createWorld(this.data.worldNameInput, mode, seed);
    if (!r) {
      this.showToast('创建失败：存储已满或被禁止', 'bad');
      return;
    }
    this.setData({ started: true, saveOpen: false });
    this.refreshWorlds();
    this.showToast('已创建世界：' + r.name, 'good');
  },

  onLoadWorld(e) {
    const id = e.currentTarget.dataset.id;
    if (G.loadGame(id)) {
      this.setData({ started: true, saveOpen: false });
      this.refreshWorlds();
      this.showToast('已进入世界：' + G.slotName(id), 'good');
    } else {
      this.showToast('世界读取失败：存档损坏或版本不符', 'bad');
    }
  },

  onSaveQuit() {
    if (G.state && G.worldId) G.saveCurrent();
    this.setData({ started: false, saveOpen: false });
    this.refreshWorlds();
  },

  /* ---------------- 工具与速度 ---------------- */
  onTool(e) {
    const id = e.currentTarget.dataset.id;
    G.setTool(id);
    this.patchHud({ tool: id });
  },

  onSpeed(e) {
    G.setSpeed(e.currentTarget.dataset.v);
    this.patchHud({ speed: G.state ? G.state.speed : 1 });
  },

  onPause(e) {
    G.setSpeed(Number(e.currentTarget.dataset.p));
    this.patchHud({ speed: G.state.speed });
  },

  /* ---------------- 触摸输入 ---------------- */
  point(t) { return { x: t.clientX, y: t.clientY }; },

  onTouchStart(e) {
    if (!G.state) return;
    const touches = e.touches;
    if (touches.length === 2) {
      this.drag = null;
      const [a, b] = touches;
      this.gesture = {
        dist: this.touchDist(a, b),
        mid: this.touchMid(a, b),
        camx: R.cam.x, camy: R.cam.y, zoom: R.cam.zoom
      };
      return;
    }
    if (touches.length !== 1 || this.gesture) return;
    const p = this.point(touches[0]);
    const st = G.state;
    const t = R.pick(p.x, p.y);
    if (st.tool === 'select') {
      this.drag = { tool: 'select', x: p.x, y: p.y, camx: R.cam.x, camy: R.cam.y, moved: false, tile: t };
    } else {
      this.drag = { tool: st.tool, last: null, moved: false, blocked: false };
      if (t && G.applyTool(t, st.tool)) this.drag.last = t;
      else this.drag.blocked = true;
    }
  },

  onTouchMove(e) {
    if (!G.state) return;
    const touches = e.touches;
    /* 双指：平移 + 捏合缩放 */
    if (touches.length === 2 && this.gesture) {
      const [a, b] = touches;
      const mid = this.touchMid(a, b);
      R.cam.x = this.gesture.camx + (mid.x - this.gesture.mid.x);
      R.cam.y = this.gesture.camy + (mid.y - this.gesture.mid.y);
      const dist = this.touchDist(a, b);
      if (this.gesture.dist > 0) {
        R.cam.zoom = this.gesture.zoom * (dist / this.gesture.dist);
        R.clampCam();
      }
      return;
    }
    if (touches.length !== 1 || !this.drag) return;
    const p = this.point(touches[0]);
    const st = G.state;

    if (this.drag.tool === 'select') {
      const dx = p.x - this.drag.x, dy = p.y - this.drag.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) this.drag.moved = true;
      if (this.drag.moved) {
        R.cam.x = this.drag.camx + dx;
        R.cam.y = this.drag.camy + dy;
        R.clampCam();
      }
      return;
    }
    /* 画笔工具：沿拖动路径补格，与网页版 lineTiles 一致 */
    const paintTools = { clear: 1, road: 1, R: 1, C: 1, I: 1, reclaim: 1 };
    if (paintTools[this.drag.tool] && !this.drag.blocked) {
      const t = R.pick(p.x, p.y);
      this.drag.moved = true;
      if (!t || !this.drag.last || this.drag.last === t) return;
      G.lineTiles(this.drag.last, t, (tt) => {
        if (tt && G.applyTool(tt, this.drag.tool)) this.drag.last = tt;
      });
      this.drag.last = t;
    }
  },

  onTouchEnd(e) {
    if (this.gesture && e.touches.length < 2) {
      this.gesture = null;
      return;
    }
    if (!this.drag) return;
    if (this.drag.tool === 'select' && !this.drag.moved && G.state) {
      const st = G.state;
      G.select(st.hover);
    }
    this.drag = null;
  },

  touchDist(a, b) {
    const dx = a.clientX - b.clientX, dy = a.clientY - b.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  },
  touchMid(a, b) {
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  },

  /* ---------------- 世界与存档 ---------------- */
  onOpenSaves() {
    this.setData({ saveOpen: true });
    this.refreshWorlds();
  },
  onCloseSaves() { this.setData({ saveOpen: false }); },
  noop() {},

  onLoadSave(e) {
    const id = e.currentTarget.dataset.id;
    if (G.loadGame(id)) {
      this.setData({ saveOpen: false, started: true });
      this.refreshWorlds();
      this.showToast('已进入世界：' + G.slotName(id), 'good');
    } else {
      this.showToast('世界读取失败：存档损坏或版本不符', 'bad');
    }
  },

  onRenameSave(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '重命名世界', editable: true, placeholderText: G.slotName(id),
      success: (res) => {
        if (!res.confirm) return;
        if (G.renameSave(id, res.content)) {
          this.refreshWorlds();
          this.showToast('已重命名', 'good');
        } else {
          this.showToast('名字不能为空', 'bad');
        }
      }
    });
  },

  onDeleteSave(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除世界', content: '确定删除这个世界？',
      success: (res) => {
        if (!res.confirm) return;
        const wasCurrent = id === G.worldId;
        G.deleteSave(id);
        if (wasCurrent) this.setData({ started: false, saveOpen: false });
        this.refreshWorlds();
      }
    });
  },

  /* ---------------- HUD 同步 ---------------- */
  startHudSync() {
    this.hudTimer = setInterval(() => {
      const st = G.state;
      if (!st) return;
      const cal = CM.sim.calendar(st.day);
      this.setData({
        hud: {
          money: CM.money(st.money),
          pop: Math.round(st.pop || 0),
          year: cal.year, month: cal.month,
          clock: CM.sim.clockText(st.tOfDay),
          speed: st.speed, tool: st.tool
        }
      });
    }, 500);
  },

  patchHud(patch) {
    this.setData({ hud: Object.assign({}, this.data.hud, patch) });
  },

  onShareAppMessage() {
    return { title: '我的城市', path: '/pages/game/game', imageUrl: '/images/cityhall.png' };
  },

  showToast(msg, kind) {
    this.setData({ toast: msg, toastKind: kind || 'good' });
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.setData({ toast: '' }), 1800);
  }
});
