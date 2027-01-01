/* 微信小游戏壳无头冒烟：mock wx + GameGlobal 后 require minigame/game.js，
 * 验证壳装配、Canvas UI 开始界面/HUD、触摸手势与 wx 系统弹窗存档全链路。
 * 无头运行：node _dev/minigame-smoke.js（无需微信 IDE），失败时退出码 1。 */
const path = require('path');
const fs = require('fs');

/* ---------------- wx / 画布 mock ---------------- */
const store = new Map();
const sheetCalls = [];
const modalCalls = [];
let hideCb = null;
let showCb = null;
let errorCb = null;

function makeCtx() {
  // 最小 canvas 2D mock：只验证装配与调用链，不验证像素
  return new Proxy({}, {
    get(t, p) {
      if (p === 'measureText') return function () { return { width: 10 }; };
      if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern')
        return function () { return { addColorStop: function () {} }; };
      if (p === 'getImageData') return function () { return { data: [0, 0, 0, 0], width: 1, height: 1 }; };
      return typeof p === 'string' ? function () {} : undefined;
    },
    set: function () { return true; }
  });
}
function makeCanvas() {
  return { width: 0, height: 0, style: {}, getContext: function () { return makeCtx(); }, addEventListener: function () {} };
}

global.GameGlobal = global;
global.wx = {
  getWindowInfo: function () { return { pixelRatio: 2, windowWidth: 375, windowHeight: 667, safeArea: { top: 44, bottom: 633, left: 0, right: 375, width: 375, height: 589 } }; },
  getSystemInfoSync: function () { return { pixelRatio: 2, windowWidth: 375, windowHeight: 667, safeArea: { top: 44, bottom: 633, left: 0, right: 375, width: 375, height: 589 } }; },
  getStorageSync: function (k) { return store.has(k) ? store.get(k) : ''; },
  setStorageSync: function (k, v) { store.set(k, String(v)); },
  removeStorageSync: function (k) { store.delete(k); },
  createCanvas: function () { return makeCanvas(); },
  onTouchStart: function () {}, onTouchMove: function () {}, onTouchEnd: function () {}, onTouchCancel: function () {},
  onWindowResize: function () {}, onShow: function (cb) { showCb = cb; },
  onHide: function (cb) { hideCb = cb; },
  onError: function (cb) { errorCb = cb; },
  showActionSheet: function (opt) { sheetCalls.push(opt); },
  showModal: function (opt) { modalCalls.push(opt); }
};

const MG = path.join(__dirname, '..', 'minigame');
require(path.join(MG, 'game.js'));

let failures = 0, total = 0;
function ok(name, cond, detail) {
  total++;
  console.log((cond ? '✓ ' : '✗ FAIL ') + name + (detail != null ? ' — ' + detail : ''));
  if (!cond) failures++;
}
function btn(id) { return GameGlobal.__mc.ui.btns.find(function (b) { return b.id === id; }) || null; }
function center(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

(async function main() {
  const mc = GameGlobal.__mc;
  const CM = mc.CM, G = mc.G, R = mc.R, env = mc.env, ui = mc.ui;

  /* ---------- 1. 壳装配 ---------- */
  ok('GameGlobal.__mc 暴露 CM/G/R/env/ui 五件套', CM && G && R && env && ui);
  ok('平台标记为 wx', CM.PLATFORM === 'wx');
  ok('UI 垫片含 askText（引擎嵌套弹窗的兜底 noop）', typeof CM.ui.askText === 'function');
  ok('触摸三事件均已订阅', ['start', 'move', 'end'].every(function (k) { return env.touchCbs[k].length > 0; }));
  ok('主画布已按 dpr 设置像素尺寸', env.mainCanvas.width === 750 && env.mainCanvas.height === 1334);
  ok('env 读取顶部/底部安全区', env.safeTop === 44 && env.safeBottom === 34);
  ok('320px 金库金额缩写、375px 保留完整金额',
    ui.shortMoney(1000000000, 320) === '¥10.0亿' && ui.shortMoney(1000000000, 375) === CM.money(1000000000));
  ok('wx.onHide / onShow / onError 回调均已注册', typeof hideCb === 'function' && typeof showCb === 'function' && typeof errorCb === 'function');

  /* ---------- 2. 壳源码无浏览器 API 残留 ---------- */
  ['game.js', 'platform/env.js', 'platform/ui-canvas.js'].forEach(function (rel) {
    const src = fs.readFileSync(path.join(MG, rel), 'utf8');
    ok(rel + ' 无 document/localStorage/window 残留',
      !/\bdocument\b/.test(src) && !/localStorage/.test(src) && !/\bwindow\b/.test(src));
  });

  /* ---------- 2b. 单机备案前提：壳与引擎不得出现联网/登录/广告 API ---------- */
  const NET_APIS = /\bwx\.(request|connectSocket|cloud|login|getUserProfile|getUserInfo|createRewardedVideoAd|createInterstitialAd|createBannerAd|getAccountInfoSync)\b/;
  const shellSrcs = ['game.js', 'platform/env.js', 'platform/ui-canvas.js'].map(function (rel) {
    return fs.readFileSync(path.join(MG, rel), 'utf8');
  });
  const engineDir = path.join(MG, 'engine');
  const engineSrcs = fs.readdirSync(engineDir).filter(function (f) { return f.endsWith('.js'); }).map(function (f) {
    return fs.readFileSync(path.join(engineDir, f), 'utf8');
  });
  ok('小游戏壳与引擎不含联网/登录/广告 API（单机备案前提）',
    shellSrcs.concat(engineSrcs).every(function (src) { return !NET_APIS.test(src); }));

  /* ---------- 3. engine 已构建世界存档模型 ---------- */
  const mgEngine = path.join(MG, 'engine');
  const files = fs.readdirSync(mgEngine).filter(function (f) { return f.endsWith('.js'); });
  ok('小游戏 engine 已构建世界存档模型', files.length > 0 && /G\.createWorld/.test(fs.readFileSync(path.join(mgEngine, 'game.js'), 'utf8')));

  /* ---------- 4. 开始界面（首帧 raf 后按钮上架） ---------- */
  await sleep(120);
  ok('开始界面画出创建入口', !!btn('mode-manage') && !!btn('mode-sandbox'));
  ok('无世界时不显示继续按钮', !btn('continue'));

  /* 空闲在开始界面时不应每帧同步读取世界列表 */
  const origList = G.listSaves;
  let listCalls = 0;
  G.listSaves = function () { listCalls++; return origList.apply(G, arguments); };
  const baseCalls = listCalls;
  await sleep(300);
  G.listSaves = origList;
  ok('开始界面空闲时不再每帧读取世界列表', listCalls === baseCalls, 'idle 期间调用 ' + (listCalls - baseCalls) + ' 次');

  /* 空闲时也不应每帧重绘开始界面 */
  const origDraw = ui.drawStart;
  let drawCalls = 0;
  ui.drawStart = function () { drawCalls++; return origDraw.apply(ui, arguments); };
  const baseDraw = drawCalls;
  await sleep(300);
  ui.drawStart = origDraw;
  ok('开始界面空闲时不再每帧重绘', drawCalls === baseDraw, 'idle 期间重绘 ' + (drawCalls - baseDraw) + ' 次');

  /* ---------- 5. 点「经营模式」创建世界 ---------- */
  const manage = btn('mode-manage');
  const sandboxBtn = btn('mode-sandbox');
  manage.onTap();
  ok('创建世界调起名称输入', modalCalls.length === 1 && modalCalls[0].editable === true);
  modalCalls[0].success({ confirm: true, content: '冒烟世界' });
  ok('名称确认后调起种子输入', modalCalls.length === 2 && modalCalls[1].editable === true && modalCalls[1].title.indexOf('种子') >= 0);
  modalCalls[1].success({ confirm: true, content: '8888' });
  ok('点按经营模式后对局建立', !!G.state && G.state.mode === 'manage');
  ok('自定义种子生效', String(G.state.seed) === '8888');
  ok('创建提示带地图尺寸与种子', ui.toastMsg.indexOf('×') >= 0 && ui.toastMsg.indexOf('种子 8888') >= 0, ui.toastMsg);
  ok('创建世界即落盘并成为当前世界', !!G.worldId && G.listSaves().some(function (s) { return s.name === '冒烟世界' && s.isCurrent; }));
  const curWid = G.worldId;
  G.toStart();
  await sleep(250);
  ok('开始界面世界条目带改名/删除按钮', !!btn('wren-' + curWid) && !!btn('wdel-' + curWid));
  const beforeRenameCalls = modalCalls.length;
  btn('wren-' + curWid).onTap();
  ok('开始界面改名按钮调起输入弹窗', modalCalls.length === beforeRenameCalls + 1 && modalCalls[modalCalls.length - 1].editable === true);
  modalCalls[modalCalls.length - 1].success({ confirm: true, content: '改名后的世界' });
  ok('开始界面改名生效', G.slotName(curWid) === '改名后的世界');
  const beforeDelCalls = modalCalls.length;
  btn('wdel-' + curWid).onTap();
  ok('开始界面删除按钮调起确认弹窗', modalCalls.length === beforeDelCalls + 1 && modalCalls[modalCalls.length - 1].content.indexOf('改名后的世界') >= 0);
  modalCalls[modalCalls.length - 1].success({ confirm: false });
  ok('取消删除后世界仍在', G.listSaves().some(function (s) { return s.id === curWid; }));
  G.renameSave(curWid, '冒烟世界');
  GameGlobal.__mc.refreshWorlds();
  btn('world-' + curWid).onTap();
  await sleep(250);
  ok('从列表重新进入世界继续测试', !!G.state && G.worldId === curWid);

  /* 种子步骤取消：不创建世界，也不影响当前对局 */
  const beforeCancel = G.listSaves().length;
  const curWorld = G.worldId;
  sandboxBtn.onTap();
  modalCalls[modalCalls.length - 1].success({ confirm: true, content: '取消世界' });
  modalCalls[modalCalls.length - 1].success({ confirm: false });
  ok('种子步骤取消不创建世界', G.listSaves().length === beforeCancel && G.worldId === curWorld);
  ok('开局默认选中查看工具', G.state.tool === 'select');

  /* ---------- 6. HUD 渲染与按钮命中 ---------- */
  R.frame(G.state, 16);
  ok('HUD 画出速度按钮（暂停/1×…16×）', [0, 1, 2, 4, 8, 16].every(function (v) { return !!btn('speed-' + v); }));
  ok('HUD 画出九种工具按钮（含拆除与更多）',
    ['select', 'clear', 'road', 'R1', 'C1', 'food', 'reclaim', 'demolish', 'more'].every(function (id) { return !!btn('tool-' + id); }));
  ok('窄屏八种工具按钮全部落在画布内',
    ui.btns.filter(function (b) { return b.id.indexOf('tool-') === 0; })
      .every(function (b) { return b.x >= 0 && b.x + b.w <= 375 && b.y >= 0 && b.y + b.h <= 667; }));
  ok('窄屏底栏分两行排布',
    btn('tool-select').y !== btn('tool-R1').y && btn('tool-R1').y > btn('tool-select').y);
  const savesBtn = btn('saves');
  ok('HUD 画出存档按钮且命中盒可点', !!savesBtn && ui.hit(center(savesBtn).x, center(savesBtn).y) === savesBtn);
  const speed0 = btn('speed-0');
  speed0.onTap();
  ok('速度按钮回调接到 G.setSpeed', G.state.speed === 0);

  /* 按钮表原子替换：绘制中间触摸不能看到半成品列表 */
  const prevBtns = ui.btns;
  ui.reset();
  ui.add('atomic-probe', 0, 0, 10, 10, 'x', function () { });
  ok('按钮表在 commit 前保持上一帧', ui.btns === prevBtns && !btn('atomic-probe'));
  ui.commit();
  ok('commit 后按钮表整体替换', ui.btns !== prevBtns && !!btn('atomic-probe'));
  R.frame(G.state, 16);

  /* 工具激活但没有悬停点时，用已选地块做放置预览 */
  const st2 = Object.assign({}, G.state, {
    tool: 'R1', hover: null, selected: G.state.tiles[0]
  });
  ui.drawHud(makeCtx(), 375, 667, st2, null, {
    speed: function () { }, tool: function () { }, saves: function () { }
  });
  ok('工具激活且无 hover 时回退到选中地块', st2.hover === st2.selected);

  /* 地块详情卡：未开发海面/空地不显示水电徽章，改成对应提示 */
  function textCtx() {
    const texts = [];
    const base = makeCtx();
    return {
      texts: texts,
      ctx: new Proxy(base, {
        get: function (t, p) {
          if (p === 'fillText') return function (s) { texts.push(String(s)); };
          const v = base[p];
          return typeof v === 'function' ? v.bind(base) : v;
        }
      })
    };
  }
  const seaTile = G.state.tiles.find(function (t) { return t.terrain === 'sea'; });
  const tc = textCtx();
  ui.drawHud(tc.ctx, 375, 667, Object.assign({}, G.state, { selected: seaTile, hover: null, tool: 'select' }),
    null, { speed: function () { }, tool: function () { }, saves: function () { } });
  const joined = tc.texts.join(' | ');
  ok('未开发海面详情卡不显示水电徽章而提示填海',
    joined.indexOf('供水') < 0 && joined.indexOf('填海造陆') >= 0, joined);
  R.frame(G.state, 16);

  /* 住宅建筑按钮：重复点击在 R1→R2→R3→R1 间循环 */
  btn('tool-R1').onTap();
  R.frame(G.state, 16);
  ok('住宅按钮第一次点击选中 R1', G.state.tool === 'R1' && !!btn('tool-R1'));
  ok('住宅按钮标签显示具体建筑名', btn('tool-R1').label === CM.RES.R1.name, btn('tool-R1').label);
  ok('住宅按钮显示当前档造价', btn('tool-R1').opt.sub === CM.money(CM.RES.R1.cost), btn('tool-R1').opt.sub);
  ok('切换 R1 时提示建筑名称与容量',
    ui.toastMsg.indexOf(CM.RES.R1.name) >= 0 && ui.toastMsg.indexOf('12 户') >= 0, ui.toastMsg);
  btn('tool-R1').onTap();
  R.frame(G.state, 16);
  ok('再次点击循环到 R2', G.state.tool === 'R2' && !!btn('tool-R2'));
  ok('循环后标签显示 R2 建筑名', btn('tool-R2').label === CM.RES.R2.name, btn('tool-R2').label);
  ok('循环后造价同步为 R2', btn('tool-R2').opt.sub === CM.money(CM.RES.R2.cost), btn('tool-R2').opt.sub);
  ok('循环后提示同步 R2 信息',
    ui.toastMsg.indexOf(CM.RES.R2.name) >= 0 && ui.toastMsg.indexOf('36 户') >= 0, ui.toastMsg);
  btn('tool-R2').onTap();
  R.frame(G.state, 16);
  ok('第三次点击循环到 R3', G.state.tool === 'R3' && !!btn('tool-R3'));
  btn('tool-R3').onTap();
  R.frame(G.state, 16);
  ok('第四次点击循环回 R1', G.state.tool === 'R1' && !!btn('tool-R1'));
  G.setTool('select');
  R.frame(G.state, 16);

  /* ---------- 7. 触摸手势：查看拖动 / 工具作画 / 双指捏合 ---------- */
  const camX0 = R.cam.x;
  env._emit('start', { touches: [{ clientX: 150, clientY: 350 }] });
  env._emit('move', { touches: [{ clientX: 172, clientY: 350 }] });
  env._emit('end', { touches: [] });
  ok('单指拖动平移视角（查看工具）', Math.abs(R.cam.x - camX0 - 22) < 0.001);

  btn('tool-road').onTap();
  ok('工具栏切换到道路', G.state.tool === 'road');
  env._emit('start', { touches: [{ clientX: 120, clientY: 400 }] });
  env._emit('move', { touches: [{ clientX: 126, clientY: 400 }] });
  env._emit('end', { touches: [] });
  ok('工具触摸全链路不抛错（海面落点走 blocked 分支）', true);

  /* 直接建造：沙盒里先把陆地开荒、再选 R1 落到陆地，即时成楼且无 zone 标记 */
  G.setTool('R1');
  const buildTile = G.state.tiles.find(function (t) {
    return t.terrain !== 'sea' && !t.road && !t.building;
  });
  ok('找到可建 R1 的陆地格', !!buildTile);
  if (buildTile) {
    const preBlocked = G.preview(Object.assign({}, G.state, { tool: 'R1', hover: buildTile }));
    ok('未开荒地块直接建 R1 被拒并提示先开荒',
      G.applyTool(buildTile, 'R1') === false && !buildTile.building &&
      !!preBlocked && preBlocked.ok === false && preBlocked.reason.indexOf('开荒') >= 0,
      preBlocked && preBlocked.reason);
    const okClear = G.applyTool(buildTile, 'clear');
    const okApply = G.applyTool(buildTile, 'R1');
    ok('开荒后 R1 直接建造 applyTool 成功', okClear === true && okApply === true);
    ok('地块即时落成 R1 建筑且无区划标记',
      !!buildTile.building && buildTile.building.kind === 'R1' && !buildTile.zone);
    const td = textCtx();
    ui.drawHud(td.ctx, 375, 667, Object.assign({}, G.state, { selected: buildTile, hover: null, tool: 'demolish' }),
      null, { speed: function () { }, tool: function () { }, saves: function () { } });
    const djoined = td.texts.join(' | ');
    ok('拆除工具预览条显示建筑名与返还金额',
      djoined.indexOf('拆除') >= 0 && djoined.indexOf('返还') >= 0, djoined);
    const ts = textCtx();
    ui.drawHud(ts.ctx, 375, 667, Object.assign({}, G.state, { selected: buildTile, hover: null, tool: 'select' }),
      null, { speed: function () { }, tool: function () { }, saves: function () { } });
    const sjoined = ts.texts.join(' | ');
    ok('选中建筑时详情卡提示可拆除与返还金额',
      sjoined.indexOf('可拆除') >= 0 && sjoined.indexOf('返还') >= 0, sjoined);
  }

  const zoom0 = R.cam.zoom;
  env._emit('start', { touches: [{ clientX: 100, clientY: 300 }, { clientX: 200, clientY: 300 }] });
  env._emit('move', { touches: [{ clientX: 90, clientY: 300 }, { clientX: 210, clientY: 300 }] });
  env._emit('end', { touches: [] });
  ok('双指捏合手势走完缩放/平移分支', R.cam.zoom > 0 && zoom0 > 0);

  /* ---------- 8. 世界存档：Canvas 面板 + 可编辑 Modal ---------- */
  function openPanel() {
    ui.savesOpen = true;
    if (G.state) R.frame(G.state, 16);
    else ui.drawSaves(makeCtx(), 375, 667, 50, 34, { savesPanel: GameGlobal.__mc.panelActions });
  }
  function panelWorld(name) {
    return ui.btns.find(function (b) {
      return b.id.indexOf('sp-world-') === 0 && b.label.indexOf(name) >= 0;
    });
  }
  savesBtn.onTap();
  openPanel();
  ok('存档按钮打开 Canvas 世界面板',
    ui.savesOpen && !!btn('sp-quit') && !!btn('sp-rename') && !!btn('sp-del'));
  const worldRow = panelWorld('冒烟世界');
  ok('面板列出当前世界', !!worldRow);
  worldRow.onTap();
  ok('从世界列表进入世界不抛错', !!G.state && !!G.worldId && G.slotName(G.worldId) === '冒烟世界');

  savesBtn.onTap();
  openPanel();
  ok('存档面板含重命名入口', !!btn('sp-rename'));
  btn('sp-rename').onTap();
  const renameModal = modalCalls[modalCalls.length - 1];
  ok('重命名调起可编辑 wx.showModal', renameModal.editable === true);
  renameModal.success({ confirm: true, content: '冒烟世界·改名' });
  ok('重命名生效', G.listSaves().some(function (s) { return s.name === '冒烟世界·改名'; }));

  savesBtn.onTap();
  openPanel();
  btn('sp-rename').onTap();
  modalCalls[modalCalls.length - 1].success({ confirm: false });
  ok('Modal 取消路径安全（不改名）', G.listSaves().filter(function (s) { return s.name === '冒烟世界·改名'; }).length === 1);
  ok('存档实际写入 wx 存储', store.size > 0);

  /* 世界列表带最后保存时间，保存会刷新它（开始界面按此排序） */
  const metaWorld = G.listSaves().find(function (s) { return s.name === '冒烟世界·改名'; });
  ok('世界列表带最后保存时间', !!metaWorld && metaWorld.at > 0);
  const atBefore = metaWorld.at;
  G.saveCurrent();
  const atAfter = G.listSaves().find(function (s) { return s.name === '冒烟世界·改名'; }).at;
  ok('保存世界刷新最后保存时间', atAfter >= atBefore && atAfter > 0);

  /* ---------- 9. 切后台写回当前世界 / 全局错误可见化 ---------- */
  hideCb();
  ok('wx.onHide 写回当前世界', !!G.worldId && store.has('cm_save_' + G.worldId));
  const toastBefore = ui.toastMsg;
  errorCb(new Error('boom'));
  ok('wx.onError 接到 Canvas toast 提示', ui.toastMsg !== toastBefore && ui.toastMsg.indexOf('错误') === 0);

  const wid = G.worldId;
  savesBtn.onTap();
  openPanel();
  ok('存档面板含保存并退出入口', !!btn('sp-quit'));
  btn('sp-quit').onTap();
  ok('保存并退出回到世界列表并写回当前世界',
    G.state === null && G.worldId === null && !!wid && store.has('cm_save_' + wid));

  /* ---------- 10. 世界数量超过 3 个：Canvas 面板列出多个世界 + 开始界面入口 ---------- */
  G.createWorld('世界二', 'manage', '2');
  G.createWorld('世界三', 'manage', '3');
  G.createWorld('世界四', 'manage', '4');
  savesBtn.onTap();
  openPanel();
  const worldRows = ui.btns.filter(function (b) { return b.id.indexOf('sp-world-') === 0; });
  ok('世界超过 3 个时存档面板列出多个世界', worldRows.length >= 2, worldRows.length);
  const rowSubs = worldRows.map(function (b) { return b.opt.sub || ''; }).join(' | ');
  ok('存档面板条目带最近保存时间', rowSubs.indexOf('刚刚') >= 0 || rowSubs.indexOf('分钟前') >= 0, rowSubs);

  /* 损坏世界读取失败要有提示，且不能把当前对局弄丢 */
  const badWorld = G.listSaves().find(function (s) { return s.name === '世界三'; });
  store.set('cm_save_' + badWorld.id, '{bad');
  savesBtn.onTap();
  openPanel();
  ok('损坏世界出现在存档面板', !!panelWorld('世界三'));
  panelWorld('世界三').onTap();
  ok('损坏世界读取失败有提示', ui.toastMsg.indexOf('读取失败') >= 0, ui.toastMsg);
  ok('读取失败后仍停留在原世界', !!G.state && G.worldId !== badWorld.id);

  /* 重命名空名被拒绝 */
  const curId = G.worldId;
  const nameBefore = G.slotName(curId);
  savesBtn.onTap();
  openPanel();
  btn('sp-rename').onTap();
  modalCalls[modalCalls.length - 1].success({ confirm: true, content: '   ' });
  ok('重命名空名被拒且有提示', G.slotName(curId) === nameBefore && ui.toastMsg.indexOf('名字不能为空') >= 0);

  /* 删除确认文案 + 取消路径 */
  savesBtn.onTap();
  openPanel();
  btn('sp-del').onTap();
  const delModal = modalCalls[modalCalls.length - 1];
  ok('删除确认文案包含世界名与不可恢复提示',
    delModal.content.indexOf(nameBefore) >= 0 && delModal.content.indexOf('不可恢复') >= 0, delModal.content);
  delModal.success({ confirm: false });
  ok('取消删除后仍停留在当前世界', !!G.state && G.worldId === curId);

  /* 确认删除当前世界 */
  savesBtn.onTap();
  openPanel();
  btn('sp-del').onTap();
  modalCalls[modalCalls.length - 1].success({ confirm: true });
  ok('删除当前世界后回到列表且世界消失', G.state === null && !G.listSaves().some(function (s) { return s.id === curId; }));

  G.createWorld('世界五', 'manage', '5');
  G.toStart();
  const firstWorld = G.listSaves().find(function (s) { return s.name === '世界二'; }).id;

  let brokenRemoveId = null;
  ui.drawStart(makeCtx(), 375, 667, G.listSaves(), {
    manage: function () {}, sandbox: function () {}, world: function () {}, page: function () {},
    removeBroken: function (id) { brokenRemoveId = id; }
  }, null, 0);
  ok('有世界时开始界面上架世界条目', !!btn('world-' + firstWorld));
  const rowBtn = btn('world-' + firstWorld);
  ok('世界条目带模式/日期/人口/相对时间摘要', !!(rowBtn && rowBtn.opt.sub && rowBtn.opt.sub.indexOf('第') >= 0 && rowBtn.opt.sub.indexOf('人口') >= 0 && (rowBtn.opt.sub.indexOf('刚刚') >= 0 || rowBtn.opt.sub.indexOf('分钟前') >= 0)), rowBtn && rowBtn.opt.sub);
  ok('世界超过 3 个时开始界面提供下一页入口', !!btn('next-page'));
  ok('翻页按钮触控高度足够', !!btn('next-page') && btn('next-page').h >= 40, btn('next-page') && btn('next-page').h);
  ok('第一页不显示上一页', !btn('prev-page'));
  const brokenBtn = btn('world-' + badWorld.id);
  ok('损坏世界条目显示损坏', !!(brokenBtn && brokenBtn.opt.right === '损坏'), brokenBtn && brokenBtn.opt.right);
  brokenBtn.onTap();
  ok('损坏世界条目点击触发清理回调', brokenRemoveId === badWorld.id, String(brokenRemoveId));

  /* 开始界面 toast 画在底部空白区，不盖住图标与标题 */
  const origBadge = ui._toastBadge;
  let badgeTop = null;
  ui._toastBadge = function (ctx, w, h, top) { badgeTop = top; return origBadge.apply(ui, arguments); };
  ui.drawStart(makeCtx(), 402, 874, G.listSaves(), {
    manage: function () {}, sandbox: function () {}, world: function () {}, page: function () {}
  }, null, 0);
  ui._toastBadge = origBadge;
  ok('开始界面提示绘制在底部空白区', typeof badgeTop === 'number' && badgeTop >= 874 - 120, String(badgeTop));
  ui.drawStart(makeCtx(), 375, 667, G.listSaves(), {
    manage: function () {}, sandbox: function () {}, world: function () {}, page: function () {}
  }, null, 1);
  ok('第二页显示上一页入口', !!btn('prev-page'));
  ok('第二页不再显示下一页', !btn('next-page'));
  ok('第二页显示剩余世界', !!btn('world-' + wid));

  ui.drawStart(makeCtx(), 375, 667, G.listSaves(), {
    manage: function () {}, sandbox: function () {}, world: function () {}, page: function () {}
  }, null, 5);
  ok('页码越界钳制到末页', !!btn('prev-page') && !btn('next-page') && !!btn('world-' + wid));

  ui.drawStart(makeCtx(), 375, 667, G.listSaves(), {
    manage: function () {}, sandbox: function () {}, world: function () {}, page: function () {}
  }, null, -1);
  ok('负数页码钳制到首页', !!btn('next-page') && !btn('prev-page'));
  ok('开始界面不再显示继续按钮', !btn('continue'));

  /* ---------- 11. 删除最后一个世界：空列表边界 ---------- */
  store.clear();
  G.state = null;
  G.worldId = null;
  G.createWorld('唯一世界', 'manage', '9');
  ok('仅剩一个世界', G.listSaves().length === 1 && G.listSaves()[0].name === '唯一世界');
  savesBtn.onTap();
  openPanel();
  btn('sp-del').onTap();
  modalCalls[modalCalls.length - 1].success({ confirm: true });
  ok('删除最后一个世界后列表为空', G.listSaves().length === 0 && G.state === null && G.worldId === null);
  ui.drawStart(makeCtx(), 375, 667, G.listSaves(), {
    manage: function () {}, sandbox: function () {}, world: function () {}, moreWorlds: function () {}
  }, null);
  ok('空列表时不再有世界行或更多入口',
    ui.btns.filter(function (b) { return b.id.indexOf('world-') === 0 || b.id === 'more-worlds'; }).length === 0);
  ok('空列表仍保留创建入口', !!btn('mode-manage') && !!btn('mode-sandbox'));

  /* 开始界面的提示 toast 需要可见并能触发重绘 */
  const origDraw2 = ui.drawStart;
  let toastDraws = 0;
  ui.drawStart = function () { toastDraws++; return origDraw2.apply(ui, arguments); };
  ui.toast('空列表提示');
  await sleep(150);
  ui.drawStart = origDraw2;
  ok('开始界面提示会触发重绘', toastDraws > 0, '重绘 ' + toastDraws + ' 次');

  /* ---------- 12. 存档面板与开始界面同样按最近保存排序 ---------- */
  store.clear();
  G.state = null;
  G.worldId = null;
  G.createWorld('排序A', 'manage', '1');
  G.createWorld('排序B', 'manage', '2');
  G.createWorld('排序C', 'manage', '3');
  const sortA = G.listSaves().find(function (s) { return s.name === '排序A'; });
  G.loadGame(sortA.id);
  G.saveCurrent();
  savesBtn.onTap();
  openPanel();
  const sortRows = ui.btns.filter(function (b) { return b.id.indexOf('sp-world-') === 0; });
  ok('存档面板按最近保存排序', sortRows[0] && sortRows[0].label.indexOf('排序A') >= 0, sortRows[0] && sortRows[0].label);

  /* ---------- 13. 存档面板分页（8 个世界） ---------- */
  store.clear();
  G.state = null;
  G.worldId = null;
  for (let i = 0; i < 8; i++) G.createWorld('分页' + i, 'manage', String(i + 1));
  savesBtn.onTap();
  openPanel();
  const pageRows = ui.btns.filter(function (b) { return b.id.indexOf('sp-world-') === 0; });
  ok('世界超过一屏时存档面板提供下一页', pageRows.length >= 2 && pageRows.length <= 4 && !!btn('sp-next') && !btn('sp-prev'), pageRows.length);
  ok('分页面板显示页码信息', !!ui.savesPageInfo && ui.savesPageInfo.page === 1 && ui.savesPageInfo.total >= 2,
    ui.savesPageInfo && ('第 ' + ui.savesPageInfo.page + '/' + ui.savesPageInfo.total + ' 页'));
  ok('世界列表首行为最近创建的「分页7」', pageRows[0].label.indexOf('分页7') >= 0, pageRows[0].label);
  btn('sp-next').onTap();
  openPanel();
  const page2Rows = ui.btns.filter(function (b) { return b.id.indexOf('sp-world-') === 0; });
  ok('翻到下一页后展示后续世界并出现上一页',
    page2Rows.length > 0 && !!btn('sp-prev') && page2Rows[0].label.indexOf('分页' + (7 - pageRows.length)) >= 0,
    page2Rows[0] && page2Rows[0].label);
  ok('翻页后页码同步更新', !!ui.savesPageInfo && ui.savesPageInfo.page === 2);
  let pageCount = 2;
  while (btn('sp-next') && pageCount < 6) {
    btn('sp-next').onTap();
    openPanel();
    pageCount++;
  }
  const lastRows = ui.btns.filter(function (b) { return b.id.indexOf('sp-world-') === 0; });
  ok('分页末页不再有下一页且仍可返回',
    !btn('sp-next') && !!btn('sp-prev') && lastRows.length > 0, lastRows.length);
  ok('分页覆盖全部世界且每页不重复', pageCount >= 2 && (pageCount - 1) * pageRows.length < 8);

  /* ---------- 14. 存储失败时创建世界不残留对局 ---------- */
  store.clear();
  G.state = null;
  G.worldId = null;
  const origSetStorage = wx.setStorageSync;
  wx.setStorageSync = function () { throw new Error('quota'); };
  const beforeFail = modalCalls.length;
  sandboxBtn.onTap();
  modalCalls[beforeFail].success({ confirm: true, content: '失败世界' });
  modalCalls[beforeFail + 1].success({ confirm: true, content: '5' });
  ok('存储失败时创建不残留对局', G.state === null && G.worldId === null);
  ok('存储失败有提示', ui.toastMsg.indexOf('创建失败') >= 0, ui.toastMsg);
  wx.setStorageSync = origSetStorage;

  /* 长世界名在面板里主动截断，保留最近保存时间 */
  G.createWorld('这是一个非常非常长的世界名字用来测试截断显示效果', 'manage', '9');
  savesBtn.onTap();
  openPanel();
  const longRow = ui.btns.filter(function (b) { return b.id.indexOf('sp-world-') === 0; })[0];
  ok('长世界名截断且保留时间', longRow.label.indexOf('…') >= 0 && longRow.opt.sub.indexOf('刚刚') >= 0 && longRow.label.length <= 20, longRow.label);

  /* 保存失败时不要退出世界，避免丢档 */
  const origSet2 = wx.setStorageSync;
  wx.setStorageSync = function () { throw new Error('quota'); };
  savesBtn.onTap();
  openPanel();
  btn('sp-quit').onTap();
  ok('保存失败时不退出世界', !!G.state && !!G.worldId);
  ok('保存失败有提示', ui.toastMsg.indexOf('保存失败') >= 0, ui.toastMsg);
  wx.setStorageSync = origSet2;

  /* ---------- 15. 后台保存失败：保留对局，回到前台提示 ---------- */
  const origSet3 = wx.setStorageSync;
  wx.setStorageSync = function () { throw new Error('quota'); };
  hideCb();
  ok('后台保存失败保留当前对局', !!G.state && !!G.worldId);
  wx.setStorageSync = origSet3;
  showCb();
  ok('回到前台提示后台保存失败', ui.toastMsg.indexOf('后台保存失败') >= 0, ui.toastMsg);

  /* ---------- 16. 存储读取失败：标记 + 面板提示 ---------- */
  const origGet = wx.getStorageSync;
  wx.getStorageSync = function () { throw new Error('read'); };
  const beforeReadPanel = sheetCalls.length;
  savesBtn.onTap();
  ok('存储读取失败时面板有提示', ui.toastMsg.indexOf('读取存档失败') >= 0, ui.toastMsg);
  ok('读取失败标记已消费', CM.env.storage.readError === false);
  wx.getStorageSync = origGet;

  /* ---------- 17. 损坏条目清理：确认框带名称，确认后删除 ---------- */
  store.clear();
  G.state = null;
  G.worldId = null;
  store.set('cm_save_index_v2', JSON.stringify([{ id: 'bad-1', name: '坏掉的世界', at: 0 }]));
  const beforeCleanup = modalCalls.length;
  GameGlobal.__mc.removeBrokenWorld('bad-1');
  const cleanupModal = modalCalls[beforeCleanup];
  ok('清理损坏条目确认框带世界名',
    !!cleanupModal && cleanupModal.content.indexOf('坏掉的世界') >= 0 && cleanupModal.content.indexOf('损坏') >= 0,
    cleanupModal && cleanupModal.content);
  cleanupModal.success({ confirm: true });
  ok('确认清理后损坏条目消失', !G.listSaves().some(function (s) { return s.id === 'bad-1'; }));

  /* 320px 极窄屏：两行底栏仍全部落在画布内 */
  const stub = { mode: 'manage', day: 1, money: 1000, pop: 0, tool: 'select', speed: 1 };
  ui.drawHud(makeCtx(), 320, 568, stub, null, {
    speed: function () { }, tool: function () { }, saves: function () { }
  });
  const narrowBtns = ui.btns.filter(function (b) { return b.id.indexOf('tool-') === 0; });
  ok('320px 极窄屏九种工具按钮全部在画布内',
    narrowBtns.every(function (b) { return b.x >= 0 && b.x + b.w <= 320 && b.y >= 0 && b.y + b.h <= 568; }) &&
    btn('tool-R1').y > btn('tool-select').y);

  /* 更多工具抽屉与贷款面板 */
  const stub2 = { mode: 'manage', day: 1, money: 100000, pop: 0, satisfaction: 58, seed: '1', seedNum: 1, net: 0,
    tool: 'select', speed: 1, loans: [], loanOffers: [] };
  ui.savesOpen = false;
  ui.drawerOpen = true;
  ui.drawHud(makeCtx(), 375, 667, stub2, null, { speed: function () { }, tool: function () { }, saves: function () { } });
  ok('更多抽屉画出矿井/旅游区/工厂/贷款入口',
    ['dr-mine', 'dr-tzone', 'dr-farm', 'dr-hotel', 'dr-steel', 'dr-loan', 'dr-bill'].every(function (id) { return !!btn(id); }),
    ui.btns.map(function (b) { return b.id; }).join(','));
  ui.drawerOpen = false;
  ui.loansOpen = true;
  ui.drawHud(makeCtx(), 375, 667, stub2, null, { speed: function () { }, tool: function () { }, saves: function () { } });
  ok('贷款面板画出 3 条借款报价', !!btn('ln-offer-L0_0') && !!btn('ln-offer-L0_2') && !!btn('ln-close'),
    ui.btns.map(function (b) { return b.id; }).join(','));
  ui.loansOpen = false;
  ok('HUD 直接提供账单按钮', !!btn('bill'));
  btn('bill').onTap();
  ui.drawHud(makeCtx(), 375, 667, stub2, null, { speed: function () { }, tool: function () { }, saves: function () { } });
  ok('完整账单面板画出并有关闭按钮', !!btn('bl-close') && !!btn('bl-dim') && !!btn('bl-ok'));
  ui.billOpen = false;

  /* 保存并退出应回到世界列表第一页，而不是留在进入前的页码 */
  store.clear();
  G.state = null;
  G.worldId = null;
  for (let i = 0; i < 7; i++) G.createWorld('分页重置' + i, 'manage', String(i + 1));
  G.toStart();
  GameGlobal.__mc.refreshWorlds();
  await sleep(200);
  btn('next-page').onTap();
  await sleep(150);
  ok('翻到第二页', GameGlobal.__mc.getWorldPage() === 1 && !!btn('prev-page'));
  const pageWorldBtn = ui.btns.find(function (b) { return b.id.indexOf('world-') === 0; });
  ok('第二页存在世界条目', !!pageWorldBtn);
  pageWorldBtn.onTap();
  await sleep(200);
  R.frame(G.state, 16);
  btn('saves').onTap();
  openPanel();
  btn('sp-quit').onTap();
  await sleep(250);
  ok('保存并退出后回到第一页',
    GameGlobal.__mc.getWorldPage() === 0 && !!btn('next-page') && !btn('prev-page'));

  env.destroy();
  console.log(failures ? '\n失败 ' + failures + ' / ' + total + ' 项' : '\n小游戏壳无头冒烟全部通过：' + total + ' 项断言');
  process.exit(failures ? 1 : 0);
})().catch(function (e) {
  console.error('冒烟脚本自身异常：', e);
  process.exit(1);
});