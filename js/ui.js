/* ===== 界面 ===== */
(function (CM) {
  'use strict';

  const U = {
    els: {},
    modalOpen: false,
    lastChips: '',
    lastSide: '',
    lastInfo: '',
    lastDate: '',
    lastClock: '',
    onModalClose: null
  };

  const TOOLS = [
    { key: 'select', name: '查看', sub: '点击地块看详情' },
    { key: 'clear', name: '开荒', sub: '¥180 起 / 块' },
    { key: 'reclaim', name: '填海造陆', sub: '¥800 起 / 块 · 需临陆' },
    { key: 'tzone', name: '旅游区', sub: '划定旅游地块 · 免费' },
    { key: 'road', name: '道路', sub: '¥400 / 块 · 需连通市政厅' },
    { key: 'demolish', name: '拆除', sub: '返还 40% 造价' }
  ];

  const CHIPS = [
    { key: 'money', label: '金库', cls: function (s) { return s.money < 0 ? 'bad' : ''; }, val: function (s) { return CM.money(s.money); } },
    { key: 'pop', label: '人口', cls: function () { return ''; }, val: function (s) { return CM.num(s.pop); } },
    { key: 'jobs', label: '岗位', cls: function () { return ''; }, val: function (s) { return CM.num(s.jobs); } },
    { key: 'emp', label: '就业率', cls: function (s) { return (1 - s.unemployment) >= 0.92 ? 'good' : (1 - s.unemployment) < 0.75 ? 'bad' : 'warn'; },
      val: function (s) { return Math.round((1 - (s.unemployment || 0)) * 100) + '%'; } },
    { key: 'sat', label: '满意度', cls: function (s) { return s.satisfaction >= 65 ? 'good' : s.satisfaction < 40 ? 'bad' : 'warn'; }, val: function (s) { return Math.round(s.satisfaction); } },
    { key: 'pol', label: '污染', opt: true, cls: function (s) { return s.pollution > 55 ? 'bad' : s.pollution > 30 ? 'warn' : 'good'; }, val: function (s) { return Math.round(s.pollution); } },
    { key: 'green', label: '绿地', opt: true, cls: function () { return 'good'; }, val: function (s) { return Math.round(s.green) + '%'; } }
  ];

  function iconHTML(key, name, sub) {
    return '<button class="tool" data-tool="' + key + '">' +
      '<canvas class="ico" data-icon="' + key + '"></canvas>' +
      '<div class="tmeta"><b>' + name + '</b><span>' + sub + '</span></div>' +
      '</button>';
  }

  U.init = function () {
    U.els.chips = CM.$('#statChips');
    U.els.toolbar = CM.$('#toolbar');
    U.els.side = CM.$('#sidepanel');
    U.els.info = CM.$('#infoPanel');
    U.els.layerbar = CM.$('#layerbar');
    U.els.date = CM.$('#dateText');
    U.els.clock = CM.$('#clockText');
    U.els.bar = CM.$('#dayBar');
    U.els.toasts = CM.$('#toasts');
    U.els.modalRoot = CM.$('#modalRoot');

    /* 工具栏 */
    let html = '<div class="tgroup"><div class="tlabel">工具</div>';
    TOOLS.forEach(function (t) { html += iconHTML(t.key, t.name, t.sub); });
    html += '</div>';

    CM.RES_GROUPS.forEach(function (g) {
      html += '<div class="tgroup"><div class="tlabel">' + g.name + '</div><div class="grid2">';
      g.items.forEach(function (k) {
        const d = CM.RES[k];
        html += iconHTML(k, d.name, CM.money(d.cost));
      });
      html += '</div></div>';
    });

    CM.IND_GROUPS.forEach(function (g) {
      html += '<div class="tgroup"><div class="tlabel">' + g.name + '</div><div class="grid2">';
      g.items.forEach(function (k) {
        const d = CM.IND[k];
        html += iconHTML(k, d.name, CM.money(d.cost));
      });
      html += '</div></div>';
    });

    html += '<div class="tgroup"><div class="tlabel">采矿</div><div class="grid2">';
    html += iconHTML('mine', CM.MINE.mine.name, CM.money(CM.MINE.mine.cost));
    html += '</div></div>';

    CM.TOUR_GROUPS.forEach(function (g) {
      html += '<div class="tgroup"><div class="tlabel">' + g.name + '</div><div class="grid2">';
      g.items.forEach(function (k) {
        const d = CM.TOUR[k];
        html += iconHTML(k, d.name, CM.money(d.cost));
      });
      html += '</div></div>';
    });

    CM.PUB_GROUPS.forEach(function (g) {
      html += '<div class="tgroup"><div class="tlabel">' + g.name + '</div><div class="grid2">';
      g.items.forEach(function (k) {
        const d = CM.PUB[k];
        html += iconHTML(k, d.name, CM.money(d.cost));
      });
      html += '</div></div>';
    });
    U.els.toolbar.innerHTML = html;
    CM.$$('.tool', U.els.toolbar).forEach(function (btn) {
      btn.addEventListener('click', function () {
        CM.game.setTool(btn.dataset.tool);
        document.body.classList.remove('tools-open');
      });
    });
    CM.$$('canvas[data-icon]', U.els.toolbar).forEach(function (cv) {
      CM.renderer.drawIcon(cv, cv.dataset.icon);
    });

    /* 图层条 */
    U.els.layerbar.innerHTML = CM.LAYERS.map(function (l) {
      return '<button class="lb' + (l.key === 'none' ? ' active' : '') + '" data-layer="' + l.key + '">' + l.name + '</button>';
    }).join('');
    CM.$$('.lb', U.els.layerbar).forEach(function (b) {
      b.addEventListener('click', function () { CM.game.setLayer(b.dataset.layer); });
    });

    /* 速度 */
    CM.$$('.sp[data-speed]').forEach(function (b) {
      b.addEventListener('click', function () { CM.game.setSpeed(parseInt(b.dataset.speed, 10)); });
    });
    U.els.speedInput = CM.$('#customSpeedInput');
    const applyCustomSpeed = function () {
      const v = parseFloat(U.els.speedInput.value);
      if (!isFinite(v) || v <= 0) { U.toast('请输入大于 0 的速度倍率', 'bad'); return; }
      /* 开始界面无对局时输入框仍可能被 Tab 聚焦触发 change/回车：没有 state 可设，直接忽略，
         否则下一行 CM.game.state.speed 会对 null 解引用并抛出 TypeError（触发全局错误兜底）。 */
      if (!CM.game.state) return;
      CM.game.setSpeed(Math.min(CM.MAX_SPEED, v));
      U.toast('自定义速度：' + CM.game.state.speed + '×（约 ' + (CM.DAY_SECONDS / CM.game.state.speed / 60).toFixed(2) + ' 分钟一天）', 'good');
    };
    U.els.speedInput.addEventListener('change', applyCustomSpeed);
    U.els.speedInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); applyCustomSpeed(); U.els.speedInput.blur(); }
    });
    CM.$('#btnCustomSpeed').addEventListener('click', function () {
      U.els.speedInput.classList.remove('hidden');
      U.els.speedInput.value = CM.game.state ? String(CM.game.state.speed) : '1';
      U.els.speedInput.focus();
      U.els.speedInput.select();
    });

    CM.$('#btnBgRun').addEventListener('click', function () {
      CM.game.toggleBg();
      U.toast(CM.game.getBgPref() ? '后台运行已开启：最小化浏览器游戏继续' : '后台运行已关闭', 'good');
    });
    CM.$('#btnSeed').addEventListener('click', function () { if (CM.game.state) U.showSeed(CM.game.state); });
    CM.$('#btnSave').addEventListener('click', function () { if (CM.game.state) U.showSave(CM.game.state); });
    CM.$('#btnMenu').addEventListener('click', function () { if (CM.game.state) U.showMenu(CM.game.state); });

    U.els.info.addEventListener('click', function (e) {
      if (e.target.closest('.ip-close')) CM.game.select(null);
      if (e.target.closest('[data-act="demolish"]')) CM.game.demolishSelected();
    });
    U.els.side.addEventListener('click', function (e) {
      if (e.target.closest('#btnLoan') && CM.game.state) U.showLoans(CM.game.state);
      if (e.target.closest('#btnBill') && CM.game.state) U.showBill(CM.game.state);
    });

    /* 手机/平板抽屉：工具与城市面板 */
    const btnTools = CM.$('#btnTools'), btnSide = CM.$('#btnSide'), mask = CM.$('#drawerMask');
    if (btnTools) btnTools.addEventListener('click', function () {
      document.body.classList.toggle('tools-open');
      document.body.classList.remove('side-open');
    });
    if (btnSide) btnSide.addEventListener('click', function () {
      document.body.classList.toggle('side-open');
      document.body.classList.remove('tools-open');
    });
    if (mask) mask.addEventListener('click', function () {
      document.body.classList.remove('tools-open', 'side-open');
    });
    const drawerClose = CM.$('#drawerClose');
    if (drawerClose) drawerClose.addEventListener('click', function () {
      document.body.classList.remove('tools-open', 'side-open');
    });
    const exitImm = CM.$('#btnExitImmersive');
    if (exitImm) exitImm.addEventListener('click', function () { U.setImmersive(false); });
    U.applyFontScale();
    window.addEventListener('resize', function () {
      if (U.fontMode() === 'auto') U.applyFontScale();
    });
    /* 跨断点旋转/调整窗口时收起不再适用的抽屉 */
    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) document.body.classList.remove('tools-open');
      if (window.innerWidth > 1180) document.body.classList.remove('side-open');
    });

    U.syncBg(CM.game.getBgPref());
  };

  /* 字体大小：自动按屏幕宽度缩放，也可在菜单里手动选择档位（localStorage 持久化） */
  const FS_KEY = 'cm_font_mode';
  const FS_MODES = { small: 0.85, normal: 1, large: 1.15, xlarge: 1.3 };
  U.fontMode = function () {
    let m = 'auto';
    try { m = localStorage.getItem(FS_KEY) || 'auto'; } catch (e) { }
    return (m === 'auto' || FS_MODES[m] != null) ? m : 'auto';
  };
  U.fontScale = function () {
    const mode = U.fontMode();
    if (mode !== 'auto') return FS_MODES[mode];
    const w = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    return Math.max(0.84, Math.min(1, 0.84 + (w - 320) / 880 * 0.16));
  };
  U.applyFontScale = function () {
    if (typeof document === 'undefined') return;
    const scale = U.fontScale();
    document.documentElement.style.setProperty('--fs', scale.toFixed(3));
    document.documentElement.setAttribute('data-fs-mode', U.fontMode());
  };
  U.setFontMode = function (mode) {
    if (mode !== 'auto' && FS_MODES[mode] == null) mode = 'auto';
    try { localStorage.setItem(FS_KEY, mode); } catch (e) { }
    U.applyFontScale();
    const label = { auto: '自动', small: '偏小', normal: '标准', large: '偏大', xlarge: '特大' }[mode];
    U.toast('字体大小：' + label + '（' + Math.round(U.fontScale() * 100) + '%）', 'good');
  };

  /* 沉浸模式：只留城市画面；网页端用 body.immersive 隐藏 DOM，渲染器跳过地块颜色/选中标记 */
  U.immersive = function () { return document.body.classList.contains('immersive'); };
  U.setImmersive = function (on) {
    on = !!on;
    document.body.classList.toggle('immersive', on);
    if (on) document.body.classList.remove('tools-open', 'side-open');
    if (CM.renderer) {
      CM.renderer.immersive = on;
      if (CM.renderer.resize) CM.renderer.resize();
    }
  };

  U.setTool = function (key) {
    CM.$$('.tool', U.els.toolbar).forEach(function (b) {
      b.classList.toggle('active', b.dataset.tool === key);
    });
    const cv = CM.$('#world');
    if (cv) cv.classList.toggle('placing', key !== 'select');
  };

  U.setLayer = function (key) {
    CM.$$('.lb', U.els.layerbar).forEach(function (b) {
      b.classList.toggle('active', b.dataset.layer === key);
    });
  };

  U.setSpeed = function (sp) {
    let matched = false;
    CM.$$('.sp[data-speed]').forEach(function (b) {
      const on = parseInt(b.dataset.speed, 10) === sp;
      b.classList.toggle('active', on);
      if (on) matched = true;
    });
    const customBtn = CM.$('#btnCustomSpeed');
    if (customBtn) customBtn.classList.toggle('active', !matched && sp > 0);
    if (U.els.speedInput && document.activeElement !== U.els.speedInput && !matched) {
      U.els.speedInput.value = String(sp);
    }
  };

  /* 同步后台运行按钮状态 */
  U.syncBg = function (on) {
    const b = CM.$('#btnBgRun');
    if (b) {
      b.classList.toggle('on', on);
      b.textContent = on ? '后台运行：开' : '后台运行：关';
      b.title = on ? '浏览器最小化/切换标签时游戏仍继续' : '仅当前页面可见时推进';
    }
  };

  /* ---------- 刷新 ---------- */
  U.refresh = function (state) {
    if (!state) return;

    let chipHtml = '';
    for (let i = 0; i < CHIPS.length; i++) {
      const c = CHIPS[i];
      chipHtml += '<div class="chip ' + (c.opt ? 'opt ' : '') + c.cls(state) + '"><span class="k">' + c.label + '</span><span class="v">' + c.val(state) + '</span></div>';
    }
    if (chipHtml !== U.lastChips) { U.els.chips.innerHTML = chipHtml; U.lastChips = chipHtml; }

    const cal = CM.sim.calendar(state.day);
    const dateStr = '第 ' + cal.year + ' 年 ' + cal.month + ' 月 ' + cal.day + ' 日';
    if (dateStr !== U.lastDate) { U.els.date.textContent = dateStr; U.lastDate = dateStr; }
    const clockStr = CM.sim.clockText(state.tOfDay);
    if (clockStr !== U.lastClock) { U.els.clock.textContent = clockStr; U.lastClock = clockStr; }
    U.els.bar.style.width = (state.tOfDay * 100).toFixed(1) + '%';

    const sideHtml = buildSide(state);
    if (sideHtml !== U.lastSide) {
      U.els.side.innerHTML = sideHtml;
      U.lastSide = sideHtml;
      const btn = CM.$('#tutClose', U.els.side);
      if (btn) btn.addEventListener('click', function () { state.tutDone = true; U.refresh(state); });
    }

    if (state.selected) {
      const infoHtml = buildInfo(state, state.selected);
      if (infoHtml !== U.lastInfo) {
        U.els.info.innerHTML = infoHtml;
        U.lastInfo = infoHtml;
        U.els.info.classList.remove('hidden');
      }
    } else if (U.lastInfo !== '') {
      U.lastInfo = '';
      U.els.info.innerHTML = '';
      U.els.info.classList.add('hidden');
    }
  };

  function bar(v, color) {
    return '<div class="bar"><i style="width:' + CM.clamp(v, 0, 100) + '%;background:' + color + '"></i></div>';
  }
  function meter(label, v, color) {
    return '<div class="meter"><div class="top"><span>' + label + '</span><b>' + Math.round(v) + '</b></div>' + bar(v, color) + '</div>';
  }

  function buildSide(state) {
    const s = state;
    let h = '';

    if (!state.tutDone && state.tut.step < CM.TUTORIAL.length) {
      const step = CM.TUTORIAL[state.tut.step];
      let dots = '';
      for (let i = 0; i < CM.TUTORIAL.length; i++) dots += '<i class="' + (i <= state.tut.step ? 'on' : '') + '"></i>';
      h += '<div class="card tut">' +
        '<h3>开局引导 <span class="tag">' + (state.tut.step + 1) + '/' + CM.TUTORIAL.length + '</span>' +
        '<button id="tutClose" style="margin-left:auto;color:var(--ink-3);font-size:calc(11px * var(--fs,1))">跳过</button></h3>' +
        '<div class="step">' + step.text + '</div>' +
        '<div class="dots">' + dots + '</div></div>';
    }

    h += '<div class="card"><h3>城市概况</h3>' +
      meter('满意度', s.satisfaction, 'linear-gradient(90deg,#4f9d63,#7ed08c)') +
      meter('失业率', (s.unemployment || 0) * 100, 'linear-gradient(90deg,#c96a5f,#e0867c)') +
      meter('污染', s.pollution, 'linear-gradient(90deg,#8d8f5e,#c96a5f)') +
      meter('绿地率', s.green, 'linear-gradient(90deg,#4f8f5a,#8fd09a)') +
      '<div class="row"><span>陆地 / 海域</span><b>' + Math.round(s.landArea || 0) + ' / ' + Math.round(s.seaArea || 0) + ' 格</b></div>' +
      '<div class="row"><span>已填海</span><b>' + Math.round(s.reclaimedCount || 0) + ' 格</b></div>' +
      '<div class="row" style="margin-top:4px"><span>住房容量 / 岗位</span><b>' + Math.round(s.capacity || 0) + ' / ' + Math.round(s.jobs || 0) + '</b></div>' +
      '<div class="row"><span>常住人口</span><b>' + CM.num(s.pop) + '</b></div>' +
      '</div>';

    h += '<div class="card"><h3>市场需求 <span class="tag">每天更新</span></h3>' +
      meter('住宅需求 · 缺房', (s.demandR || 0) * 100, 'linear-gradient(90deg,#3f9d63,#6fe09a)') +
      meter('商业需求 · 缺店', (s.demandC || 0) * 100, 'linear-gradient(90deg,#3b7fb5,#5ab6ff)') +
      meter('工业需求 · 缺岗', (s.demandI || 0) * 100, 'linear-gradient(90deg,#b57f2f,#f2b95c)') +
      '<div class="row" style="font-size:10px;color:var(--ink-3);padding-top:4px"><span>按空置住房、商业覆盖与失业实时估算</span></div>' +
      '</div>';

    let debt = 0;
    (s.loans || []).forEach(function (l) { debt += l.remaining || 0; });
    h += '<div class="card"><h3>财政 <span class="tag">每月</span></h3>' +
      '<div class="row"><span>税收收入</span><b class="up">+' + CM.money((s.revenue || 0) - (s.tradeIncome || 0) - (s.tourismIncome || 0)) + '</b></div>' +
      '<div class="row"><span>贸易净额</span><b class="' + ((s.tradeIncome || 0) >= 0 ? 'up' : 'down') + '">' + ((s.tradeIncome || 0) >= 0 ? '+' : '') + CM.money(s.tradeIncome || 0) + '</b></div>' +
      '<div class="row"><span>旅游收入</span><b class="up">+' + CM.money(s.tourismIncome || 0) + '</b></div>' +
      '<div class="row"><span>维护支出</span><b class="down">-' + CM.money(s.upkeep || 0) + '</b></div>' +
      ((s.loanMonthly || 0) > 0 ? '<div class="row"><span>贷款月供</span><b class="down">-' + CM.money(s.loanMonthly) + '</b></div>' : '') +
      '<div class="row" style="border-top:1px solid var(--line);margin-top:4px;padding-top:6px"><span>月净额</span><b class="' + ((s.net || 0) >= 0 ? 'up' : 'down') + '">' + ((s.net || 0) >= 0 ? '+' : '') + CM.money(s.net || 0) + '</b></div>' +
      '<div class="row"><span>金库</span><b class="' + (s.money < 0 ? 'down' : '') + '">' + CM.money(s.money) + '</b></div>' +
      (debt > 0 ? '<div class="row"><span>贷款余额</span><b class="down">' + CM.money(debt) + '</b></div>' : '') +
      (s.mode !== 'sandbox' ? '<button id="btnLoan" class="btn btn--ghost" style="width:100%;margin-top:10px;padding:8px 10px;font-size:calc(12.5px * var(--fs,1));justify-content:center">贷款 / 市政债券</button>' : '') +
      '<button id="btnBill" class="btn btn--ghost" style="width:100%;margin-top:8px;padding:8px 10px;font-size:calc(12.5px * var(--fs,1));justify-content:center">查看完整账单</button>' +
      '</div>';

    function fmtFlows(obj, dict) {
      const parts = [];
      for (const k in obj) {
        if (obj[k] > 0.05) parts.push((dict[k] ? dict[k].name : k) + ' ' + obj[k].toFixed(1));
      }
      return parts.join(' · ');
    }
    const mined = fmtFlows(s.dailyMined || {}, CM.ORE);
    const made = fmtFlows(s.dailyMade || {}, CM.GOODS);
    const dayNet = (s.tradeRevenue || 0) - (s.tradeCost || 0);
    h += '<div class="card"><h3>产业与资源 <span class="tag">每日</span></h3>' +
      '<div class="row"><span>今日开采</span><b>' + (mined || '—') + '</b></div>' +
      '<div class="row"><span>今日加工</span><b>' + (made || '—') + '</b></div>' +
      '<div class="row"><span>外购原料</span><b class="down">' + CM.money(s.tradeCost || 0) + '</b></div>' +
      '<div class="row"><span>今日贸易净额</span><b class="' + (dayNet >= 0 ? 'up' : 'down') + '">' + (dayNet >= 0 ? '+' : '') + CM.money(dayNet) + '</b></div>' +
      '<div class="row"><span>景观分 / 游客</span><b>' + Math.round(s.scenic || 0) + ' / ' + Math.round(s.tourVisitors || 0) + '</b></div>' +
      '</div>';

    const r = (s.summary && s.summary.svcRates) || {};
    let rows = '';
    for (const k in CM.SVC) {
      const v = Math.round((r[k] || 0) * 100);
      rows += '<div class="row"><span>' + CM.SVC[k] + '</span><b class="' + (v >= 95 ? 'up' : v < 60 ? 'down' : '') + '">' + v + '%</b></div>';
    }
    h += '<div class="card"><h3>服务覆盖 <span class="tag">按人口</span></h3>' + rows + '</div>';

    return h;
  }

  function buildInfo(state, t) {
    const b = t.building;
    const def = b ? CM.bdef(b.kind) : null;
    const terr = CM.TERRAIN[t.terrain];

    /* ---- 海域面板 ---- */
    if (t.terrain === 'sea') {
      const canReclaim = CM.landNeighbor(state, t);
      let rows = '<div class="ip-desc">' + terr.desc + '</div>';
      rows += '<div class="row"><span>离岸深度</span><b>' + (t.seaDepth != null ? t.seaDepth : (t.depth || 0)) + ' 格</b></div>';
      rows += canReclaim
        ? '<div class="row"><span>填海造价</span><b>' + CM.money(CM.reclaimCost(t)) + '</b></div>'
        : '<div class="row"><span>填海造价</span><b class="down">不临陆地，无法填海</b></div>';
      return '<div class="ip-head"><span class="ip-title">海洋</span>' +
        '<span class="ip-sub">(' + t.x + ', ' + t.y + ')</span>' +
        '<button class="ip-close" title="关闭">×</button></div>' +
        rows + '<div class="badges"><span class="badge off">不可建设</span>' +
        (canReclaim ? '<span class="badge on">可用填海造陆</span>' : '') + '</div>';
    }

    let title, sub;
    if (def) {
      title = def.name + (CM.RES[b.kind] ? ' · ' + def.level + ' 级' : '');
      let stText = b.active ? '运转中' : '停摆';
      if (b.kind === 'mine' && t.deposit && !CM.depositAlive(t.deposit)) stText = '已枯竭';
      sub = '(' + t.x + ', ' + t.y + ') · ' + stText;
    } else if (t.road) {
      title = '道路';
      sub = '(' + t.x + ', ' + t.y + ') · ' + (t.roadConn ? '已连通市政厅' : '未连通市政厅');
    } else {
      title = terr.name + (t.cleared ? ' · 已开垦' : ' · 未开垦');
      sub = '(' + t.x + ', ' + t.y + ')';
    }

    let rows = '';
    if (def) {
      if (def.desc) rows += '<div class="ip-desc">' + def.desc + '</div>';
      if (def.cap) rows += '<div class="row"><span>居住容量</span><b>' + def.cap + ' 户</b></div>';
      if (def.tcap) rows += '<div class="row"><span>接待游客</span><b>' + def.tcap + ' 人</b></div>';
      if (def.scenic) rows += '<div class="row"><span>景观加分</span><b>+' + def.scenic + '</b></div>';
      if (def.jobs) rows += '<div class="row"><span>提供岗位</span><b>' + def.jobs + ' 个</b></div>';
      if (def.pol) rows += '<div class="row"><span>污染</span><b class="down">+' + def.pol + '</b></div>';
      if (def.upkeep) rows += '<div class="row"><span>维护费</span><b class="down">-' + CM.money(def.upkeep) + ' / 月</b></div>';
      if (def.cost) rows += '<div class="row"><span>造价</span><b>' + CM.money(def.cost) + '</b></div>';
      if (b.kind === 'mine') {
        const dep = t.deposit;
        const info = dep ? CM.depositInfo(dep) : [];
        const alive = info.filter(function (x) { return !x.exhausted; }).map(function (x) { return x.name; });
        const dead = info.filter(function (x) { return x.exhausted; }).map(function (x) { return x.name; });
        if (alive.length) {
          let txt = alive.join('、') + '（储量未知）';
          if (dead.length) txt += '；' + dead.join('、') + '（已枯竭）';
          rows += '<div class="row"><span>地下资源</span><b>' + txt + '</b></div>';
        } else if (info.length) {
          rows += '<div class="row"><span>地下资源</span><b class="down">已枯竭</b></div>';
        } else {
          rows += '<div class="row"><span>地下资源</span><b>未知</b></div>';
        }
      }
      if (CM.IND[b.kind]) {
        const ins = [], outs = [];
        for (const k in def.inputs) ins.push((CM.ORE[k] || CM.GOODS[k] || { name: k }).name + ' ' + def.inputs[k]);
        for (const k in def.outputs) outs.push((CM.GOODS[k] || { name: k }).name + ' ' + def.outputs[k]);
        rows += '<div class="row"><span>每日消耗</span><b>' + (ins.length ? ins.join(' + ') : '无') + '</b></div>';
        rows += '<div class="row"><span>每日产出</span><b>' + (outs.length ? outs.join(' + ') : '—') + '</b></div>';
        if (def.boost) rows += '<div class="row"><span>效果</span><b>周边工厂外购 9 折</b></div>';
      }
    }
    if (t.tzone) rows += '<div class="row"><span>旅游区</span><b>景观 ' + ((t.scenic || 0) / 10).toFixed(1) + '</b></div>';
    if (b && !b.active) {
      let why = !t.access ? '没有道路接入' : (!t.cov.power ? '缺电' : '缺水');
      if (b.kind === 'mine' && t.deposit && !CM.depositAlive(t.deposit)) why = '矿藏已枯竭';
      rows += '<div class="row"><span>停摆原因</span><b class="down">' + why + '</b></div>';
    }
    rows += '<div class="row"><span>局部污染</span><b>' + Math.round(t.pollution) + '</b></div>';
    rows += '<div class="row"><span>地价</span><b>' + t.value + '</b></div>';

    let badges = '';
    if (b) {
      let roadOk = false;
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let k = 0; k < 4; k++) {
        const o = CM.tileAt(state, t.x + DIRS[k][0], t.y + DIRS[k][1]);
        if (o && o.road && o.roadConn) { roadOk = true; break; }
      }
      for (const k in CM.SVC) {
        badges += '<span class="badge ' + (t.cov[k] ? 'on' : 'off') + '">' + CM.SVC[k] + '</span>';
      }
    } else if (!t.cleared) {
      badges = '<span class="badge off">尚未开垦</span><span class="badge">开垦费 ' +
        CM.money(Math.round(terr.clearCost)) + '</span>';
      if (t.coast) badges += '<span class="badge on">临海</span>';
    } else if (t.terrain === 'reclaimed' && !t.building && !t.road) {
      badges = '<span class="badge on">新填陆地</span><span class="badge">可直接建设</span>';
    }

    return '<div class="ip-head"><span class="ip-title">' + title + '</span>' +
      '<span class="ip-sub">' + sub + '</span>' +
      '<button class="ip-close" title="关闭">×</button></div>' +
      rows + '<div class="badges">' + badges + '</div>' +
      (b || t.road || t.tzone ? '<div class="ip-actions"><button data-act="demolish">拆除 / 清除</button></div>' : '');
  }

  /* ---------- 提示 ---------- */
  U.toast = function (msg, kind) {
    const d = CM.el('div', 'toast' + (kind ? ' ' + kind : ''));
    /* 提示可能拼接世界名等用户输入，统一按纯文本渲染，避免 HTML 注入 */
    d.textContent = msg;
    U.els.toasts.appendChild(d);
    setTimeout(function () {
      d.classList.add('out');
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 380);
    }, 2800);
    while (U.els.toasts.children.length > 3) U.els.toasts.removeChild(U.els.toasts.firstChild);
  };

  /* ---------- 弹窗 ---------- */
  function clearModalDrag() {
    const root = U.els.modalRoot;
    if (!root) return;
    root.ondragover = null;
    root.ondragleave = null;
    root.ondrop = null;
    root.classList.remove('dragging');
  }

  U.openModal = function (html, onClose) {
    clearModalDrag();
    document.body.classList.remove('tools-open', 'side-open');
    U.els.modalRoot.innerHTML = '<div class="modal">' + html + '</div>';
    U.els.modalRoot.classList.add('on');
    U.modalOpen = true;
    U.onModalClose = onClose || null;
  };

  U.closeModal = function () {
    clearModalDrag();
    U.els.modalRoot.classList.remove('on');
    U.els.modalRoot.innerHTML = '';
    U.modalOpen = false;
    const cb = U.onModalClose;
    U.onModalClose = null;
    if (cb) cb();
  };

  /* 损坏世界确认移除：开始界面与存档面板共用，onClose 用于返回调用方界面 */
  U.confirmRemoveWorld = function (id, onClose) {
    const name = CM.game.slotName(id);
    U.openModal('<div class="m-kicker">存档清理</div><h2>移除损坏世界</h2>' +
      '<p>「' + CM.esc(name) + '」的存档数据已损坏，无法进入；移除后不可恢复。</p>' +
      '<div class="mrow"><button id="wbCancel">取消</button><button id="wbDel" class="primary">移除</button></div>', onClose || null);
    CM.$('#wbCancel', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); });
    CM.$('#wbDel', U.els.modalRoot).addEventListener('click', function () {
      CM.game.deleteSave(id);
      U.closeModal();
      U.toast('已移除损坏存档', 'good');
    });
  };

  /* 正常世界删除确认：删除当前世界后回到世界列表，非当前世界则回到面板 */
  U.confirmDeleteWorld = function (id, onClose) {
    const name = CM.game.slotName(id);
    const isCur = CM.game.worldId === id;
    U.openModal('<div class="m-kicker">存档管理</div><h2>删除世界</h2>' +
      '<p>确定删除「' + CM.esc(name) + '」？' + (isCur ? '这是当前世界，删除后会回到世界列表。' : '') + '此操作不可恢复。</p>' +
      '<div class="mrow"><button id="wdCancel">取消</button><button id="wdDel" class="primary">删除</button></div>', onClose || null);
    CM.$('#wdCancel', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); });
    CM.$('#wdDel', U.els.modalRoot).addEventListener('click', function () {
      const wasCur = CM.game.worldId === id;
      CM.game.deleteSave(id);
      U.closeModal();
      if (wasCur && CM.game.state) CM.game.toStart();
      U.toast('已删除世界', 'good');
    });
  };

  /* 单行输入弹窗（命名存档/重命名用）。cb 收到字符串；取消不调用 */
  U.askText = function (title, defaultVal, cb) {
    const html = '<div class="m-kicker">存档</div><h2>' + CM.esc(title) + '</h2>' +
      '<input id="askTextInput" class="seedinput" style="width:100%;margin:12px 0" maxlength="40" value="' + CM.esc(defaultVal || '') + '">' +
      '<div class="mrow"><button id="askCancel">取消</button><button id="askOk" class="primary">确定</button></div>';
    /* askText 是嵌套弹窗：保留父弹窗的关闭回调（对局中即解除暂停）；
     * 传 null 会在取消/Esc 时丢掉回调，导致弹窗关闭后游戏卡在暂停态 */
    const prevOnClose = U.onModalClose;
    U.openModal(html, prevOnClose);
    const inp = CM.$('#askTextInput', U.els.modalRoot);
    inp.focus(); inp.select();
    function done() { const v = inp.value; U.closeModal(); cb(v); }
    CM.$('#askOk', U.els.modalRoot).addEventListener('click', done);
    CM.$('#askCancel', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) done();
      if (e.key === 'Escape') U.closeModal();
    });
  };

  /* 把存档文本下载为 .json 文件 */
  U.exportFileName = function (label) {
    const cal = CM.game.state ? CM.sim.calendar(CM.game.state.day) : { year: 1, month: 1, day: 1 };
    const safe = String(label || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, '_').slice(0, 40);
    return 'city-mayor-' + (safe ? safe + '-' : '') +
      cal.year + '-' + cal.month + '-' + cal.day + '-' + Date.now() + '.json';
  };

  U.doExport = function (text, label) {
    if (!text) { U.toast('没有可导出的存档', 'bad'); return; }
    const name = U.exportFileName(label);
    try {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      U.toast('已导出存档文件：' + name, 'good');
    } catch (e) { U.toast('导出失败：' + e.message, 'bad'); }
  };

  /* 导入校验通过：直接载入，或存为一个新的命名存档 */
  /* 自动命名重复时追加序号，避免同月多次导入出现同名世界 */
  function uniqueWorldName(base) {
    const taken = {};
    CM.game.listSaves().forEach(function (s) { taken[s.name] = true; });
    let name = base, n = 2;
    while (taken[name]) name = base + ' (' + n++ + ')';
    return name;
  }

  /* 导入文件读取/校验共用入口：先按体积拦掉明显异常的大文件 */
  const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
  U.readImportFile = function (file, cb) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) { U.toast('导入失败：文件过大（超过 5 MB）', 'bad'); return; }
    const reader = new FileReader();
    reader.onload = function () {
      const chk = CM.game.validateImport(String(reader.result));
      if (!chk.ok) { U.toast('导入失败：' + chk.reason, 'bad'); return; }
      cb(chk.st, { name: file.name || '存档文件', size: file.size || 0 });
    };
    reader.onerror = function () { U.toast('读取文件失败', 'bad'); };
    reader.readAsText(file);
  };

  U.confirmImport = function (state, st, meta) {
    const playing = !!state;
    const c = CM.sim.calendar(st.day);
    const info = (st.mode === 'sandbox' ? '沙盒' : '经营') + ' · 种子 ' + st.seed +
      ' · 第 ' + c.year + ' 年 ' + c.month + ' 月 ' + c.day + ' 日 · 人口 ' + Math.round(st.pop || 0);
    const defaultName = (st.mode === 'sandbox' ? '沙盒' : '经营') + ' · 导入 · 第 ' + c.year + ' 年 ' + c.month + ' 月';
    const previewName = uniqueWorldName(defaultName);
    const fileInfo = meta ? '<p style="font-size:calc(11px * var(--fs,1))">导入文件：' + CM.esc(meta.name) + ' · ' +
      Math.max(1, Math.round((meta.size || 0) / 1024)) + ' KB</p>' : '';
    const switchNote = playing ? '<p style="font-size:calc(11.5px * var(--fs,1))">当前世界会先自动保存，再切换到导入的城市。</p>' : '';
    let html = '<div class="m-kicker">导入存档</div><h2>存档已校验通过</h2>' +
      '<p>' + CM.esc(info) + '</p>' + fileInfo + switchNote +
      '<p style="font-size:calc(11.5px * var(--fs,1))">直接载入会创建为「' + CM.esc(previewName) + '」，之后可在存档面板重命名。</p>' +
      '<p>选择导入方式：</p>' +
      '<div class="m-actions">' +
      '<button class="mbtn" data-import="play"><b>直接载入并开始</b><span>' + (playing ? '作为新世界载入，替换当前对局' : '作为新世界载入并开始') + '</span></button>' +
      '<button class="mbtn" data-import="new"><b>存为新存档</b><span>起个名字放进存档列表，之后随时读取</span></button>' +
      '</div><div class="mrow"><button id="impCancel">取消</button></div>';
    U.openModal(html, playing ? function () { state.paused = false; } : null);
    CM.$$('[data-import]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        const choice = b.dataset.import;
        if (choice === 'play') {
          U.closeModal();
          const id = CM.game.importAsNew(st, uniqueWorldName(defaultName));
          if (!id) { U.toast('导入失败：浏览器存储配额不足或被禁止', 'bad'); return; }
          const ok = CM.game.loadGame(id);
          if (!ok) {
            CM.game.deleteSave(id);
            U.toast('载入失败', 'bad');
            return;
          }
          if (!playing) U.hideStart();
          U.toast((playing ? '已保存当前世界并载入：' : '已载入导入的世界：') + CM.game.slotName(id), 'good');
        } else {
          U.askText('给导入的城市起个名字', defaultName, function (name) {
            const id = CM.game.importAsNew(st, name);
            if (playing) state.paused = false;
            if (id) { U.toast('已存为新存档：' + CM.game.slotName(id), 'good'); U.showSave(playing ? state : null); }
            else U.toast('导入失败：浏览器存储配额不足或被禁止', 'bad');
          });
        }
      });
    });
    CM.$('#impCancel', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); if (playing) state.paused = false; });
  };

  U.showSeed = function (state) {
    const seed = String(state.seed);
    let html = '<div class="m-kicker">地图种子</div><h2>这张地图的种子</h2>' +
      '<p>种子决定海岛的大小与形状。复制它发给朋友，就能生成<b>完全相同</b>的地图；开新局时把它填进「地图种子」即可。</p>' +
      '<div class="seedbox"><code id="seedCode">' + CM.esc(seed) + '</code></div>' +
      '<div class="seed-actions">' +
      '<button id="seedCopy" class="primary">复制种子</button>' +
      '<button id="seedLink">复制开图链接</button>' +
      '</div>' +
      '<p style="font-size:calc(11px * var(--fs,1));margin-top:12px;color:var(--muted)">开图链接：<code>' +
      CM.esc(CM.shareUrl(location.href, state.mode, seed)) +
      '</code></p>' +
      '<div class="mrow"><button id="seedClose">关闭</button></div>';
    U.openModal(html, function () { state.paused = false; });
    state.paused = true;

    CM.$('#seedCopy', U.els.modalRoot).addEventListener('click', function () { U.copyText(seed, '种子'); });
    CM.$('#seedLink', U.els.modalRoot).addEventListener('click', function () {
      U.copyText(CM.shareUrl(location.href, state.mode, seed), '开图链接');
    });
    CM.$('#seedClose', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); state.paused = false; });
  };

  /* state 可为空：首页（尚未开局）也能管理存档 */
  U.showSave = function (state) {
    const playing = !!state;
    const saves = CM.game.listSaves().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    let html = '<div class="m-kicker">世界存档</div><h2>世界与存档</h2>';
    html += '<p style="font-size:calc(11.5px * var(--fs,1))">每个世界就是一个存档，游戏会自动写回当前世界；这里可以查看、重命名、导出或切换世界，也可以把 .json 存档拖到这里导入。</p>';
    if (playing) {
      html += '<div class="save-io" style="border:none;padding-top:0;margin-top:0">' +
        '<button id="svSaveQuit" class="primary">保存并退出到世界列表</button></div>';
    }
    if (!saves.length) {
      html += '<p style="font-size:calc(12px * var(--fs,1));color:var(--muted);margin:14px 0">还没有任何存档。</p>';
    }
    saves.forEach(function (s) {
      html += '<div class="slot"><div class="sinfo"><b>' + CM.esc(s.name) + (s.isCurrent ? ' · 当前世界' : '') + '</b><span>' + CM.esc(s.desc) + '</span></div>' +
        (s.exists ? '<button data-load="' + s.id + '">进入</button>' +
          '<button data-rename="' + s.id + '">重命名</button>' +
          '<button data-export="' + s.id + '" title="导出为文件">导出</button>' +
          '<button data-del="' + s.id + '">删除</button>' : '<button data-clean="' + s.id + '">清理</button>') +
        '</div>';
    });
    /* 云端存档分区：仅在接入云端且已登录时填充（独立游戏版无 MCCloud，自动跳过） */
    html += '<div id="cloudSavesWrap"></div>';
    html += '<div class="save-io">' +
      (playing ? '<button id="svExportCur" class="primary">导出当前城市（文件）</button>' : '') +
      '<button id="svImportBtn">导入存档文件…</button>' +
      '<input type="file" id="svImportFile" accept=".json,application/json" class="hidden">' +
      '</div>';
    html += '<div class="mrow"><button id="svClose">关闭</button></div>';
    U.openModal(html, playing ? function () { state.paused = false; } : null);
    if (playing) state.paused = true;
    const modalRoot = U.els.modalRoot;
    modalRoot.ondragover = function (e) { e.preventDefault(); modalRoot.classList.add('dragging'); };
    modalRoot.ondragleave = function () { modalRoot.classList.remove('dragging'); };
    modalRoot.ondrop = function (e) {
      e.preventDefault();
      modalRoot.classList.remove('dragging');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      U.readImportFile(f, function (st, meta) { U.confirmImport(playing ? state : null, st, meta); });
    };
    CM.$('#svClose', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); if (playing) state.paused = false; });

    /* ---------- 云端存档分区（换设备/换浏览器后在这里读云端的档） ---------- */
    (function setupCloudSaves() {
      const wrap = CM.$('#cloudSavesWrap', U.els.modalRoot);
      if (!wrap || !window.MCCloud || !CM.game.cloudUser) return;
      const userName = CM.game.cloudUser.username;
      function cloudDesc(s) {
        const m = s.meta || {};
        const c = CM.sim.calendar(m.day || 1);
        const parts = [
          m.mode === 'sandbox' ? '沙盒' : '经营',
          '第 ' + c.year + ' 年 ' + c.month + ' 月 ' + c.day + ' 日',
          '人口 ' + Math.round(m.pop || 0)
        ];
        if (m.seed) parts.push('种子 ' + m.seed);
        parts.push(Math.round(s.bytes / 1024) + ' KB');
        parts.push(new Date(s.updatedAt * 1000).toLocaleString('zh-CN', { hour12: false }));
        return parts.join(' · ');
      }
      function render(list) {
        if (!list.length) {
          wrap.innerHTML = '<div class="cloud-saves"><div class="cloud-saves__head">云端存档 · ' + CM.esc(userName) + '</div>' +
            '<p style="font-size:calc(11.5px * var(--fs,1));color:var(--muted);margin:6px 0 0">云端还没有存档。本机新建的存档会自动同步上来。</p></div>';
          return;
        }
        let h = '<div class="cloud-saves"><div class="cloud-saves__head">云端存档 · ' + CM.esc(userName) + '（' + list.length + '）</div>';
        list.forEach(function (s) {
          const label = s.name || '未命名存档';
          h += '<div class="slot slot--cloud"><div class="sinfo"><b>' + CM.esc(label) + '</b><span>' + CM.esc(cloudDesc(s)) + '</span></div>' +
            '<button data-cload="' + CM.esc(s.id) + '">读取</button>' +
            '<button data-cldel="' + CM.esc(s.id) + '">删除</button></div>';
        });
        h += '</div>';
        wrap.innerHTML = h;
      }
      wrap.innerHTML = '<p style="font-size:calc(11.5px * var(--fs,1));color:var(--muted);margin:8px 0">正在读取云端存档…</p>';
      MCCloud.saves().then(function (j) {
        render(j.saves || []);
      }).catch(function () {
        wrap.innerHTML = '<p style="font-size:calc(11.5px * var(--fs,1));color:var(--muted);margin:8px 0">云端存档暂时连不上。</p>';
      });
      /* 异步插入的按钮用委托处理 */
      wrap.addEventListener('click', function (e) {
        const loadBtn = e.target.closest('[data-cload]');
        const delBtn = e.target.closest('[data-cldel]');
        if (loadBtn) {
          const id = loadBtn.dataset.cload;
          loadBtn.disabled = true;
          CM.game.loadCloud(id).then(function (ok) {
            if (ok) { U.closeModal(); U.toast('已读取云端存档', 'good'); }
            else { U.toast('云端存档损坏或版本不符', 'bad'); loadBtn.disabled = false; }
          });
        } else if (delBtn) {
          const id = delBtn.dataset.cldel;
          MCCloud.del(id).then(function () {
            U.toast('已删除云端存档', 'good');
            return MCCloud.saves();
          }).then(function (j) { render(j.saves || []); })
            .catch(function () { U.toast('删除失败', 'bad'); });
        }
      });
    })();

    const saveQuit = CM.$('#svSaveQuit', U.els.modalRoot);
    if (saveQuit) saveQuit.addEventListener('click', function () {
      if (CM.game.worldId && !CM.game.saveCurrent()) {
        U.toast('保存失败：浏览器存储配额不足', 'bad');
        return;
      }
      U.closeModal();
      if (playing) state.paused = false;
      CM.game.toStart();
    });

    const exportCur = CM.$('#svExportCur', U.els.modalRoot);
    if (exportCur) exportCur.addEventListener('click', function () {
      U.doExport(CM.game.exportGame());
    });
    CM.$$('[data-export]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        const raw = CM.game.getSaveRaw(b.dataset.export);
        U.doExport(raw, CM.game.slotName(b.dataset.export));
      });
    });
    const fileIn = CM.$('#svImportFile', U.els.modalRoot);
    CM.$('#svImportBtn', U.els.modalRoot).addEventListener('click', function () { fileIn.click(); });
    fileIn.addEventListener('change', function () {
      const f = fileIn.files && fileIn.files[0];
      fileIn.value = '';
      U.readImportFile(f, function (st, meta) { U.confirmImport(state || null, st, meta); });
    });
    CM.$$('[data-load]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        const ok = CM.game.loadGame(b.dataset.load);
        if (ok) { U.closeModal(); U.toast('已进入世界：' + CM.game.slotName(b.dataset.load), 'good'); }
        else U.toast('存档损坏或版本不符', 'bad');
      });
    });
    CM.$$('[data-rename]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        const id = b.dataset.rename;
        U.askText('重命名存档', CM.game.slotName(id), function (name) {
          if (CM.game.renameSave(id, name)) { U.toast('已重命名', 'good'); U.showSave(playing ? state : null); }
        });
      });
    });
    CM.$$('[data-del]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirmDeleteWorld(b.dataset.del, function () {
          if (CM.game.worldId) U.showSave(playing ? state : null);
        });
      });
    });
    CM.$$('[data-clean]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirmRemoveWorld(b.dataset.clean, function () { U.showSave(playing ? state : null); });
      });
    });
  };

  /* 完整账单：收入/支出/今日产业逐项明细 */
  U.showBill = function (state) {
    if (!state) return;
    const cal = CM.sim.calendar(state.day);
    const tax = state.taxRate || 0.1;
    const sat = state.satisfaction || 0;
    const revRes = (state.pop || 0) * 90 * tax * (0.72 + 0.28 * sat / 100);
    const revBiz = (state.jobs || 0) * 130 * tax;
    const roadsN = (state.tiles || []).filter(function (t) { return t.road; }).length;
    const roadUp = roadsN * CM.COST.roadUpkeep;
    const tradeIncome = state.tradeIncome || 0;
    const satF = Math.max(0, Math.min(1, (sat - 20) / 60));
    const tourCap = state.tourCap || 0, scenic = state.scenic || 0;
    const tourVisitors = (tourCap > 0 && scenic > 0)
      ? Math.min(tourCap, Math.floor(scenic * 1.5 * (0.4 + 0.6 * satF))) : 0;
    const tourIncome = tourVisitors * 12 * 30;
    const loanMonthly = Math.round(CM.sim.loanMonthly(state));
    const revenue = revRes + revBiz + tradeIncome + tourIncome;

    /* 运营中建筑维护费构成（按当前运营建筑实时汇总，避免与上次日结不一致） */
    const upMap = {};
    let activeN = 0, stoppedN = 0, bldUp = 0;
    (state.tiles || []).forEach(function (t) {
      const b = t.building;
      if (!b || b.kind === 'cityhall') return;
      if (b.active) activeN++; else stoppedN++;
      if (!b.active) return;
      const d = CM.bdef(b.kind);
      if (!d || !d.upkeep) return;
      if (!upMap[b.kind]) upMap[b.kind] = { name: d.name, count: 0, sum: 0 };
      upMap[b.kind].count++;
      upMap[b.kind].sum += d.upkeep;
      bldUp += d.upkeep;
    });
    const upkeep = roadUp + bldUp;
    const net = revenue - upkeep - loanMonthly;
    let upRows = '';
    Object.keys(upMap).forEach(function (k) {
      upRows += '<div class="row" style="opacity:.88"><span>　' + CM.esc(upMap[k].name) + ' ×' + upMap[k].count +
        '</span><b class="down">-' + CM.money(upMap[k].sum) + '</b></div>';
    });

    function flows(obj, dict) {
      const parts = [];
      for (const k in obj) {
        if (obj[k] > 0.05) parts.push((dict[k] ? dict[k].name : k) + ' ' + obj[k].toFixed(1));
      }
      return parts.join('、') || '—';
    }
    let debt = 0;
    (state.loans || []).forEach(function (l) { debt += l.remaining || 0; });

    const sign = function (v) { return (v >= 0 ? '+' : '-') + CM.money(Math.abs(v)); };
    const cls = function (v) { return v >= 0 ? 'up' : 'down'; };
    let html = '<div class="m-kicker">财政</div><h2>完整账单</h2>' +
      '<p style="font-size:calc(11.5px * var(--fs,1))">第 ' + cal.year + ' 年 ' + cal.month + ' 月 ' + cal.day + ' 日 · ' +
      (state.mode === 'sandbox' ? '沙盒模式（资金不结算，以下为测算）' : '经营模式 · 税率 ' + Math.round(tax * 100) + '%') +
      ' · 收入/支出按当前状态实时测算（月化），贸易与今日产业为当日快照</p>';

    html += '<div class="m-kicker" style="margin-top:12px">收入明细</div>' +
      '<div class="row"><span>人口税（' + CM.num(state.pop || 0) + ' 人）</span><b class="up">+' + CM.money(revRes) + '</b></div>' +
      '<div class="row"><span>岗位税（' + CM.num(state.jobs || 0) + ' 个岗位）</span><b class="up">+' + CM.money(revBiz) + '</b></div>' +
      '<div class="row"><span>贸易净额（月化）</span><b class="' + cls(tradeIncome) + '">' + sign(tradeIncome) + '</b></div>' +
      '<div class="row"><span>　今日销售 / 外购成本</span><b>+' + CM.money(state.tradeRevenue || 0) + ' / -' + CM.money(state.tradeCost || 0) + '</b></div>' +
      '<div class="row"><span>旅游收入（' + tourVisitors + ' 游客）</span><b class="up">+' + CM.money(tourIncome) + '</b></div>' +
      '<div class="row" style="border-top:1px solid var(--line);margin-top:4px;padding-top:6px"><span>收入合计</span><b class="up">+' + CM.money(revenue) + '</b></div>';

    html += '<div class="m-kicker" style="margin-top:12px">支出明细</div>' +
      '<div class="row"><span>道路维护（' + roadsN + ' 格）</span><b class="down">-' + CM.money(roadUp) + '</b></div>' +
      '<div class="row"><span>建筑维护（' + activeN + ' 座运营中）</span><b class="down">-' + CM.money(bldUp) + '</b></div>' +
      upRows +
      '<div class="row"><span>贷款月供' + ((state.loans || []).length ? '（' + state.loans.length + ' 笔）' : '') + '</span><b class="down">-' + CM.money(loanMonthly) + '</b></div>' +
      '<div class="row" style="border-top:1px solid var(--line);margin-top:4px;padding-top:6px"><span>支出合计</span><b class="down">-' + CM.money(upkeep + loanMonthly) + '</b></div>';

    html += '<div class="m-kicker" style="margin-top:12px">本月结余</div>' +
      '<div class="row"><span>月净额</span><b class="' + cls(net) + '">' + sign(net) + '</b></div>' +
      '<div class="row"><span>金库</span><b class="' + (state.money < 0 ? 'down' : '') + '">' + CM.money(state.money) + '</b></div>' +
      (debt > 0 ? '<div class="row"><span>贷款余额</span><b class="down">' + CM.money(debt) + '</b></div>' : '') +
      (state.mode !== 'sandbox' ? '<div class="row"><span>授信额度</span><b>' + CM.money(state.creditLimit || 0) + '</b></div>' : '');

    html += '<div class="m-kicker" style="margin-top:12px">今日产业</div>' +
      '<div class="row"><span>今日开采</span><b>' + CM.esc(flows(state.dailyMined || {}, CM.ORE)) + '</b></div>' +
      '<div class="row"><span>今日加工</span><b>' + CM.esc(flows(state.dailyMade || {}, CM.GOODS)) + '</b></div>' +
      '<div class="row"><span>今日销售 / 外购</span><b>+' + CM.money(state.tradeRevenue || 0) + ' / -' + CM.money(state.tradeCost || 0) + '</b></div>' +
      '<div class="row"><span>今日贸易净额</span><b class="' + cls((state.tradeRevenue || 0) - (state.tradeCost || 0)) + '">' + sign((state.tradeRevenue || 0) - (state.tradeCost || 0)) + '</b></div>' +
      '<div class="row"><span>景观分 / 游客 / 接待</span><b>' + Math.round(scenic) + ' / ' + tourVisitors + ' / ' + Math.round(tourCap) + '</b></div>' +
      (stoppedN > 0 ? '<p style="font-size:calc(11px * var(--fs,1));color:var(--muted);margin:4px 0 0">另有 ' + stoppedN + ' 座建筑停摆中（无路 / 缺电 / 缺水 / 矿藏枯竭），停摆期间不产出也不计维护。</p>' : '') +
      '<div class="mrow"><button id="billClose">关闭</button></div>';

    U.openModal(html, function () { state.paused = false; });
    state.paused = true;
    CM.$('#billClose', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); state.paused = false; });
  };

  /* 贷款 / 市政债券面板 */
  U.showLoans = function (state) {
    if (!state) return;
    CM.sim.ensureOffers(state);
    const limit = state.creditLimit != null ? state.creditLimit : CM.sim.loanLimit(state);
    const offers = state.loanOffers || [];
    const loans = state.loans || [];
    let debt = 0;
    loans.forEach(function (l) { debt += l.remaining || 0; });
    const monthly = CM.sim.loanMonthly(state);
    let html = '<div class="m-kicker">财政</div><h2>贷款 / 市政债券</h2>' +
      '<p style="font-size:calc(11.5px * var(--fs,1))">授信额度 ' + CM.money(limit) + ' · 贷款余额 ' + CM.money(debt) +
      ' · 当前月供 ' + CM.money(Math.round(monthly)) + ' / 月 · 金库为负算违约，扣满意度。</p>';
    if (state.mode === 'sandbox') {
      html += '<p>沙盒模式资金无限，不需要贷款。</p>';
    } else {
      html += '<div class="m-kicker" style="margin-top:12px">本期限报价（每 ' + CM.LOAN.periodDays + ' 天刷新）</div>';
      if (!offers.length) html += '<p style="font-size:calc(12px * var(--fs,1))">暂无可借额度（先发展城市提高信用）。</p>';
      offers.forEach(function (o) {
        const pay = o.amount / o.term + o.amount * o.rate;
        html += '<div class="slot"><div class="sinfo"><b>' + CM.money(o.amount) + ' · ' + o.term + ' 个月 · 月利率 ' + (o.rate * 100).toFixed(2) + '%</b>' +
          '<span>月供约 ' + CM.money(Math.round(pay)) + '</span></div>' +
          '<button data-borrow="' + CM.esc(o.id) + '">借款</button></div>';
      });
    }
    if (loans.length) {
      html += '<div class="m-kicker" style="margin-top:12px">未还清贷款（' + loans.length + '/' + CM.LOAN.maxLoans + '）</div>';
      loans.forEach(function (l) {
        html += '<div class="slot"><div class="sinfo"><b>剩 ' + CM.money(Math.round(l.remaining)) + ' · 还有 ' + l.monthsLeft + ' 个月 · 月利率 ' + (l.rate * 100).toFixed(2) + '%</b>' +
          '<span>月供约 ' + CM.money(Math.round(l.principal / l.term + l.remaining * l.rate)) + '</span></div>' +
          '<button data-repay="' + CM.esc(l.id) + '">提前还清</button></div>';
      });
    }
    html += '<div class="mrow"><button id="loanClose">关闭</button></div>';
    const playing = !!state;
    U.openModal(html, playing ? function () { state.paused = false; } : null);
    if (playing) state.paused = true;
    CM.$('#loanClose', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); if (playing) state.paused = false; });
    CM.$$('[data-borrow]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        if (CM.sim.takeLoan(state, b.dataset.borrow)) { U.toast('已放款', 'good'); U.refresh(state); U.showLoans(state); }
        else U.toast('无法借款（已达上限或报价已失效）', 'bad');
      });
    });
    CM.$$('[data-repay]', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        if (CM.sim.repayLoan(state, b.dataset.repay)) { U.toast('已提前还清', 'good'); U.refresh(state); U.showLoans(state); }
        else U.toast('金库不足，无法还清', 'bad');
      });
    });
  };

  U.showMenu = function (state) {
    const cal = CM.sim.calendar(state.day);
    const worldName = CM.game.worldId ? CM.game.slotName(CM.game.worldId) : '';
    const worldMeta = worldName ? CM.game.listSaves().find(function (s) { return s.id === CM.game.worldId; }) : null;
    const savedLine = worldMeta && worldMeta.at ? ' · ' + relTime(worldMeta.at) : '';
    const worldLine = worldName ? '<p style="font-size:calc(11.5px * var(--fs,1));margin-top:-4px">当前世界：' + CM.esc(worldName) +
      (state.seed != null ? ' · 种子 ' + CM.esc(String(state.seed)) : '') + savedLine + '</p>' : '';
    const html = '<div class="m-kicker">菜单</div><h2>' + CM.MODE[state.mode].name + ' · ' + state.W + '×' + state.H + '</h2>' + worldLine +
      '<p style="font-size:calc(11.5px * var(--fs,1))">第 ' + cal.year + ' 年 ' + cal.month + ' 月 ' + cal.day + ' 日 · 人口 ' + CM.num(state.pop) +
      ' · 岗位 ' + CM.num(state.jobs) +
      ' · 就业率 ' + Math.round((1 - (state.unemployment || 0)) * 100) + '%' +
      ' · 满意度 ' + Math.round(state.satisfaction) +
      ' · 污染 ' + Math.round(state.pollution || 0) +
      ' · 绿地 ' + Math.round(state.green || 0) + '%' +
      ' · 城市评分 ' + CM.sim.score(state) + ' / 100</p>' +
      '<div class="m-actions">' +
      '<button class="mbtn" id="mResume"><b>继续游戏</b><span>回到城市</span></button>' +
      '<button class="mbtn" id="mBg"><b>后台运行：<span id="mBgState">' + (CM.game.getBgPref() ? '开' : '关') + '</span></b><span>开启后浏览器最小化或切换标签，城市仍按真实时间继续发展</span></button>' +
      '<button class="mbtn" id="mHelp"><b>玩法说明</b><span>核心机制与数值含义</span></button>' +
      '<button class="mbtn" id="mBill"><b>完整账单</b><span>查看本月收入、支出与今日产业明细</span></button>' +
      '<button class="mbtn" id="mImmersive"><b>沉浸模式</b><span>隐藏顶栏、工具栏、面板与地块颜色，只留下城市画面（按 I 或 Esc 退出）</span></button>' +
      '<div class="fs-row"><b>字体大小</b><div class="fs-opts">' +
      [['auto', '自动'], ['small', '偏小'], ['normal', '标准'], ['large', '偏大'], ['xlarge', '特大']].map(function (o) {
        return '<button type="button" class="fs-opt" data-fs-mode="' + o[0] + '">' + o[1] + '</button>';
      }).join('') +
      '</div><span class="fs-hint" id="fsHint">自动模式按屏幕宽度缩放，手机/平板会自动变小</span></div>' +
      (state.seed != null ? '<button class="mbtn" id="mSeedCopy"><b>复制地图种子</b><span>种子 ' + CM.esc(String(state.seed)) + ' · 发给朋友可生成同一座岛</span></button>' +
        '<button class="mbtn" id="mShareLink"><b>复制开图链接</b><span>粘贴到浏览器即可用同一张地图开新局</span></button>' : '') +
      '<button class="mbtn" id="mExport"><b>导出当前城市</b><span>下载当前世界为 .json 文件</span></button>' +
      '<button class="mbtn" id="mRestart"><b>回到世界列表</b><span>保存当前世界并返回世界列表</span></button>' +
      '</div>' +
      '<div class="menu-links">' + '<a href="https://game.telson.dev/" target="_blank" rel="noopener">游戏首页</a><a href="https://game.telson.dev/my-city/" target="_blank" rel="noopener">我的城市介绍</a><a href="https://game.telson.dev/my-city/guide/" target="_blank" rel="noopener">玩法指南</a><a href="https://game.telson.dev/my-city/changelog/" target="_blank" rel="noopener">更新日志</a><a href="https://telson.dev/" target="_blank" rel="noopener">telson.dev ↗</a>' + '</div>';
    U.openModal(html, function () { state.paused = false; });
    state.paused = true;
    CM.$$('.fs-opt', U.els.modalRoot).forEach(function (x) {
      x.classList.toggle('active', x.dataset.fsMode === U.fontMode());
    });
    const fsHint0 = CM.$('#fsHint', U.els.modalRoot);
    if (fsHint0) fsHint0.textContent = '当前字号：' + Math.round(U.fontScale() * 100) + '%' + (U.fontMode() === 'auto' ? '（自动随屏幕宽度变化）' : '');
    CM.$('#mResume', U.els.modalRoot).addEventListener('click', function () { U.closeModal(); state.paused = false; });
    CM.$('#mBg', U.els.modalRoot).addEventListener('click', function () {
      CM.game.toggleBg();
      CM.$('#mBgState', U.els.modalRoot).textContent = CM.game.getBgPref() ? '开' : '关';
      U.toast(CM.game.getBgPref() ? '后台运行已开启：最小化浏览器游戏继续' : '后台运行已关闭', 'good');
    });
    CM.$('#mHelp', U.els.modalRoot).addEventListener('click', function () { U.showHelp(state); });
    CM.$('#mBill', U.els.modalRoot).addEventListener('click', function () { U.showBill(state); });
    CM.$('#mImmersive', U.els.modalRoot).addEventListener('click', function () {
      U.closeModal();
      state.paused = false;
      U.setImmersive(true);
    });
    CM.$$('.fs-opt', U.els.modalRoot).forEach(function (b) {
      b.addEventListener('click', function () {
        U.setFontMode(b.dataset.fsMode);
        CM.$$('.fs-opt', U.els.modalRoot).forEach(function (x) {
          x.classList.toggle('active', x.dataset.fsMode === U.fontMode());
        });
        const hint = CM.$('#fsHint', U.els.modalRoot);
        if (hint) hint.textContent = '当前字号：' + Math.round(U.fontScale() * 100) + '%' + (U.fontMode() === 'auto' ? '（自动随屏幕宽度变化）' : '');
      });
    });
    const seedCopy = CM.$('#mSeedCopy', U.els.modalRoot);
    if (seedCopy) seedCopy.addEventListener('click', function () { U.copyText(String(state.seed), '种子'); });
    const shareLink = CM.$('#mShareLink', U.els.modalRoot);
    if (shareLink) shareLink.addEventListener('click', function () {
      U.copyText(CM.shareUrl(location.href, state.mode, state.seed), '开图链接');
    });
    CM.$('#mExport', U.els.modalRoot).addEventListener('click', function () {
      U.doExport(CM.game.exportGame(), CM.game.worldId ? CM.game.slotName(CM.game.worldId) : '');
    });
    CM.$('#mRestart', U.els.modalRoot).addEventListener('click', function () {
      U.closeModal(); state.paused = true; CM.game.toStart();
    });
  };

  U.showHelp = function (state) {
    const html = '<div class="m-kicker">玩法说明</div><h2>怎么经营这座岛</h2>' +
      '<p><b>0. 你在一座岛上。</b>四面是海，岛的<b>大小与形状由地图种子决定</b>；种子可以是任意字符（最多 32 个），留空则随机生成。海面不能建设，只能用「填海造陆」把海变成陆地——必须紧邻已有陆地，越往深海填越贵（紧邻 ¥800 起，每深一格 +¥700）。</p>' +
      '<p><b>1. 土地是自然的。</b>全图原本是草地、林地、缓丘与沙滩，任何建设先要「开荒」；林地更贵、缓丘最贵，海面不能建。</p>' +
      '<p><b>2. 想建什么直接建。</b>选择具体建筑后放到清理好的地块上，即时建成。住宅分低层住宅楼、多层公寓、高层住宅；商业是临街商铺、小型超市、大型综合体；工业改为分类工厂：农场（粮食/棉花，产量每天有小幅波动）、炼钢厂、炼铜厂、炼油厂、建材厂、机械厂、食品厂、纺织厂、化工厂、物流仓库。拆除建筑返还 40% 造价。</p>' +
      '<p><b>2.5 矿井与工业。</b>任意开荒陆地都能盲建「矿井」，地下矿藏有石矿、铁矿、煤矿、石油、金矿、铜矿与地下水，<b>每座矿井下七种矿脉各自独立随机出现（1～7 种不等，可能七种全有），建好才知道挖到什么，储量永远未知</b>，全部挖完才枯竭；含地下水的矿井可当供水源。工厂每日把库存原料加工成货物，原料不足按市价外购（物流仓库 4 格内打 9 折），成品当日按市价卖出。</p>' +
      '<p><b>2.6 旅游区。</b>用「旅游区」工具免费划出地块，再在旅游区内自建观景台、海滨浴场、民宿、度假酒店、灯塔（部分需要临海）。旅游区地块与旅游建筑累计景观分和接待容量，游客带来旅游收入。</p>' +
      '<p><b>3. 配套要跟上。</b>道路必须连到市政厅；建筑挨着没连通的路、或缺水缺电，都会停摆。水电、治安、消防、教育、医疗、文化、绿地、环卫都有覆盖半径，<b>而且会顺着连通道路继续送到更远的街区</b>——沿街地块和道路两侧都算覆盖到，路网越完善服务越容易铺开。美术馆、体育场提供文化服务，能额外提升满意度。</p>' +
      '<p><b>4. 时间按天走。</b>1× 速度下 5 分钟一个游戏日，有昼夜变化；可以随时暂停，或加速到 2×～128×，也能输入自定义倍率。菜单里的「沉浸模式」（快捷键 I）会隐藏全部界面与地块颜色，只留城市画面，按 Esc 或右上角按钮退出；菜单里还能调整字体大小（自动 / 偏小 / 标准 / 偏大 / 特大）。</p>' +
      '<p><b>5. 钱来自税收与贸易。</b>住宅提供人口、商业和工业提供岗位；月收入＝人口税＋岗位税＋贸易净额＋旅游收入，维护费与贷款月供每月扣。经营模式可在财政面板申请市政贷款/债券（每 60 天刷新随机报价，最多 3 笔），点「查看完整账单」可看收入、支出与今日产业逐项明细；金库为负算违约并扣满意度；金库为负时不能继续动工。</p>' +
      '<p><b>6. 沙盒模式</b>资金无限，适合试验布局、看城市长大。</p>' +
      '<p style="font-size:calc(11.5px * var(--fs,1))"><a href="https://game.telson.dev/my-city/guide/" target="_blank" rel="noopener">查看完整图文玩法指南 ↗</a></p>' +
      '<div class="mrow"><button id="hpClose" class="primary">知道了</button></div>';
    U.openModal(html, function () { state.paused = false; });
    state.paused = true;
    CM.$('#hpClose', U.els.modalRoot).addEventListener('click', function () {
      U.closeModal();
      state.paused = false;
      U.refresh(state);
    });
  };

  /* ---------- 开始界面：世界列表 + 新建世界 ---------- */
  function relTime(at) {
    if (!at) return '';
    const d = Date.now() - at;
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    return Math.floor(d / 86400000) + ' 天前';
  }
  U.copyLabel = function (text, label) {
    const shown = text.length > 60 ? text.slice(0, 60) + '…' : text;
    return '已复制' + label + '：' + shown;
  };

  U.copyText = function (text, label) {
    const done = function () { U.toast(U.copyLabel(text, label), 'good'); };
    function fallback(value, cb) {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) cb(); else U.toast('复制失败，请手动选中复制', 'bad');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
    } else fallback(text, done);
  };

  U.showStart = function () {
    const sc = CM.$('#startScreen');
    sc.classList.remove('hidden');
    const seedIn = CM.$('#seedInput');
    const nameIn = CM.$('#worldNameInput');
    const listBox = CM.$('#worldList');
    const count = CM.$('#worldCount');
    /* 默认种子随机（不再用日期或固定值）；留空也随机 */
    if (!seedIn.value) seedIn.value = CM.randomSeed();

    /* 玩家只能定种子；岛的大小与地图尺寸由种子决定 */
    function previewSeed() {
      const raw = String(seedIn.value || '').trim();
      const hint = CM.$('#seedHint');
      if (!hint) return;
      if (!raw) {
        hint.textContent = '留空将随机生成种子';
        return;
      }
      let map = null;
      try { map = CM.mapgen(raw); } catch (e) { }
      if (map) {
        hint.textContent = '这张图：' + map.W + '×' + map.H + ' 格 · 陆地 ' + map.landCount + ' 格 · 海域 ' + map.seaCount + ' 格';
      } else {
        hint.textContent = '岛的大小、形状、地块与地图尺寸，全部由种子决定';
      }
    }
    seedIn.oninput = previewSeed;
    seedIn.onchange = previewSeed;
    previewSeed();

    /* 世界卡片只保留模式、游戏日期、人口与相对时间，完整时间戳留给存档面板 */
    function shortWorldDesc(s) {
      const parts = String(s.desc || '').split(' · ');
      if (parts.length < 3) return s.desc;
      const bits = [parts[0], parts[2]];
      if (parts[3]) bits.push(parts[3]);
      if (s.at) bits.push(relTime(s.at));
      return bits.join(' · ');
    }

    function cleanBroken(id) {
      U.confirmRemoveWorld(id, function () { renderWorlds(); });
    }

    function renderWorlds() {
      const list = CM.game.listSaves().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      if (count) count.textContent = list.length ? list.length + ' 个' : '暂无';
      if (!list.length) {
        listBox.innerHTML = '<p class="world-empty">还没有世界。给下面的新世界起个名字，点「创建世界」开始。</p>';
        return;
      }
      listBox.innerHTML = list.map(function (s) {
        const broken = !s.exists;
        const main = '<button class="world-item' + (s.isCurrent ? ' current' : '') + '" data-world="' + CM.esc(s.id) + '"' + (broken ? ' data-broken="1"' : '') + '>' +
          '<b>' + CM.esc(s.name) + '</b><span>' + CM.esc(shortWorldDesc(s)) + '</span><em>' + (broken ? '清理损坏存档' : '进入世界') + '</em></button>';
        if (broken) return '<div class="world-row">' + main + '</div>';
        return '<div class="world-row">' + main +
          '<div class="world-acts">' +
          '<button type="button" class="world-act" data-rename="' + CM.esc(s.id) + '">重命名</button>' +
          '<button type="button" class="world-act world-act--danger" data-del="' + CM.esc(s.id) + '">删除</button>' +
          '</div></div>';
      }).join('');
      CM.$$('.world-item', listBox).forEach(function (b) {
        b.onclick = function () {
          const id = b.dataset.world;
          if (b.dataset.broken) { cleanBroken(id); return; }
          if (!CM.game.getSaveRaw(id) && window.MCCloud && CM.game.cloudUser && CM.game.loadCloud) {
            b.disabled = true;
            CM.game.loadCloud(id).then(function (ok) {
              b.disabled = false;
              if (ok) {
                U.hideStart();
                U.toast('已载入云端存档：' + CM.game.slotName(id), 'good');
              } else {
                U.toast('云端存档读取失败', 'bad');
              }
            });
            return;
          }
          if (CM.game.loadGame(id)) {
            U.hideStart();
            U.toast('已进入世界：' + CM.game.slotName(id), 'good');
          } else {
            U.toast('世界读取失败：存档损坏或版本不符', 'bad');
          }
        };
      });
      CM.$$('[data-rename]', listBox).forEach(function (b) {
        b.onclick = function () {
          const id = b.dataset.rename;
          U.askText('重命名世界', CM.game.slotName(id), function (name) {
            if (CM.game.renameSave(id, name)) {
              U.toast('已重命名', 'good');
              renderWorlds();
            } else {
              U.toast('名字不能为空', 'bad');
            }
          });
        };
      });
      CM.$$('[data-del]', listBox).forEach(function (b) {
        b.onclick = function () {
          U.confirmDeleteWorld(b.dataset.del, function () { renderWorlds(); });
        };
      });
    }
    renderWorlds();
    U.renderWorlds = renderWorlds;

    const modeBtns = CM.$$('.mode', sc);
    modeBtns.forEach(function (b) {
      b.classList.toggle('active', b.dataset.mode === 'manage');
      b.onclick = function () {
        modeBtns.forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
      };
    });
    function pickMode() {
      const b = CM.$('.mode.active', sc) || modeBtns[0];
      return b ? b.dataset.mode : 'manage';
    }

    function createWorldFromForm() {
      const seed = CM.normalizeSeed(seedIn.value) || CM.randomSeed();
      const r = CM.game.createWorld(nameIn.value, pickMode(), seed);
      if (!r) {
        U.toast('创建失败：浏览器存储配额不足或被禁止', 'bad');
        return;
      }
      U.hideStart();
      U.toast('已创建世界：' + r.name, 'good');
    }
    CM.$('#btnCreateWorld').onclick = createWorldFromForm;
    [nameIn, seedIn].forEach(function (inp) {
      inp.onkeydown = function (e) {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        createWorldFromForm();
      };
    });

    /* 开始界面直接导入存档：点选或拖拽文件，校验通过后创建正式世界，成功即进入游戏 */
    function importFromFile(f) {
      U.readImportFile(f, function (st, meta) { U.confirmImport(null, st, meta); });
    }
    const importBtn = CM.$('#btnImportWorld');
    const importFile = CM.$('#startImportFile');
    if (importBtn && importFile) {
      importBtn.onclick = function () { importFile.value = ''; importFile.click(); };
      importFile.onchange = function () {
        const f = importFile.files && importFile.files[0];
        importFile.value = '';
        importFromFile(f);
      };
    }
    sc.ondragover = function (e) { e.preventDefault(); sc.classList.add('dragging'); };
    sc.ondragleave = function () { sc.classList.remove('dragging'); };
    sc.ondrop = function (e) {
      e.preventDefault();
      sc.classList.remove('dragging');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) importFromFile(f);
    };
  };

  U.hideStart = function () {
    CM.$('#startScreen').classList.add('hidden');
  };

  /* 新局 / 读档时清掉上一局的界面残留 */
  U.resetHud = function () {
    U.lastChips = ''; U.lastSide = ''; U.lastInfo = ''; U.lastDate = ''; U.lastClock = '';
    if (!U.els.info) return;
    U.els.info.innerHTML = '';
    U.els.info.classList.add('hidden');
    U.els.toasts.innerHTML = '';
  };

  CM.ui = U;

})(window.CM);
