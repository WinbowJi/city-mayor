/* ===== 游戏主控：状态、工具、输入、日推进、存档 ===== */
(function (CM) {
  'use strict';

  const RES_KEYS = Object.keys(CM.RES).concat(Object.keys(CM.IND), Object.keys(CM.TOUR), Object.keys(CM.MINE));
  const PAINT_TOOLS = { clear: 1, road: 1, reclaim: 1, tzone: 1 };
  RES_KEYS.forEach(function (k) { PAINT_TOOLS[k] = 1; });

  const store = {
    mem: {},
    get: function (k) {
      try { const v = localStorage.getItem(k); if (v != null) return v; } catch (e) { }
      return store.mem[k] != null ? store.mem[k] : null;
    },
    set: function (k, v) {
      try { localStorage.setItem(k, v); return true; }
      catch (e) { store.mem[k] = v; return false; }
    },
    del: function (k) {
      try { localStorage.removeItem(k); } catch (e) { }
      delete store.mem[k];
    }
  };

  const G = {
    state: null,
    worldId: null,        // 当前世界（存档）id；创建/读档后设置
    drag: null,
    panning: null,
    lastDeny: 0,
    lastTick: 0,
    lastWall: 0,          // 上一次推进游戏时间用的墙钟（毫秒），后台运行的核心
    uiAcc: 0
  };

  /* 后台推进时，一次最多补偿的真实秒数与游戏天数，防止休眠唤醒后卡死 */
  const BG_MAX_WALL_SEC = 300;
  const BG_MAX_DAYS = 500;

  /* ---------- 新局 ---------- */
  function newState(mode, seed) {
    const map = CM.mapgen(seed);
    const sandbox = mode === 'sandbox';
    return {
      v: 4,
      mode: mode,
      seed: map.seed,
      seedNum: map.seedNum,
      W: map.W, H: map.H,
      hall: map.hall,
      tiles: map.tiles,
      day: 1,
      tOfDay: 0.28,
      speed: 1,
      paused: false,
      bgRun: false,          // 后台运行：浏览器最小化/切换标签时游戏继续推进
      money: sandbox ? CM.MODE.sandbox.money : CM.startMoney(map.W, map.H),
      pop: 0, capacity: 0, jobs: 0, employed: 0, labor: 0, unemployment: 0,
      satisfaction: 58,
      pollution: 0, green: 0,
      taxRate: 0.1,
      revenue: 0, upkeep: 0, net: 0,
      revRes: 0, revBiz: 0, upkeepRoads: 0, upkeepBuildings: 0,
      tradeRevenue: 0, tradeCost: 0, tradeNet: 0, tradeIncome: 0,
      tourismIncome: 0, tourVisitors: 0, tourCap: 0, scenic: 0,
      dailyMined: {}, dailyMade: {}, stock: {},
      loans: [], loanOffers: [], loanPeriod: -1, loanMonthly: 0, loanDefaults: 0, creditLimit: 0,
      demandR: 0.6, demandC: 0.4, demandI: 0.3,
      selected: null, hover: null,
      tool: 'select',
      overlay: 'none',
      tut: { step: 0, cleared: 0, sawLayer: false },
      tutDone: false,
      summary: { cap: 0, jobs: 0, svcRates: {}, polSources: 0, trees: 0, parks: 0, sea: 0, roads: 0, land: map.W * map.H, reclaimed: 0, coastLand: 0 }
    };
  }

  G.start = function (mode, seed) {
    /* 外部入口（如分享链接 ?start=xxx）可能带非法模式，落回经营模式，避免菜单 CM.MODE[mode] 解引用崩溃 */
    if (mode !== 'manage' && mode !== 'sandbox') mode = 'manage';
    G.worldId = null;
    const st = newState(mode, seed);
    st.bgRun = G.getBgPref();
    G.state = st;
    G.lastWall = Date.now();
    CM.ui.resetHud();
    CM.sim.recompute(st);
    if (CM.sim.ensureOffers) CM.sim.ensureOffers(st);
    CM.renderer.bind(st);
    CM.ui.setTool('select');
    CM.ui.setSpeed(1);
    CM.ui.setLayer('none');
    if (CM.ui.syncBg) CM.ui.syncBg(st.bgRun);
    CM.ui.refresh(st);

    CM.ui.toast('第 1 天 · ' + (mode === 'sandbox' ? '沙盒模式，资金无限' : '经营模式，启动资金 ' + CM.money(st.money)), '');
    const narrow = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
    CM.ui.toast(narrow ? '点「工具」开荒修路，点「面板」看城市概况；单指拖动平移，双指缩放。' : '左栏开荒修路，右键取消工具，空格暂停。', '');
  };

  /* ---------- 工具 ---------- */
  G.setTool = function (key) {
    if (!G.state) return;
    G.state.tool = key;
    CM.ui.setTool(key);
    CM.renderer.canvas.classList.toggle('placing', key !== 'select');
  };

  G.setLayer = function (key) {
    const st = G.state;
    if (!st) return;
    st.overlay = key;
    CM.ui.setLayer(key);
    if (key !== 'none') {
      st.tut.sawLayer = true;
      G.tutCheck();
    }
  };

  G.setSpeed = function (sp) {
    if (!G.state) return;
    sp = Math.max(0, Math.min(CM.MAX_SPEED, Number(sp) || 0));
    G.state.speed = sp;
    CM.ui.setSpeed(sp);
  };

  /* ---------- 后台运行偏好（跨存档、跨会话） ---------- */
  G.getBgPref = function () { return store.get('cm_bg_run') === '1'; };
  G.setBgPref = function (on) {
    store.set('cm_bg_run', on ? '1' : '0');
    if (G.state) G.state.bgRun = !!on;
    G.lastWall = Date.now();
    if (CM.ui && CM.ui.syncBg) CM.ui.syncBg(!!on);
  };
  G.toggleBg = function () { G.setBgPref(!G.getBgPref()); };

  G.select = function (t) {
    if (!G.state) return;
    G.state.selected = t;
    CM.ui.refresh(G.state);
  };

  function deny(reason) {
    const now = CM.now();
    if (now - G.lastDeny < 900) return;
    G.lastDeny = now;
    if (reason) CM.ui.toast(reason, 'bad');
  }

  function canPlace(st, t, tool) {
    if (!t) return { ok: false, reason: '' };
    if (tool === 'select') return { ok: false };
    if (tool === 'demolish') {
      if (t.building && t.building.kind === 'cityhall') return { ok: false, reason: '市政厅不可拆除。' };
      if (!t.building && !t.road && !t.tzone) return { ok: false, reason: '这里没有可拆除的东西。' };
      return { ok: true, cost: 0 };
    }
    /* 海域：只能填海造陆 */
    if (t.terrain === 'sea') {
      if (tool !== 'reclaim') return { ok: false, reason: '海域不能直接建设，请先用「填海造陆」。' };
      if (!CM.landNeighbor(st, t)) return { ok: false, reason: '填海必须紧邻已有陆地。' };
      return { ok: true, cost: CM.reclaimCost(t) };
    }
    if (tool === 'reclaim') return { ok: false, reason: '这里已经是陆地。' };

    const clearCost = t.cleared ? 0 : Math.round(CM.TERRAIN[t.terrain].clearCost * CM.COST.clearSurcharge);

    if (tool === 'clear') {
      if (t.cleared) return { ok: false, reason: '这块地已经开垦过了。' };
      return { ok: true, cost: CM.TERRAIN[t.terrain].clearCost };
    }
    if (tool === 'tzone') {
      if (t.road) return { ok: false, reason: '道路上不能划旅游区。' };
      if (t.tzone) return { ok: false, reason: '这里已经是旅游区。' };
      return { ok: true, cost: 0 };
    }
    if (t.building) return { ok: false, reason: '这里已有建筑，先拆除。' };
    if (!t.cleared) return { ok: false, reason: '这块地还没开荒，先用「开荒」清出来。' };

    if (tool === 'road') {
      if (t.road) return { ok: false, reason: '这里已经是道路。' };
      return { ok: true, cost: clearCost + CM.COST.road };
    }
    const def = CM.bdef(tool);
    if (def) {
      if (t.road) return { ok: false, reason: '道路上不能建造。' };
      if (CM.TOUR[tool]) {
        if (!t.tzone) return { ok: false, reason: '旅游建筑只能建在旅游区内。' };
        if (def.coastal && !t.coast) return { ok: false, reason: '需要建在临海地块。' };
      }
      return { ok: true, cost: clearCost + def.cost };
    }
    return { ok: false };
  }

  G.preview = function (st) {
    if (!st || !st.hover || st.tool === 'select' || st.tool === 'demolish') return null;
    const tool = st.tool;
    let kind = null, def = null;
    if (tool === 'clear') kind = 'clear';
    else if (tool === 'road') kind = 'road';
    else if (tool === 'reclaim') kind = 'reclaim';
    else if (tool === 'tzone') kind = 'tzone';
    else if (CM.bdef(tool)) { kind = 'building'; def = tool; }
    else return null;
    const chk = canPlace(st, st.hover, tool);
    return { tile: st.hover, kind: kind, def: def, ok: chk.ok, cost: chk.cost || 0, reason: chk.reason || '' };
  };

  function applyTool(t, tool) {
    const st = G.state;
    if (!st || !t) return false;
    const chk = canPlace(st, t, tool);
    if (!chk.ok) { deny(chk.reason); return false; }

    if (chk.cost > 0 && st.mode !== 'sandbox') {
      if (st.money < chk.cost) {
        deny('资金不足：需要 ' + CM.money(chk.cost));
        return false;
      }
      st.money -= chk.cost;
    }

    if (tool === 'demolish') {
      if (t.building) {
        const def = CM.bdef(t.building.kind);
        if (st.mode !== 'sandbox' && def && def.cost) st.money += Math.round(def.cost * CM.COST.refund);
        t.building = null;
      } else if (t.road) {
        t.road = false;
        if (st.mode !== 'sandbox') st.money += Math.round(CM.COST.road * CM.COST.refund);
      } else if (t.tzone) {
        t.tzone = false;
      }
    } else if (tool === 'clear') {
      if (!t.cleared) { t.cleared = true; st.tut.cleared++; }
    } else if (tool === 'road') {
      if (!t.cleared) { t.cleared = true; st.tut.cleared++; }
      t.road = true;
      t.zone = null;
    } else if (tool === 'tzone') {
      t.tzone = true;
    } else if (CM.bdef(tool)) {
      if (!t.cleared) { t.cleared = true; st.tut.cleared++; }
      t.zone = null;
      if (tool === 'mine') CM.ensureDeposit(st, t);
      t.building = { kind: tool, active: true, idle: 0 };
    } else if (tool === 'reclaim') {
      t.terrain = 'reclaimed';
      t.reclaimed = true;
      t.cleared = true;
      t.depth = 0;
      CM.recomputeDepths(st);
    }

    CM.sim.recompute(st);
    CM.renderer.markTerrain();
    CM.ui.refresh(st);
    G.tutCheck();
    return true;
  }

  G.demolishSelected = function () {
    const st = G.state;
    if (!st || !st.selected) return;
    applyTool(st.selected, 'demolish');
    CM.ui.refresh(st);
  };

  /* ---------- 引导 ---------- */
  G.tutCheck = function () {
    const st = G.state;
    if (!st || st.tutDone) return;
    let guard = 0;
    while (guard++ < 7) {
      const step = st.tut.step;
      let ok = false;
      if (step === 0) ok = st.tut.cleared >= 3;
      else if (step === 1) {
        for (let i = 0; i < st.tiles.length; i++) if (st.tiles[i].road && st.tiles[i].roadConn) { ok = true; break; }
      } else if (step === 2) {
        let b = 0;
        for (let i = 0; i < st.tiles.length; i++) if (CM.RES[st.tiles[i].building && st.tiles[i].building.kind]) b++;
        ok = b >= 4;
      } else if (step === 3) {
        let w = false, p = false;
        for (let i = 0; i < st.tiles.length; i++) {
          const b = st.tiles[i].building;
          if (!b) continue;
          const d = CM.PUB[b.kind];
          if (d && d.svc === 'water') w = true;
          if (d && d.svc === 'power') p = true;
        }
        ok = w && p;
      } else if (step === 4) {
        let c = 0;
        for (let i = 0; i < st.tiles.length; i++) {
          const k = st.tiles[i].building && st.tiles[i].building.kind;
          if (k && CM.RES[k] && CM.RES[k].zone === 'C') c++;
        }
        ok = c >= 2;
      } else if (step === 5) {
        ok = st.tut.sawLayer;
      } else {
        st.tutDone = true;
        break;
      }
      if (!ok) break;
      st.tut.step++;
      if (st.tut.step >= CM.TUTORIAL.length) {
        st.tutDone = true;
        CM.ui.toast('引导完成。接下来怎么规划，你说了算。', 'good');
        break;
      }
      CM.ui.toast('✓ 引导 ' + st.tut.step + '/' + CM.TUTORIAL.length, 'good');
    }
    CM.ui.refresh(st);
  };

  /* ---------- 日推进 ---------- */
  function dayTick() {
    const st = G.state;
    if (!st) return;
    CM.sim.tick(st);
    if ((st.day - 1) % (CM.DAYS_PER_MONTH * 3) === 0) G.saveCurrent();
  }

  /* 按经过的真实秒数推进游戏时间；后台运行时由 rAF 与定时器共用，靠 lastWall 去重 */
  function advance(st, seconds) {
    if (!st || st.paused || st.speed <= 0 || CM.ui.modalOpen) return;
    const dayLen = CM.DAY_SECONDS / st.speed;
    st.tOfDay += seconds / dayLen;
    let guard = 0;
    while (st.tOfDay >= 1 && guard++ < BG_MAX_DAYS) {
      st.tOfDay -= 1;
      dayTick();
    }
    if (st.tOfDay >= 1) st.tOfDay = st.tOfDay % 1; /* 超出上限的整天丢弃，避免卡死 */
  }

  function pumpGame() {
    const st = G.state;
    const now = Date.now();
    if (!st) { G.lastWall = now; return; }
    let dt = (now - G.lastWall) / 1000;
    G.lastWall = now;
    if (!(dt > 0)) return;

    if (st.bgRun) {
      /* 后台运行：标签页隐藏、浏览器最小化时定时器仍会触发，按真实经过时间补算。
       * 单次最多补 BG_MAX_WALL_SEC 秒，避免休眠唤醒后一次算上千天。 */
      advance(st, Math.min(dt, BG_MAX_WALL_SEC));
    } else {
      /* 普通模式：仅页面可见时推进，仍旧每帧限幅，切回标签不瞬移 */
      if (document.hidden) return;
      advance(st, Math.min(dt, 0.25));
    }
  }

  function loop(ts) {
    const st = G.state;
    /* 渲染帧间隔仍用 rAF 时间戳并限幅，只影响动画平滑度 */
    const rdt = Math.min(0.1, (ts - G.lastTick) / 1000 || 0.016);
    G.lastTick = ts;

    /* rAF 与后台定时器都调用同一个泵，靠 lastWall 去重：
     * 页面可见时 rAF 高频推进（平滑），隐藏后 rAF 停、定时器接管（继续走）。 */
    pumpGame();
    if (st) CM.renderer.frame(st, rdt);

    G.uiAcc += rdt;
    if (G.uiAcc > 0.1 && st) {
      G.uiAcc = 0;
      CM.ui.refresh(st);
    }
    requestAnimationFrame(loop);
  }

  /* ---------- 输入 ---------- */
  function bindInput() {
    const cv = CM.renderer.canvas;

    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    cv.addEventListener('mousedown', function (e) {
      if (!G.state || CM.ui.modalOpen) return;
      const st = G.state;
      if (e.button === 2) { G.setTool('select'); return; }
      if (e.button === 1) {
        G.panning = { x: e.clientX, y: e.clientY, camx: CM.renderer.cam.x, camy: CM.renderer.cam.y };
        cv.classList.add('dragging');
        e.preventDefault();
        return;
      }
      if (e.button !== 0) return;

      const t = CM.renderer.pick(e.clientX, e.clientY);
      if (st.tool === 'select') {
        G.drag = { tool: 'select', x: e.clientX, y: e.clientY, camx: CM.renderer.cam.x, camy: CM.renderer.cam.y, moved: false, tile: t };
        return;
      }
      if (PAINT_TOOLS[st.tool]) {
        G.drag = { tool: st.tool, last: null, moved: false };
        if (applyTool(t, st.tool)) G.drag.last = t;
        else G.drag.blocked = true;
        return;
      }
      applyTool(t, st.tool);
    });

    window.addEventListener('mousemove', function (e) {
      const st = G.state;
      if (!st) return;

      if (G.panning) {
        CM.renderer.cam.x = G.panning.camx + (e.clientX - G.panning.x);
        CM.renderer.cam.y = G.panning.camy + (e.clientY - G.panning.y);
        CM.renderer.clampCam();
        return;
      }

      const t = CM.renderer.pick(e.clientX, e.clientY);
      if (t !== st.hover) st.hover = t;

      if (G.drag && G.drag.tool === 'select') {
        const dx = e.clientX - G.drag.x, dy = e.clientY - G.drag.y;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) G.drag.moved = true;
        if (G.drag.moved) {
          CM.renderer.cam.x = G.drag.camx + dx;
          CM.renderer.cam.y = G.drag.camy + dy;
          CM.renderer.clampCam();
        }
        return;
      }

      if (G.drag && PAINT_TOOLS[G.drag.tool] && !G.drag.blocked) {
        G.drag.moved = true;
        /* 光标移出网格时 pick() 返回 null：本帧跳过，保留 last 等回到地图再续画 */
        if (!t || !G.drag.last || G.drag.last === t) return;
        lineTiles(G.drag.last, t, function (tt) {
          if (tt && applyTool(tt, G.drag.tool)) G.drag.last = tt;
        });
        G.drag.last = t;
      }
    });

    window.addEventListener('mouseup', function () {
      if (G.panning) {
        G.panning = null;
        CM.renderer.canvas.classList.remove('dragging');
        return;
      }
      const st = G.state;
      if (!st) return;
      if (G.drag) {
        if (G.drag.tool === 'select' && !G.drag.moved) G.select(G.drag.tile);
        G.drag = null;
      }
    });

    cv.addEventListener('wheel', function (e) {
      if (!G.state) return;
      e.preventDefault();
      CM.renderer.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
    }, { passive: false });

    /* ---------- 触屏：单指拖刷/平移，双指捏合缩放 + 平移 ---------- */
    let touchG = null;
    function tDist(a, b) {
      const dx = a.clientX - b.clientX, dy = a.clientY - b.clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }
    function tMid(a, b) { return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; }
    cv.addEventListener('touchstart', function (e) {
      if (!G.state || CM.ui.modalOpen) return;
      const st = G.state;
      if (e.touches.length === 2) {
        e.preventDefault();
        const a = e.touches[0], b = e.touches[1], mid = tMid(a, b);
        const z = CM.renderer.cam.zoom;
        touchG = { dist: tDist(a, b) || 1, zoom: z,
          wx: (mid.x - CM.renderer.cam.x) / z, wy: (mid.y - CM.renderer.cam.y) / z };
        G.drag = null;
        return;
      }
      if (e.touches.length !== 1 || touchG) return;
      e.preventDefault();
      const p = e.touches[0];
      const t = CM.renderer.pick(p.clientX, p.clientY);
      st.hover = t;
      if (st.tool === 'select') {
        G.drag = { tool: 'select', x: p.clientX, y: p.clientY, camx: CM.renderer.cam.x, camy: CM.renderer.cam.y, moved: false, tile: t };
        return;
      }
      if (PAINT_TOOLS[st.tool]) {
        G.drag = { tool: st.tool, last: null, moved: false };
        if (applyTool(t, st.tool)) G.drag.last = t;
        else G.drag.blocked = true;
        return;
      }
      applyTool(t, st.tool);
    }, { passive: false });

    window.addEventListener('touchmove', function (e) {
      const st = G.state;
      if (!st) return;
      if (e.touches.length === 2 && touchG) {
        e.preventDefault();
        const a = e.touches[0], b = e.touches[1], mid = tMid(a, b);
        const nz = CM.clamp(touchG.zoom * (tDist(a, b) / touchG.dist), 0.3, 2.6);
        CM.renderer.cam.zoom = nz;
        CM.renderer.cam.x = mid.x - touchG.wx * nz;
        CM.renderer.cam.y = mid.y - touchG.wy * nz;
        CM.renderer.clampCam();
        return;
      }
      if (e.touches.length !== 1 || !G.drag || touchG) return;
      e.preventDefault();
      const p = e.touches[0];
      const t = CM.renderer.pick(p.clientX, p.clientY);
      if (t !== st.hover) st.hover = t;
      if (G.drag.tool === 'select') {
        const dx = p.clientX - G.drag.x, dy = p.clientY - G.drag.y;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) G.drag.moved = true;
        if (G.drag.moved) {
          CM.renderer.cam.x = G.drag.camx + dx;
          CM.renderer.cam.y = G.drag.camy + dy;
          CM.renderer.clampCam();
        }
        return;
      }
      if (PAINT_TOOLS[G.drag.tool] && !G.drag.blocked) {
        G.drag.moved = true;
        if (!t || !G.drag.last || G.drag.last === t) return;
        lineTiles(G.drag.last, t, function (tt) {
          if (tt && applyTool(tt, G.drag.tool)) G.drag.last = tt;
        });
        G.drag.last = t;
      }
    }, { passive: false });

    function touchEnd(e) {
      if (touchG) {
        if (!e.touches || e.touches.length < 2) touchG = null;
        return;
      }
      if (!G.drag) return;
      if (e.touches && e.touches.length > 0) return;
      if (G.drag.tool === 'select' && !G.drag.moved && G.state) G.select(G.state.hover);
      G.drag = null;
    }
    window.addEventListener('touchend', touchEnd);
    window.addEventListener('touchcancel', touchEnd);

    window.addEventListener('keydown', function (e) {
      /* Esc 关弹窗 / 退出沉浸模式优先级最高：开始界面（尚无对局）也要能关，因此放在 st 判空之前 */
      if (e.key === 'Escape' && CM.ui.immersive && CM.ui.immersive()) {
        CM.ui.setImmersive(false);
        return;
      }
      if (e.key === 'Escape' && CM.ui.modalOpen) {
        CM.ui.closeModal();
        return;
      }
      const st = G.state;
      if (!st) return;
      /* 焦点在输入控件上时让按键归输入框，避免自定义速度打字时误触变速、暂停与切工具 */
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
      /* 带 Ctrl/Meta/Alt 的组合键留给浏览器/系统（如 Ctrl+数字切标签、Alt+D 聚焦地址栏），不触发游戏快捷键 */
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        G.setTool('select');
        G.select(null);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (CM.ui.modalOpen) return;
        if (st.speed > 0) { G._sp = st.speed; G.setSpeed(0); }
        else G.setSpeed(G._sp || 1);
        return;
      }
      /* 弹窗打开时屏蔽数字变速、镜头平移与切工具，避免遮挡下误改底层游戏状态
         （Esc 关弹窗在监听器最前面处理，空格的弹窗语义在上方处理） */
      if (CM.ui.modalOpen) return;
      if (k === 'i' && CM.ui.setImmersive) { CM.ui.setImmersive(!CM.ui.immersive()); return; }
      if (e.key === '0') G.setSpeed(0);
      if (e.key === '1') G.setSpeed(1);
      if (e.key === '2') G.setSpeed(2);
      if (e.key === '3') G.setSpeed(4);
      if (e.key === '4') G.setSpeed(8);
      if (e.key === '5') G.setSpeed(16);
      if (e.key === '6') G.setSpeed(32);
      if (e.key === '7') G.setSpeed(64);
      if (e.key === '8') G.setSpeed(128);
      const step = 46;
      if (k === 'a' || e.key === 'ArrowLeft') CM.renderer.panBy(step, 0);
      if (k === 'd' || e.key === 'ArrowRight') CM.renderer.panBy(-step, 0);
      if (k === 'w' || e.key === 'ArrowUp') CM.renderer.panBy(0, step);
      if (k === 's' || e.key === 'ArrowDown') CM.renderer.panBy(0, -step);
      if (k === 'q') G.setTool('clear');
      if (k === 'e') G.setTool('road');
    });
  }

  function lineTiles(a, b, cb) {
    let x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y;
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let guard = 0;
    while (guard++ < 200) {
      cb(CM.game.state.tiles[y0 * CM.game.state.W + x0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  /* ---------- 存档（1 个自动档 + 不限数量的命名手动档） ---------- */
  const AUTO_ID = 'auto';
  const INDEX_KEY = 'cm_save_index_v2';
  const LEGACY_SLOTS = { s1: '存档位 一', s2: '存档位 二', s3: '存档位 三' };
  function key(id) { return 'cm_save_' + id; }

  function readIndex() {
    let idx = null;
    const raw = store.get(INDEX_KEY);
    if (raw != null) {
      try { idx = JSON.parse(raw); } catch (e) { idx = null; }
    }
    let dirty = false;
    if (!Array.isArray(idx)) {
      /* 一次性迁移：旧版固定三槽（s1/s2/s3）收编进索引 */
      idx = [];
      Object.keys(LEGACY_SLOTS).forEach(function (sid) {
        if (store.get(key(sid))) idx.push({ id: sid, name: LEGACY_SLOTS[sid], at: 0 });
      });
      dirty = true;
    }
    idx = idx.filter(function (e) { return e && typeof e.id === 'string'; }).slice(0, 200);
    /* 旧「自动存档」槽迁移为普通世界，不再作为独立自动档出现在列表里 */
    if (store.get(key(AUTO_ID)) && !idx.some(function (e) { return e.id === AUTO_ID; })) {
      idx.unshift({ id: AUTO_ID, name: '旧自动存档', at: 0 });
      dirty = true;
    }
    if (dirty) writeIndex(idx);
    return idx;
  }
  function writeIndex(idx) { return store.set(INDEX_KEY, JSON.stringify(idx.slice(0, 200))); }
  function newSaveId() {
    return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }
  function defaultSaveName(st) {
    const c = CM.sim.calendar(st.day);
    const d = new Date();
    const pad = function (n) { return String(n).padStart(2, '0'); };
    return (st.mode === 'sandbox' ? '沙盒' : '经营') + ' · 第 ' + c.year + ' 年 ' + c.month + ' 月 · ' +
      pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function defaultWorldName(st) {
    const d = new Date();
    const pad = function (n) { return String(n).padStart(2, '0'); };
    return (st.mode === 'sandbox' ? '沙盒世界' : '经营世界') + ' · ' +
      pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function describeSave(raw) {
    try {
      const d = JSON.parse(raw).data;
      const c = CM.sim.calendar(d.day);
      const landPct = d.tiles ? Math.round(d.tiles.filter(function (t) { return t.terrain !== 'sea'; }).length / d.tiles.length * 100) : 0;
      return (d.mode === 'sandbox' ? '沙盒' : '经营') + ' · 海岛 ' + d.W + '×' + d.H + '（陆地 ' + landPct + '%）' +
        ' · 第 ' + c.year + ' 年 ' + c.month + ' 月 ' + c.day + ' 日 · 人口 ' + Math.round(d.pop) +
        ' · 种子 ' + (d.seed != null ? d.seed : '—') +
        ' · ' + new Date(d.savedAt || 0).toLocaleString('zh-CN', { hour12: false });
    } catch (e) { return '存档损坏'; }
  }

  /* 序列化当前对局为存档对象 */
  G.serialize = function () {
    const st = G.state;
    if (!st) return null;
    const data = {};
    for (const k in st) {
      if (k === 'selected' || k === 'hover') continue;
      data[k] = st[k];
    }
    data.selectedIdx = st.selected ? (st.selected.y * st.W + st.selected.x) : -1;
    data.savedAt = Date.now();
    return { v: 4, data: data };
  };

  /* 写入指定存档 id（纯写入，索引由 createSave/importAsNew 管理）。返回是否落盘成功 */
  G.saveGame = function (id) {
    const obj = G.serialize();
    if (!obj) return false;
    return store.set(key(id), JSON.stringify(obj));
  };

  /* 新建一个命名存档，返回 {id, name}；失败（如存储配额不足）返回 null */
  G.createSave = function (name) {
    const id = newSaveId();
    const finalName = String(name || '').trim().slice(0, 40) || defaultSaveName(G.state);
    if (!G.saveGame(id)) return null;
    const idx = readIndex();
    idx.unshift({ id: id, name: finalName, at: Date.now() });
    if (!writeIndex(idx)) { store.del(key(id)); return null; }
    return { id: id, name: finalName };
  };

  /* 世界即存档：创建世界时立刻落盘，并成为当前世界 */
  G.createWorld = function (name, mode, seed) {
    G.start(mode, seed);
    const id = newSaveId();
    G.worldId = id;
    const finalName = String(name || '').trim().slice(0, 40) || defaultWorldName(G.state);
    const obj = G.serialize();
    if (!obj || !store.set(key(id), JSON.stringify(obj))) { G.worldId = null; G.state = null; return null; }
    const idx = readIndex();
    idx.unshift({ id: id, name: finalName, at: Date.now() });
    if (!writeIndex(idx)) { store.del(key(id)); G.worldId = null; G.state = null; return null; }
    return { id: id, name: finalName };
  };

  /* 世界自动写入：所有自动保存动作都写回当前世界 id，不再产生独立自动档 */
  G.saveCurrent = function () {
    if (!G.state || !G.worldId) return false;
    if (!G.saveGame(G.worldId)) return false;
    const idx = readIndex();
    const entry = idx.find(function (e) { return e.id === G.worldId; });
    if (entry) { entry.at = Date.now(); writeIndex(idx); }
    return true;
  };

  /* 用当前对局覆盖已有世界存档 */
  G.overwriteSave = function (id) {
    const idx = readIndex();
    const entry = idx.find(function (e) { return e.id === id; });
    if (!entry) return false;
    if (!G.saveGame(id)) return false;
    entry.at = Date.now();
    writeIndex(idx);
    return true;
  };

  G.renameSave = function (id, name) {
    const finalName = String(name || '').trim().slice(0, 40);
    if (!finalName) return false;
    const idx = readIndex();
    const entry = idx.find(function (e) { return e.id === id; });
    if (!entry) return false;
    entry.name = finalName;
    return writeIndex(idx);
  };

  /* 旧存档迁移：住宅/商业/工业区划换算成对应建筑；旧工业 I1/I2/I3 换成新工厂；补齐新字段 */
  function migrateZones(st) {
    if (!st || !Array.isArray(st.tiles)) return;
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (!t) continue;
      if (t.building && CM.LEGACY_IND[t.building.kind]) t.building.kind = CM.LEGACY_IND[t.building.kind];
      if (t.zone) {
        if (!t.building) {
          const k = t.zone === 'I' ? 'food' : (CM.ZONE_LEVELS[t.zone] && CM.ZONE_LEVELS[t.zone][0]);
          if (k && CM.bdef(k)) {
            t.cleared = true;
            t.building = { kind: k, active: true, idle: 0 };
          }
        }
        t.zone = null;
      }
      if (t.tzone == null) t.tzone = false;
      if (typeof t.scenic !== 'number') t.scenic = 0;
      if (t.building && t.building.kind === 'mine') CM.ensureDeposit(st, t);
    }
  }

  function normalizeState(st) {
    st.seed = CM.normalizeSeed(st.seed) || '—';
    st.seedNum = CM.seedToNum(st.seed);
    if (!Array.isArray(st.loans)) st.loans = [];
    if (!Array.isArray(st.loanOffers)) st.loanOffers = [];
    if (typeof st.loanPeriod !== 'number') st.loanPeriod = -1;
    if (typeof st.loanMonthly !== 'number' || !isFinite(st.loanMonthly)) st.loanMonthly = 0;
    if (typeof st.loanDefaults !== 'number') st.loanDefaults = 0;
    if (typeof st.scenic !== 'number') st.scenic = 0;
    if (typeof st.tourCap !== 'number') st.tourCap = 0;
    if (typeof st.tourismIncome !== 'number') st.tourismIncome = 0;
    if (typeof st.tradeIncome !== 'number') st.tradeIncome = 0;
    if (typeof st.tradeRevenue !== 'number') st.tradeRevenue = 0;
    const nTax = (typeof st.taxRate === 'number' && isFinite(st.taxRate)) ? st.taxRate : 0.1;
    const nSat = (typeof st.satisfaction === 'number' && isFinite(st.satisfaction)) ? st.satisfaction : 58;
    if (typeof st.revRes !== 'number' || !isFinite(st.revRes)) st.revRes = (st.pop || 0) * 90 * nTax * (0.72 + 0.28 * nSat / 100);
    if (typeof st.revBiz !== 'number' || !isFinite(st.revBiz)) st.revBiz = (st.jobs || 0) * 130 * nTax;
    if (typeof st.upkeepRoads !== 'number' || !isFinite(st.upkeepRoads)) st.upkeepRoads = ((st.summary && st.summary.roads) || 0) * CM.COST.roadUpkeep;
    if (typeof st.upkeepBuildings !== 'number' || !isFinite(st.upkeepBuildings)) st.upkeepBuildings = Math.max(0, (st.upkeep || 0) - st.upkeepRoads);
    if (typeof st.tradeCost !== 'number') st.tradeCost = 0;
    if (!st.stock || typeof st.stock !== 'object') st.stock = {};
    if (!st.dailyMined || typeof st.dailyMined !== 'object') st.dailyMined = {};
    if (!st.dailyMade || typeof st.dailyMade !== 'object') st.dailyMade = {};
    migrateZones(st);
    return st;
  }

  G.loadGame = function (id) {
    const raw = store.get(key(id));
    if (!raw) return false;
    let obj;
    try { obj = JSON.parse(raw); } catch (e) { return false; }
    if (!obj || obj.v !== 4 || !obj.data || !obj.data.tiles) return false;
    const st = obj.data;
    if (st.tiles.length !== st.W * st.H) return false;
    st.selected = st.selectedIdx >= 0 ? st.tiles[st.selectedIdx] : null;
    st.hover = null;
    st.paused = false;
    /* speed=0 是合法暂停态，|| 1 会把它误恢复成运行；与 validateImport 的 typeof 守卫一致 */
    st.speed = typeof st.speed === 'number' ? st.speed : 1;
    if (st.bgRun == null) st.bgRun = G.getBgPref();
    delete st.selectedIdx;
    normalizeState(st);

    if (G.state && G.worldId && G.worldId !== id) G.saveCurrent();
    G.state = st;
    G.worldId = id;
    G.lastWall = Date.now();
    CM.ui.resetHud();
    CM.sim.recompute(st);
    if (CM.sim.ensureOffers) CM.sim.ensureOffers(st);
    CM.renderer.bind(st);
    CM.ui.hideStart();
    CM.ui.setTool(st.tool || 'select');
    CM.ui.setLayer(st.overlay || 'none');
    CM.ui.setSpeed(st.speed);
    if (CM.ui.syncBg) CM.ui.syncBg(st.bgRun);
    CM.ui.refresh(st);
    return true;
  };

  G.getSaveRaw = function (id) { return store.get(key(id)); };

  G.deleteSave = function (id) {
    store.del(key(id));
    const idx = readIndex().filter(function (e) { return e.id !== id; });
    writeIndex(idx);
    if (G.worldId === id) G.worldId = null;
  };

  /* 导出当前游戏为可下载的文本（JSON）。携带版本号与元数据，便于跨设备迁移。 */
  G.exportGame = function () {
    const obj = G.serialize();
    if (!obj) return null;
    obj.app = 'city-mayor';
    return JSON.stringify(obj, null, 0);
  };

  /* 校验并规范化导入数据，返回 {ok, st} 或 {ok:false, reason} */
  G.validateImport = function (text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, reason: '文件不是有效的 JSON' }; }
    if (!obj || obj.v !== 4 || !obj.data) return { ok: false, reason: '存档版本不符（需要 v4）' };
    const st = obj.data;
    if (!Array.isArray(st.tiles) || !st.W || !st.H) return { ok: false, reason: '存档缺少地图数据' };
    if (st.tiles.length !== st.W * st.H) return { ok: false, reason: '地图数据尺寸不一致（' + st.tiles.length + ' ≠ ' + st.W * st.H + '）' };
    if (!st.hall || typeof st.hall.x !== 'number' || typeof st.hall.y !== 'number') return { ok: false, reason: '存档缺少市政厅坐标' };
    if (!CM.tileAt(st, st.hall.x, st.hall.y)) return { ok: false, reason: '市政厅坐标超出地图范围' };
    /* 逐格校验结构：空地块、坐标越界或非法地形都会在 recompute/渲染时空指针崩溃 */
    for (let i = 0; i < st.tiles.length; i++) {
      const tile = st.tiles[i];
      if (!tile || typeof tile.x !== 'number' || typeof tile.y !== 'number' ||
          tile.x < 0 || tile.x >= st.W || tile.y < 0 || tile.y >= st.H ||
          !CM.TERRAIN[tile.terrain]) {
        return { ok: false, reason: '地图数据存在损坏的地块（第 ' + (i + 1) + ' 格）' };
      }
    }
    if (!st.day || typeof st.day !== 'number') st.day = 1;
    /* 补齐新版本才有的字段，保证旧存档导入后不崩 */
    if (st.bgRun == null) st.bgRun = false;
    if (typeof st.tOfDay !== 'number') st.tOfDay = 0.28;
    if (typeof st.speed !== 'number') st.speed = 1;
    if (!st.summary) st.summary = { cap: 0, jobs: 0, svcRates: {}, land: st.W * st.H };
    /* 引导字段缺失会在首次操作的 tutCheck 中空指针，按新局默认值补齐并视为已完成 */
    if (!st.tut) st.tut = { step: 0, cleared: 0, sawLayer: false };
    if (typeof st.tutDone !== 'boolean') st.tutDone = true;
    /* 模式非法会在 showMenu 的 CM.MODE[mode] 处解引用崩溃；
     * 经济/人口标量缺失或非有限数会让首次月结把金库与人口污染成 NaN，按新局默认值补齐 */
    if (st.mode !== 'manage' && st.mode !== 'sandbox') st.mode = 'manage';
    if (typeof st.taxRate !== 'number' || !isFinite(st.taxRate)) st.taxRate = 0.1;
    if (typeof st.money !== 'number' || !isFinite(st.money)) st.money = CM.startMoney(st.W, st.H);
    if (typeof st.pop !== 'number' || !isFinite(st.pop)) st.pop = 0;
    if (typeof st.satisfaction !== 'number' || !isFinite(st.satisfaction)) st.satisfaction = 58;
    /* 种子只用于展示/分享：任意字符最多 32 个字符，去首尾空白 */
    if (st.seed != null) st.seed = CM.normalizeSeed(st.seed) || '—';
    normalizeState(st);
    return { ok: true, st: st };
  };

  /* 把校验通过的 state 写入指定存档 id */
  G.importIntoSlot = function (st, id) {
    st.selected = st.selectedIdx >= 0 ? st.tiles[st.selectedIdx] : null;
    st.hover = null;
    st.selectedIdx = -1;
    st.paused = false;
    delete st.savedAt;
    delete st.app;
    return store.set(key(id), JSON.stringify({ v: 4, data: st }));
  };

  /* 导入的城市直接存为一个新的命名存档，返回新 id（失败返回 null） */
  G.importAsNew = function (st, name) {
    const id = newSaveId();
    if (!G.importIntoSlot(st, id)) return null;
    const idx = readIndex();
    idx.unshift({ id: id, name: String(name || '').trim().slice(0, 40) || defaultSaveName(st), at: Date.now() });
    if (!writeIndex(idx)) { store.del(key(id)); return null; }
    return id;
  };

  G.slotName = function (id) {
    const entry = readIndex().find(function (e) { return e.id === id; });
    return entry ? entry.name : id;
  };

  /* 世界列表按索引顺序（新建的在前） */
  G.listSaves = function () {
    const out = [];
    readIndex().forEach(function (entry) {
      const raw = store.get(key(entry.id));
      out.push({
        id: entry.id,
        name: entry.name,
        desc: raw ? describeSave(raw) : '空存档位',
        exists: !!raw,
        at: entry.at || 0,
        isCurrent: entry.id === G.worldId
      });
    });
    return out;
  };

  G.hasSave = function () {
    return readIndex().some(function (e) { return !!store.get(key(e.id)); });
  };

  G.toStart = function () {
    if (G.state && G.worldId) G.saveCurrent();
    G.state = null;
    G.worldId = null;
    CM.ui.lastChips = ''; CM.ui.lastSide = ''; CM.ui.lastInfo = ''; CM.ui.lastDate = '';
    CM.ui.showStart(function (mode, seed) { G.start(mode, seed); }, G.hasSave());
  };

  G.init = function () {
    CM.renderer.init(CM.$('#world'));
    bindInput();
    CM.ui.init();
    requestAnimationFrame(loop);
    /* 后台运行的心跳：浏览器对隐藏标签的 setInterval 会降频（约 1Hz），
     * 但靠墙钟差值补算，游戏时间仍连续。rAF 在隐藏时通常完全暂停，不能只靠它。 */
    setInterval(function () {
      if (G.state && G.state.bgRun) pumpGame();
    }, 1000);
    CM.ui.showStart(function (mode, seed) { G.start(mode, seed); }, G.hasSave());

    window.addEventListener('pagehide', function () {
      G.saveCurrent();
    });
    document.addEventListener('visibilitychange', function () {
      if (!G.state) return;
      G.saveCurrent();
      /* 切回可见时校准墙钟，避免把隐藏这段时间重复计入普通模式 */
      if (!document.hidden) G.lastWall = Date.now();
    });
  };

  /* ---------- 开发自测：?demo=1&d=180&tod=0.5&size=24 ---------- */
  G.demo = function (opts) {
    opts = opts || {};
    CM.ui.hideStart();
    G.start('manage', opts.seed || '20261115');
    const st = G.state;
    st.tutDone = true;
    st.money = 900000;

    /* 只动陆地，海面保持原样 */
    function land(x, y) { const t = CM.tileAt(st, x, y); return (t && t.terrain !== 'sea') ? t : null; }
    function clearAt(x, y) { const t = land(x, y); if (t) { t.cleared = true; if (t.terrain === 'forest' || t.terrain === 'hill') t.terrain = 'grass'; } }
    function road(x, y) {
      const t = land(x, y);
      if (t && !t.building) { clearAt(x, y); t.road = true; t.zone = null; }
    }
    function build(x, y, kind) {
      const t = land(x, y);
      if (t && !t.road) { clearAt(x, y); t.zone = null; t.building = { kind: kind, active: true, idle: 0 }; }
      return !!t;
    }
    /* 在指定点附近找一块空陆地 */
    function buildNear(cx0, cy0, kind, rad) {
      rad = rad || 4;
      for (let d = 0; d <= rad; d++) {
        for (let dy = -d; dy <= d; dy++) {
          for (let dx = -d; dx <= d; dx++) {
            if (Math.abs(dx) + Math.abs(dy) !== d) continue;
            const t = land(cx0 + dx, cy0 + dy);
            if (!t || t.building || t.road || t.terrain === 'beach') continue;
            clearAt(cx0 + dx, cy0 + dy);
            t.building = { kind: kind, active: true, idle: 0 };
            return t;
          }
        }
      }
      return null;
    }

    const cx = st.hall.x, cy = st.hall.y;
    let x, y;
    const rx = Math.max(3, Math.round(st.W * 0.16)), ry = Math.max(3, Math.round(st.H * 0.12));

    /* 三条横街 + 两侧纵街，只铺在陆地上 */
    for (const yy of [cy - 3, cy + 1, cy + 5]) {
      for (x = cx - rx; x <= cx + rx; x++) road(x, yy);
    }
    for (const xx of [cx - rx, cx + rx]) {
      for (y = cy - 3; y <= cy + 5; y++) road(xx, y);
    }
    road(cx, cy + 1); road(cx - 1, cy + 1); road(cx + 1, cy + 1);

    /* 公共设施（就近找陆地落位） */
    buildNear(cx - 4, cy - 3, 'water');
    buildNear(cx + 3, cy - 3, 'power');
    buildNear(cx - 1, cy - 4, 'school2');
    buildNear(cx + 6, cy - 3, 'hospital');
    buildNear(cx - 6, cy - 1, 'park2');
    buildNear(cx + 6, cy + 2, 'police');
    buildNear(cx + 6, cy + 4, 'fire');
    buildNear(cx - 6, cy + 4, 'waste');
    buildNear(cx - 2, cy + 6, 'wind');
    buildNear(cx + 2, cy + 6, 'waterSmall');

    /* 私营建筑：直接落成，混合档次让演示城市更自然 */
    for (x = cx - 5; x <= cx + 5; x++) { build(x, cy - 2, x % 2 ? 'R2' : 'R1'); build(x, cy - 1, 'R1'); }
    for (x = cx - 5; x <= cx + 5; x++) { build(x, cy + 2, 'C1'); build(x, cy + 3, x % 3 ? 'C2' : 'C1'); }
    for (x = cx - 5; x <= cx - 1; x++) { build(x, cy + 4, x % 2 ? 'warehouse' : 'food'); }

    /* 演示：在岛边填出一块新地 */
    let reclaimDemo = 0;
    for (let yy = 0; yy < st.H && reclaimDemo < 6; yy++) {
      for (let xx = 0; xx < st.W && reclaimDemo < 6; xx++) {
        const t = CM.tileAt(st, xx, yy);
        if (!t || t.terrain !== 'sea' || t.depth !== 0) continue;
        t.terrain = 'reclaimed'; t.reclaimed = true; t.cleared = true;
        reclaimDemo++;
      }
    }
    CM.recomputeDepths(st);

    CM.sim.recompute(st);
    CM.renderer.markTerrain();
    const days = opts.days || 180;
    for (let i = 0; i < days; i++) CM.sim.tick(st);
    CM.sim.recompute(st);
    CM.renderer.markTerrain();
    if (opts.tod != null) st.tOfDay = opts.tod;
    st.speed = 0;
    CM.ui.setSpeed(0);
    CM.renderer.centerOnTile(st.hall.x, st.hall.y);
    CM.ui.refresh(st);
  };

  CM.game = G;

})(window.CM);
