/**
 * 小游戏 Canvas UI：开始界面、HUD、工具栏的绘制与触摸命中。
 * 所有按钮维护矩形 hitbox，触摸事件先过 UI 再交给游戏画布。
 */
const { CM } = require('../engine/cm.js');

const COLORS = {
  gold: '#e2b45f', panel: 'rgba(8,17,24,.82)', line: 'rgba(255,255,255,.16)',
  text: '#cfe0ee', muted: '#8fa6b8', white: '#fff', danger: '#f0a1a1'
};

/* 按钮注册表：id -> {x,y,w,h,label,onTap} */
function Ui() {
  this.btns = [];
  this.toastMsg = '';
  this.toastUntil = 0;
}

Ui.prototype.reset = function () { this.next = []; };

Ui.prototype.add = function (id, x, y, w, h, label, onTap, opt) {
  this.next.push({ id, x, y, w, h, label, onTap, opt: opt || {} });
  return this;
};

Ui.prototype.commit = function () { this.btns = this.next; };

Ui.prototype.hit = function (x, y) {
  for (let i = this.btns.length - 1; i >= 0; i--) {
    const b = this.btns[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
};

Ui.prototype.toast = function (msg) {
  this.toastMsg = msg;
  this.toastUntil = CM.now() + 1800;
};

/* 数据图层短名 */
const LAYER_SHORT = { none: '无', service: '服务', pollution: '污染', value: '地价', road: '道路', tourism: '旅游' };

/* 窄屏 HUD 金额缩写，避免 10 亿金库把日期/时钟挤出屏幕 */
Ui.prototype.shortMoney = function (v, w) {
  if (w >= 360) return CM.money(v);
  if (Math.abs(v) >= 1e8) return '¥' + (v / 1e8).toFixed(1) + '亿';
  if (Math.abs(v) >= 1e4) return '¥' + (v / 1e4).toFixed(1) + '万';
  return CM.money(v);
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* 按可用宽度截断文字，超出补省略号 */
function fitText(ctx, text, maxW) {
  let t = String(text);
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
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

/* 世界条目的短摘要：模式 · 游戏日期 · 人口 · 最近保存 */
function shortWorldDesc(s) {
  const parts = String(s.desc || '').split(' · ');
  if (parts.length < 3) return parts.join(' · ');
  const bits = [parts[0], parts[2].replace(/\s+/g, '')];
  if (parts[3]) bits.push(parts[3]);
  if (s.at) bits.push(relTime(s.at));
  return bits.join(' · ');
}

Ui.prototype._button = function (ctx, b) {
  const o = b.opt;
  if (o.bare) return;
  ctx.save();
  const paper = !!o.paper;
  if (o.primary) {
    ctx.fillStyle = paper ? '#b58a3a' : 'rgba(226,180,95,.92)';
  } else if (o.active) {
    ctx.fillStyle = paper ? 'rgba(167,122,46,.16)' : 'rgba(226,180,95,.22)';
  } else {
    ctx.fillStyle = paper ? 'rgba(30,44,42,.04)' : 'rgba(255,255,255,.08)';
  }
  roundRect(ctx, b.x, b.y, b.w, b.h, paper ? 2 : 9);
  ctx.fill();
  ctx.lineWidth = 1;
  if (paper) {
    ctx.strokeStyle = o.primary ? 'rgba(30,44,42,.6)' : (o.active ? 'rgba(167,122,46,.65)' : 'rgba(30,44,42,.22)');
  } else {
    ctx.strokeStyle = o.primary ? 'rgba(226,180,95,.95)' : (o.active ? 'rgba(226,180,95,.7)' : COLORS.line);
  }
  ctx.stroke();
  ctx.fillStyle = o.primary ? (paper ? '#111a18' : '#1c1405') : (paper ? '#1e2c2a' : COLORS.text);
  ctx.textBaseline = 'middle';
  if (o.sub) {
    const maxW = b.w - (o.right ? 78 : 24);
    ctx.textAlign = 'left';
    ctx.font = (o.fontSize || 13) + 'px sans-serif';
    ctx.fillText(fitText(ctx, b.label, maxW), b.x + 12, b.y + 15);
    ctx.fillStyle = paper ? '#6b6252' : COLORS.muted;
    ctx.font = '10px sans-serif';
    ctx.fillText(fitText(ctx, o.sub, maxW), b.x + 12, b.y + b.h - 13);
    if (o.right) {
      ctx.textAlign = 'right';
      ctx.fillStyle = o.rightDanger ? (paper ? '#8f2f2a' : COLORS.danger) : (paper ? '#a9741f' : COLORS.gold);
      ctx.font = '11px sans-serif';
      ctx.fillText(o.right, b.x + b.w - 12, b.y + b.h / 2);
    }
  } else {
    ctx.font = (o.fontSize || 13) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  }
  ctx.restore();
};

Ui.prototype._toastBadge = function (ctx, w, h, top) {
  if (!this.toastMsg || CM.now() >= this.toastUntil) return;
  top = top == null ? h * 0.2 : top;
  ctx.font = '12.5px sans-serif';
  const tw = ctx.measureText(this.toastMsg).width + 36;
  ctx.fillStyle = 'rgba(20,32,42,.95)';
  roundRect(ctx, (w - tw) / 2, top, tw, 36, 8);
  ctx.fill();
  ctx.fillStyle = '#9fe6bc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(this.toastMsg, w / 2, top + 19);
};

/* ---------- 开始界面：海图纸卡风格 ---------- */
Ui.prototype.drawStart = function (ctx, w, h, worlds, actions, icon, page) {
  this.reset();
  const PAPER = '#f3eee2', INK = '#1e2c2a', INK2 = '#4a4338', MUTED2 = '#7d7462', BRASS = '#a9741f';
  ctx.save();
  /* 深海底 */
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0a1a24');
  bg.addColorStop(1, '#081118');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  /* 海图网格（淡淡的经纬线） */
  ctx.strokeStyle = 'rgba(226,180,95,.07)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < w; gx += 34) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
  for (let gy = 24; gy < h; gy += 34) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

  /* 纸卡 */
  const sx = 14, sy = Math.max(24, Math.round(h * 0.055));
  const sw = w - 28, sh = h - sy * 2;
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  roundRect(ctx, sx + 4, sy + 5, sw, sh, 4); ctx.fill();
  ctx.fillStyle = PAPER;
  roundRect(ctx, sx, sy, sw, sh, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(30,44,42,.45)'; ctx.lineWidth = 1;
  roundRect(ctx, sx, sy, sw, sh, 4); ctx.stroke();
  /* 纸面横格 */
  ctx.strokeStyle = 'rgba(30,44,42,.05)';
  for (let ly = sy + 22; ly < sy + sh - 10; ly += 24) {
    ctx.beginPath(); ctx.moveTo(sx + 10, ly); ctx.lineTo(sx + sw - 10, ly); ctx.stroke();
  }

  /* 右上角红章（市规划局） */
  ctx.save();
  ctx.translate(sx + sw - 44, sy + 46);
  ctx.rotate(-0.22);
  ctx.strokeStyle = 'rgba(166,54,48,.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(166,54,48,.62)';
  ctx.font = 'bold 10px serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('市规划', 0, -6);
  ctx.fillText('局', 0, 7);
  ctx.restore();

  let y = sy + 16;
  if (icon && icon.width) {
    const s = Math.min(76, w * 0.22);
    ctx.drawImage(icon, (w - s) / 2, y, s, s);
    y += s + 2;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  ctx.font = 'bold 34px serif';
  ctx.fillText('我的城市', w / 2, y + 22);
  y += 48;
  ctx.fillStyle = MUTED2;
  ctx.font = '12px sans-serif';
  ctx.fillText('海中央的一座小岛，大小形状由种子决定', w / 2, y);
  y += 22;
  ctx.fillStyle = BRASS;
  ctx.fillRect(w / 2 - 22, y, 44, 3);
  y += 14;

  const lx = sx + 16, lw = sw - 32;
  const list = worlds || [];
  const PER = 3;
  const totalPages = Math.max(1, Math.ceil(list.length / PER));
  const pg = Math.min(Math.max(Math.floor(page || 0), 0), totalPages - 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = 'bold 13px serif';
  ctx.fillText('世界列表', lx, y + 8);
  ctx.fillStyle = MUTED2;
  ctx.font = '10px sans-serif';
  const headRight = (totalPages > 1 ? '第 ' + (pg + 1) + ' / ' + totalPages + ' 页 · ' : '') + '共 ' + list.length + ' 个';
  ctx.textAlign = 'right';
  ctx.fillText(headRight, sx + sw - 16, y + 8);
  ctx.strokeStyle = 'rgba(30,44,42,.3)';
  ctx.beginPath(); ctx.moveTo(lx, y + 18); ctx.lineTo(sx + sw - 16, y + 18); ctx.stroke();
  y += 24;
  if (list.length) {
    const start = pg * PER;
    const end = Math.min(start + PER, list.length);
    for (let i = start; i < end; i++) {
      const s = list[i];
      const broken = !s.exists || s.desc === '存档损坏' || s.desc === '空存档位';
      if (broken) {
        this.add('world-' + s.id, lx, y, lw, 44, (s.isCurrent ? '● ' : '') + s.name,
          () => actions.removeBroken(s.id),
          { paper: true, active: s.isCurrent, fontSize: 13, sub: shortWorldDesc(s), right: '损坏', rightDanger: true });
      } else {
        const aw = 40, ag = 4;
        const mw = lw - (aw * 2 + ag + 6);
        this.add('world-' + s.id, lx, y, mw, 44, (s.isCurrent ? '● ' : '') + s.name,
          () => actions.world(s.id),
          { paper: true, active: s.isCurrent, fontSize: 13, sub: shortWorldDesc(s), right: '进入' });
        if (actions.rename) this.add('wren-' + s.id, lx + mw + 6, y, aw, 44, '改名', () => actions.rename(s.id), { paper: true, fontSize: 10.5 });
        if (actions.del) this.add('wdel-' + s.id, lx + mw + 6 + aw + ag, y, aw, 44, '删除', () => actions.del(s.id), { paper: true, fontSize: 10.5 });
      }
      y += 50;
    }
    if (totalPages > 1) {
      const pw = (lw - 10) / 2;
      const hasPrev = pg > 0;
      const hasNext = pg < totalPages - 1;
      const singleX = (w - pw) / 2;
      if (hasPrev) this.add('prev-page', hasNext ? lx : singleX, y, pw, 40, '上一页', () => actions.page(-1), { paper: true, fontSize: 12 });
      if (hasNext) this.add('next-page', hasPrev ? lx + pw + 10 : singleX, y, pw, 40, '下一页', () => actions.page(1), { paper: true, fontSize: 12 });
      y += 46;
    }
  } else {
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED2;
    ctx.font = '12px sans-serif';
    ctx.fillText('还没有世界，给下面起个名字，点一个模式开始。', lx, y + 10);
    y += 30;
  }

  const bw = Math.min(150, (lw - 12) / 2), bh = 46, gap = 12;
  const totalW = bw * 2 + gap;
  const x0 = (w - totalW) / 2;
  const by = Math.min(sy + sh - bh - 42, Math.max(y + 16, sy + sh * 0.66));
  this.add('mode-manage', x0, by, bw, bh, '经营模式', actions.manage, { paper: true, primary: true, fontSize: 15 });
  this.add('mode-sandbox', x0 + bw + gap, by, bw, bh, '沙盒模式', actions.sandbox, { paper: true, fontSize: 15 });
  ctx.textAlign = 'center';
  ctx.fillStyle = MUTED2;
  ctx.font = '10.5px sans-serif';
  ctx.fillText('创建即生成世界存档，下次从上面的世界列表进入', w / 2, by + bh + 16);
  this.commit();
  this.btns.forEach(b => this._button(ctx, b));
  this._toastBadge(ctx, w, h, h - 86);
  ctx.restore();
};

/* ---------- 游戏内 HUD + 工具栏 ---------- */
Ui.prototype.setOverview = function (on) { this.panelOpen = !!on; };
Ui.prototype.openSaves = function () {
  this.savesOpen = true;
  this.savesPage = 0;
};

/* 城市概况 / 财政面板（右侧） */
function drawOverview(ctx, w, pad, top, st, emp, sat) {
  const pw = 190;
  const x = w - pad - pw;
  /* 与完整账单一致：收入/维护/贷款月供按当前状态实时测算 */
  const tax = st.taxRate || 0.1;
  const satN = st.satisfaction || 0;
  const revRes = (st.pop || 0) * 90 * tax * (0.72 + 0.28 * satN / 100);
  const revBiz = (st.jobs || 0) * 130 * tax;
  const satF = Math.max(0, Math.min(1, (satN - 20) / 60));
  const tourCap = st.tourCap || 0, scenic = st.scenic || 0;
  const tourVisitors = (tourCap > 0 && scenic > 0)
    ? Math.min(tourCap, Math.floor(scenic * 1.5 * (0.4 + 0.6 * satF))) : 0;
  const tourIncome = tourVisitors * 12 * 30;
  const tradeIncome = st.tradeIncome || 0;
  const revenue = revRes + revBiz + tradeIncome + tourIncome;
  let upkeep = 0;
  (st.tiles || []).forEach(function (t) {
    if (t.road) upkeep += CM.COST.roadUpkeep;
    const b = t.building;
    if (b && b.active && b.kind !== 'cityhall') {
      const d = CM.bdef(b.kind);
      if (d && d.upkeep) upkeep += d.upkeep;
    }
  });
  const loanMonthly = Math.round(CM.sim.loanMonthly(st));
  const net = revenue - upkeep - loanMonthly;
  const rows = [
    ['金库', CM.money(st.money), st.money < 0 ? COLORS.danger : COLORS.gold],
    ['月收入', CM.money(revenue), '#9fe6bc'],
    ['月维护', CM.money(upkeep), COLORS.text],
    ['月净额', CM.money(net), net >= 0 ? '#9fe6bc' : COLORS.danger],
    ['旅游收入', CM.money(tourIncome), '#9fe6bc'],
    ['贸易月净', CM.money(tradeIncome), tradeIncome >= 0 ? '#9fe6bc' : COLORS.danger],
    ['今日贸易净额', CM.money((st.tradeRevenue || 0) - (st.tradeCost || 0)), ((st.tradeRevenue || 0) - (st.tradeCost || 0)) >= 0 ? '#9fe6bc' : COLORS.danger],
    ['人口', Math.round(st.pop || 0) + ' / ' + Math.round(st.capacity || 0), COLORS.text],
    ['岗位', Math.round(st.jobs || 0), COLORS.text],
    ['就业率', emp + '%', COLORS.text],
    ['满意度', String(sat), COLORS.text],
    ['景观/游客', Math.round(scenic) + ' / ' + tourVisitors, COLORS.text],
    ['贷款月供', CM.money(loanMonthly), loanMonthly > 0 ? COLORS.danger : COLORS.muted],
    ['种子', String(st.seed != null ? st.seed : '—'), COLORS.muted]
  ];
  const ph = 32 + rows.length * 16;
  ctx.save();
  ctx.fillStyle = 'rgba(8,17,24,.9)';
  roundRect(ctx, x, top, pw, ph, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(226,180,95,.38)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold; ctx.font = 'bold 12px sans-serif';
  ctx.fillText('城市概况 · 财政', x + 12, top + 17);
  ctx.font = '10.5px sans-serif';
  rows.forEach(function (r, i) {
    const y = top + 34 + i * 16;
    ctx.textAlign = 'left'; ctx.fillStyle = COLORS.muted; ctx.fillText(r[0], x + 12, y);
    ctx.textAlign = 'right'; ctx.fillStyle = r[2]; ctx.fillText(fitText(ctx, r[1], pw - 74), x + pw - 12, y);
  });
  ctx.restore();
}

/* 选中地块详情卡（左侧） */
function drawTileCard(ctx, w, pad, top, st) {
  const t = st.selected;
  if (!t) return;
  const cw = w - pad * 2, ch = 104;
  let title, sub = '';
  const b = t.building;
  if (b) {
    const d = CM.bdef(b.kind);
    title = d ? d.name : b.kind;
    sub = b.active ? '运转中' : '停摆';
    if (b.kind === 'mine' && t.deposit && !CM.depositAlive(t.deposit)) sub = '已枯竭';
  } else if (t.road) {
    title = '道路'; sub = t.roadConn ? '已连通市政厅' : '未连通';
  } else {
    title = (CM.TERRAIN[t.terrain] && CM.TERRAIN[t.terrain].name) || t.terrain;
    sub = t.reclaimed ? '填海地' : (t.cleared ? '已开荒' : '未开荒');
    if (t.tzone) sub = '旅游区';
  }
  ctx.save();
  ctx.fillStyle = 'rgba(8,17,24,.9)';
  roundRect(ctx, pad, top, cw, ch, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(226,180,95,.38)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.white; ctx.font = 'bold 13px sans-serif';
  ctx.fillText(fitText(ctx, title, cw - 90), pad + 12, top + 19);
  ctx.textAlign = 'right'; ctx.fillStyle = b && b.active === false ? COLORS.danger : COLORS.gold;
  ctx.font = '11px sans-serif';
  ctx.fillText(sub, pad + cw - 12, top + 19);
  ctx.textAlign = 'left'; ctx.fillStyle = COLORS.muted; ctx.font = '11px sans-serif';
  let line1 = '';
  const d = b ? CM.bdef(b.kind) : null;
  if (b && b.kind === 'mine') {
    const dep = t.deposit;
    const info = dep ? CM.depositInfo(dep) : [];
    const alive = info.filter(function (x) { return !x.exhausted; }).map(function (x) { return x.name; });
    const dead = info.filter(function (x) { return x.exhausted; }).map(function (x) { return x.name; });
    let txt = '已枯竭';
    if (alive.length) {
      txt = alive.join('、') + '（储量未知）';
      if (dead.length) txt += '；' + dead.join('、') + '（已枯竭）';
    }
    line1 = '地下资源 ' + txt + ' · 地价 ' + (t.value || 0);
  } else if (d) line1 = (d.cap ? '容量 ' + d.cap + ' 户' : (d.tcap ? '游客 ' + d.tcap : (d.jobs ? '岗位 ' + d.jobs : '公共设施'))) +
    ' · 地价 ' + (t.value || 0) + ' · 污染 ' + Math.round(t.pollution || 0);
  else line1 = '地价 ' + (t.value || 0) + ' · 污染 ' + Math.round(t.pollution || 0) +
    (t.depth != null && t.terrain === 'sea' ? ' · 离岸 ' + t.depth : '') +
    (t.tzone ? ' · 景观 ' + ((t.scenic || 0) / 10).toFixed(1) : '');
  ctx.fillText(fitText(ctx, line1, cw - 24), pad + 12, top + 45);
  if (b || t.road) {
    const cv = t.cov || {};
    const badges = '道路 ' + (t.roadConn ? '✓' : '✗') + '   供水 ' + (cv.water ? '✓' : '✗') +
      '   供电 ' + (cv.power ? '✓' : '✗');
    const allOk = t.roadConn && cv.water && cv.power;
    ctx.fillStyle = allOk ? '#9fe6bc' : COLORS.danger;
    ctx.fillText(badges, pad + 12, top + 68);
  } else {
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(t.terrain === 'sea' ? '海面不可建造，需先用「填海造陆」' : '未开发地块 · 开荒后可直接建造',
      pad + 12, top + 68);
  }
  ctx.fillStyle = COLORS.muted; ctx.font = '10px sans-serif';
  let hint = '点「查看」轻触地块可查看详情；拖动可平移镜头';
  if (b) {
    if (b.kind === 'cityhall') hint = '市政厅不可拆除';
    else {
      const bd = CM.bdef(b.kind);
      const refund = Math.round(((bd && bd.cost) || 0) * CM.COST.refund);
      hint = st.mode === 'sandbox' ? '选「拆除」后点击可拆除（沙盒不返还）'
        : '选「拆除」后点击可拆除 · 返还 ' + CM.money(refund);
    }
  } else if (t.road) {
    hint = st.mode === 'sandbox' ? '选「拆除」后点击可拆路（沙盒不返还）'
      : '选「拆除」后点击可拆路 · 返还 ' + CM.money(Math.round(CM.COST.road * CM.COST.refund));
  }
  ctx.fillText(fitText(ctx, hint, cw - 24), pad + 12, top + 89);
  ctx.restore();
}

/* 放置预览条：工具 + 造价 + 是否可建（拆除工具显示返还金额） */
function drawPreviewChip(ctx, w, pad, top, st) {
  if (st.tool === 'select') return;
  let text = '', ok = false;
  if (st.tool === 'demolish') {
    const t = st.hover || st.selected;
    if (!t) return;
    const b = t.building;
    if (b) {
      const d = CM.bdef(b.kind);
      if (b.kind === 'cityhall') {
        text = '拆除 · 市政厅不可拆除';
      } else {
        const refund = st.mode === 'sandbox' ? 0 : Math.round(((d && d.cost) || 0) * CM.COST.refund);
        text = '拆除 ' + ((d && d.name) || b.kind) + (st.mode === 'sandbox' ? ' · 沙盒不返还' : ' · 返还 ' + CM.money(refund));
        ok = true;
      }
    } else if (t.road) {
      const refund = st.mode === 'sandbox' ? 0 : Math.round(CM.COST.road * CM.COST.refund);
      text = '拆除 道路' + (st.mode === 'sandbox' ? ' · 沙盒不返还' : ' · 返还 ' + CM.money(refund));
      ok = true;
    } else {
      text = '拆除 · 这里没有可拆除的东西';
    }
  } else {
    if (!st.hover) return;
    const p = CM.game && CM.game.preview ? CM.game.preview(st) : null;
    if (!p) return;
    let name = '';
    if (p.def) name = (CM.bdef(p.def) || {}).name || p.def;
    else name = { clear: '开荒', road: '道路', reclaim: '填海造陆', tzone: '旅游区' }[p.kind] || '';
    if (!name) return;
    text = name;
    const d = p.def ? CM.bdef(p.def) : null;
    if (d && d.cap) text += ' · ' + d.cap + ' 户';
    else if (d && d.jobs) text += ' · ' + d.jobs + ' 岗位';
    if (p.cost) text += ' · ' + CM.money(p.cost);
    if (!p.ok) text += ' · ' + (p.reason || '不可建');
    ok = !!p.ok;
  }
  ctx.save();
  ctx.font = '11.5px sans-serif';
  const tw = Math.min(w - pad * 2, ctx.measureText(text).width + 24);
  ctx.fillStyle = ok ? 'rgba(24,52,38,.94)' : 'rgba(52,24,24,.94)';
  roundRect(ctx, pad, top, tw, 28, 8); ctx.fill();
  ctx.strokeStyle = ok ? 'rgba(120,230,150,.8)' : 'rgba(240,110,100,.8)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = ok ? '#9fe6bc' : COLORS.danger;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(fitText(ctx, text, tw - 20), pad + 10, top + 14);
  ctx.restore();
}

/* 世界与存档面板（Canvas 版，替代原生 ActionSheet，截图可见） */
Ui.prototype.drawSaves = function (ctx, w, h, topPad, safeBottom, actions) {
  const sp = actions.savesPanel || {};
  const G = CM.game;
  const worlds = (G.listSaves ? G.listSaves() : []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  const px = 16, py = Math.max(topPad + 54, h * 0.18), pw = w - 32;
  const avail = h - py - safeBottom - 20;
  const want = 44 + 3 * 46 + 8 + 18 + Math.min(worlds.length, 5) * 46 + 10;
  const ph = Math.min(avail, want, 470);
  const n0 = this.next.length;
  this.add('sp-dim', 0, 0, w, h, '', () => { this.savesOpen = false; }, { bare: true });
  ctx.save();
  ctx.fillStyle = 'rgba(3,8,12,.66)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(9,19,27,.98)';
  roundRect(ctx, px, py, pw, ph, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(226,180,95,.45)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold; ctx.font = 'bold 14px sans-serif';
  ctx.fillText('世界与存档', px + 14, py + 24);
  ctx.fillStyle = COLORS.muted; ctx.font = '10px sans-serif';
  ctx.fillText('当前：' + (G.worldId ? G.slotName(G.worldId) : '未进入世界'), px + 98, py + 25);
  this.add('sp-close', px + pw - 38, py + 8, 30, 30, '×', () => { this.savesOpen = false; }, { fontSize: 16 });
  const rowH = 40, gap = 6;
  let y = py + 44;
  const acts = [
    ['sp-quit', '保存并退出到世界列表', () => { this.savesOpen = false; sp.quit && sp.quit(); }],
    ['sp-rename', '重命名当前世界', () => { sp.rename && sp.rename(); }],
    ['sp-del', '删除当前世界', () => { this.savesOpen = false; sp.del && sp.del(); }, true]
  ];
  acts.forEach(function (a) {
    this.add(a[0], px + 12, y, pw - 24, rowH, a[1], a[2], { fontSize: 12.5, rightDanger: !!a[3] });
    y += rowH + gap;
  }, this);
  y += 8;
  const listStartY = y + 18;
  const rowsAvail = Math.max(1, Math.floor((py + ph - listStartY - 14) / 46));
  const needPages = worlds.length > rowsAvail;
  const maxRows = Math.max(1, rowsAvail - (needPages ? 1 : 0));
  const totalPages = Math.max(1, Math.ceil(worlds.length / maxRows));
  const page = Math.min(Math.max(this.savesPage || 0, 0), totalPages - 1);
  this.savesPage = page;
  this.savesPageInfo = totalPages > 1 ? { page: page + 1, total: totalPages } : null;
  ctx.fillStyle = COLORS.text; ctx.font = '11px sans-serif';
  ctx.fillText('世界列表 · 最近保存优先', px + 14, y + 6);
  ctx.textAlign = 'right'; ctx.fillStyle = COLORS.muted; ctx.font = '10px sans-serif';
  ctx.fillText('共 ' + worlds.length + ' 个' + (this.savesPageInfo ? ' · 第 ' + (page + 1) + ' / ' + totalPages + ' 页' : ''), px + pw - 14, y + 6);
  ctx.textAlign = 'left';
  y = listStartY;
  const start = page * maxRows;
  worlds.slice(start, start + maxRows).forEach(function (s2) {
    const broken = !s2.exists || s2.desc === '存档损坏' || s2.desc === '空存档位';
    const rawName = String(s2.name || '');
    const name = rawName.length > 14 ? rawName.slice(0, 14) + '…' : rawName;
    this.add('sp-world-' + s2.id, px + 12, y, pw - 24, 40, (s2.isCurrent ? '● ' : '') + name,
      () => {
        this.savesOpen = false;
        sp.world && sp.world(s2.id);
      },
      { fontSize: 12.5, sub: shortWorldDesc(s2), right: broken ? '损坏' : (s2.isCurrent ? '当前' : '进入'), rightDanger: broken, active: s2.isCurrent });
    y += 46;
  }, this);
  if (totalPages > 1) {
    const half = (pw - 24 - 8) / 2;
    const full = pw - 24;
    const btnW = (page > 0 && page < totalPages - 1) ? half : full;
    if (page > 0) {
      this.add('sp-prev', px + 12, y, page < totalPages - 1 ? half : full, 34, '上一页', () => { this.savesPage = page - 1; }, { fontSize: 11 });
    }
    if (page < totalPages - 1) {
      this.add('sp-next', px + 12 + (page > 0 ? half + 8 : 0), y, btnW, 34, '下一页', () => { this.savesPage = page + 1; }, { fontSize: 11 });
    }
  }
  this.next.slice(n0).forEach(b => this._button(ctx, b));
  ctx.restore();
};

Ui.prototype.drawHud = function (ctx, w, h, st, hud, actions) {
  this.reset();
  const pad = 10;
  const topPad = Math.max(pad, (CM.env.safeTop || 0) + 6);
  const safeBottom = Math.max(0, CM.env.safeBottom || 0);
  const cal = CM.sim.calendar(st.day);
  const emp = Math.round((1 - (st.unemployment || 0)) * 100);
  const sat = Math.round(st.satisfaction || 0);

  /* 第一行：金库 / 人口 / 就业率 / 满意度 */
  const chips = [
    this.shortMoney(st.money, w), '人口 ' + Math.round(st.pop || 0),
    '就业 ' + emp + '%', '满意 ' + sat
  ];
  ctx.save();
  ctx.font = '11px sans-serif';
  let cx = pad;
  const chipH = 24;
  chips.forEach((text, i) => {
    ctx.fillStyle = i === 0 ? 'rgba(226,180,95,.18)' : COLORS.panel;
    const cw = ctx.measureText(text).width + 20;
    roundRect(ctx, cx, topPad, cw, chipH, 12); ctx.fill();
    ctx.strokeStyle = i === 0 ? 'rgba(226,180,95,.5)' : COLORS.line;
    ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = i === 0 ? COLORS.gold : COLORS.text;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + cw / 2, topPad + chipH / 2 + 1);
    cx += cw + 6;
  });

  /* 第二行：日期时钟在左，游戏名在右 */
  const line2Y = topPad + chipH + 7;
  const dateText = '第 ' + cal.year + ' 年 ' + cal.month + ' 月 ' + cal.day + ' 日';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.text; ctx.font = '11px sans-serif';
  ctx.fillText(dateText, pad, line2Y + 12);
  const dateW = ctx.measureText(dateText).width;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(CM.sim.clockText(st.tOfDay), pad + dateW + 12, line2Y + 12);
  ctx.textAlign = 'right'; ctx.fillStyle = COLORS.gold; ctx.font = 'bold 12px sans-serif';
  ctx.fillText('我的城市', w - pad, line2Y + 12);

  /* 第三行：速度按钮（右上） */
  const speeds = [{ v: 0, l: '暂停' }, { v: 1, l: '1×' }, { v: 2, l: '2×' }, { v: 4, l: '4×' }, { v: 8, l: '8×' }, { v: 16, l: '16×' }];
  const sw = 42, sh = 28, sgap = 5;
  let sx = w - pad - speeds.length * (sw + sgap) + sgap;
  const sy = line2Y + 34;
  speeds.forEach(sp => {
    this.add('speed-' + sp.v, sx, sy, sw, sh, sp.l, () => actions.speed(sp.v), { active: st.speed === sp.v, fontSize: 11 });
    sx += sw + sgap;
  });

  /* 第四行：图层切换 + 概况面板 */
  const layerY = sy + sh + 6;
  const layerKey = st.overlay || 'none';
  const order = ['none', 'service', 'pollution', 'value', 'road', 'tourism'];
  this.add('layer', pad, layerY, 76, sh, '图层·' + (LAYER_SHORT[layerKey] || '无'), () => {
    const cur = order.indexOf(CM.game.state ? CM.game.state.overlay : 'none');
    CM.game.setLayer(order[(cur + 1) % order.length]);
  }, { fontSize: 11, active: layerKey !== 'none' });
  this.add('overview', pad + 82, layerY, 62, sh, '概况', () => {
    this.panelOpen = !this.panelOpen;
  }, { fontSize: 11, active: !!this.panelOpen });
  this.resCycle = this.resCycle || { R: 0, C: 0, I: 0 };
  /* 顶部快捷住宅档位：小屏底栏偶尔被系统手势区吞掉触摸时仍可切换 */
  const rIds = CM.ZONE_LEVELS.R;
  const rKind = rIds[this.resCycle.R];
  this.add('build-res', pad + 164, layerY, 76, sh, '住宅·' + (rKind === 'R1' ? '低层' : rKind === 'R2' ? '多层' : '高层'),
    () => {
      const cur = this.resCycle.R;
      CM.game.setTool(rIds[cur]);
      this.resCycle.R = (cur + 1) % rIds.length;
    }, { fontSize: 11, active: rIds.indexOf(st.tool) >= 0 });
  if (w >= 390) {
    this.add('saves-top', w - pad - 124, layerY, 54, sh, '存档', actions.saves, { fontSize: 11 });
  }
  /* 缩放按钮：小屏没有双指时也能拉远/拉近 */
  this.add('zoom-in', w - pad - 62, layerY, 28, sh, '＋', () => {
    CM.renderer.cam.zoom *= 1.18; CM.renderer.clampCam();
  }, { fontSize: 13 });
  this.add('zoom-out', w - pad - 30, layerY, 28, sh, '－', () => {
    CM.renderer.cam.zoom *= 0.85; CM.renderer.clampCam();
  }, { fontSize: 13 });

  /* 底部工具栏（横向）：住宅/商业/工业各一个按钮，重复点击在低/中/高三档间循环 */
  this.resCycle = this.resCycle || { R: 0, C: 0, I: 0 };
  const RES_SHORT = {
    R1: '低层宅', R2: '多层宅', R3: '高层宅',
    C1: '商铺', C2: '超市', C3: '综合体',
    food: '食品', steel: '炼钢', chemical: '化工'
  };
  const resGroups = [
    { zone: 'R', label: '住宅' }, { zone: 'C', label: '商业' }, { zone: 'I', label: '工业' }
  ].map(function (g) {
    const ids = CM.ZONE_LEVELS[g.zone];
    const kind = ids[this.resCycle[g.zone]];
    const dd = CM.bdef(kind);
    return { id: kind, name: dd.name, short: RES_SHORT[kind], cost: dd.cost,
      active: ids.indexOf(st.tool) >= 0,
      onTap: function (self) {
        const cur = ids.indexOf(st.tool);
        if (cur >= 0) self.resCycle[g.zone] = (cur + 1) % ids.length;
        const kind2 = ids[self.resCycle[g.zone]];
        const d2 = CM.bdef(kind2);
        self.toast(d2.name + ' · ' + (d2.cap ? d2.cap + ' 户' : (d2.tcap ? d2.tcap + ' 游客' : d2.jobs + ' 岗位')) + ' · ' + CM.money(d2.cost));
        actions.tool(kind2);
      } };
  }, this);
  const toolsTop = [
    { id: 'select', name: '查看' }, { id: 'clear', name: '开荒' }, { id: 'road', name: '道路' },
    { id: 'reclaim', name: '填海' }, { id: 'demolish', name: '拆除' },
    { id: 'more', name: '更多', onTap: function (self) { self.drawerOpen = !self.drawerOpen; } }
  ];
  const th = 40, tgap = 6;
  const ty2 = h - safeBottom - th - 56;
  let topToolY = ty2;
  const addTool = (t, x, y, width) => {
    const label = t.short && width < 76 ? t.short : t.name;
    if (t.onTap) {
      this.add('tool-' + t.id, x, y, width, th, label, () => t.onTap(this),
        { active: t.id === 'more' ? !!this.drawerOpen : t.active, fontSize: 12, sub: t.cost != null ? CM.money(t.cost) : undefined });
    } else {
      this.add('tool-' + t.id, x, y, width, th, label, () => actions.tool(t.id),
        { active: st.tool === t.id, fontSize: 12 });
    }
  };

  if (w >= 520) {
    /* 宽屏单行 */
    const tools = [toolsTop[0], toolsTop[1], toolsTop[2], resGroups[0], resGroups[1], resGroups[2], toolsTop[3], toolsTop[4], toolsTop[5]];
    const tw = Math.min(64, Math.floor((w - pad * 2 - (tools.length - 1) * tgap) / tools.length));
    const totalTW = tools.length * tw + (tools.length - 1) * tgap;
    let tx = Math.max(pad, (w - totalTW) / 2);
    tools.forEach(t => { addTool(t, tx, ty2, tw); tx += tw + tgap; });
  } else {
    /* 窄屏两行：上排六个基础工具，下排三个建筑循环按钮 */
    const row1Y = ty2 - th - tgap;
    topToolY = row1Y;
    const n = toolsTop.length;
    const tw1 = Math.floor((w - pad * 2 - (n - 1) * tgap) / n);
    let tx = Math.max(pad, (w - (n * tw1 + (n - 1) * tgap)) / 2);
    toolsTop.forEach(t => { addTool(t, tx, row1Y, tw1); tx += tw1 + tgap; });
    const tw2 = Math.floor((w - pad * 2 - 2 * tgap) / 3);
    tx = Math.max(pad, (w - (3 * tw2 + 2 * tgap)) / 2);
    resGroups.forEach(t => { addTool(t, tx, ty2, tw2); tx += tw2 + tgap; });
  }

  // 右下：账单 + 存档按钮
  this.add('bill', w - pad - 84 - 68, h - safeBottom - 48, 62, 36, '账单', () => { this.billOpen = true; this.drawerOpen = false; this.loansOpen = false; }, { fontSize: 13 });
  this.add('saves', w - pad - 84, h - safeBottom - 48, 74, 36, '存档', actions.saves, { fontSize: 13 });
  if (this.savesOpen) {
    this.drawSaves(ctx, w, h, topPad, safeBottom, actions);
    this.commit();
    return;
  }
  if (this.loansOpen) {
    this.drawLoans(ctx, w, h, topPad, safeBottom, st);
    this.commit();
    return;
  }
  if (this.billOpen) {
    this.drawBill(ctx, w, h, topPad, safeBottom, st);
    this.commit();
    return;
  }

  /* 工具激活且触屏没有悬停点时，沿用已选地块做预览，保证单指也能看到虚影 */
  if (st.tool !== 'select' && st.tool !== 'demolish' && st.tool !== 'tzone' && !st.hover && st.selected) {
    st.hover = st.selected;
  }

  /* 预览条、地块详情、概况面板都画在按钮之下层（按钮最后绘制） */
  if (this.panelOpen) drawOverview(ctx, w, pad, layerY + 34, st, emp, sat);
  else drawTileCard(ctx, w, pad, layerY + 34, st);
  drawPreviewChip(ctx, w, pad, topToolY - 30, st);

  this.commit();
  this.btns.forEach(b => this._button(ctx, b));
  if (this.drawerOpen) {
    this.drawDrawer(ctx, w, h, topPad, safeBottom, actions);
    return;
  }

  // toast
  this._toastBadge(ctx, w, h);
  ctx.restore();
};

/* 更多工具抽屉：矿井 / 旅游区 / 旅游建筑 / 分类工厂 / 贷款 */
Ui.prototype.drawDrawer = function (ctx, w, h, topPad, safeBottom, actions) {
  const px = 12, py = topPad + 52, pw = w - 24;
  const ph = Math.min(h - py - safeBottom - 16, 380);
  const n0 = this.next.length;
  this.add('dr-dim', 0, 0, w, h, '', () => { this.drawerOpen = false; }, { bare: true });
  ctx.save();
  ctx.fillStyle = 'rgba(3,8,12,.62)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(9,19,27,.98)';
  roundRect(ctx, px, py, pw, ph, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(226,180,95,.45)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold; ctx.font = 'bold 13px sans-serif';
  ctx.fillText('更多工具', px + 12, py + 20);
  this.add('dr-close', px + pw - 34, py + 6, 26, 26, '×', () => { this.drawerOpen = false; }, { fontSize: 15 });
  const items = [
    ['mine', '矿井'], ['tzone', '旅游区'], ['farm', '农场'], ['lookout', '观景台'],
    ['beach', '浴场'], ['homestay', '民宿'], ['hotel', '酒店'],
    ['lighthouse', '灯塔'], ['steel', '炼钢厂'], ['copper', '炼铜厂'],
    ['refinery', '炼油厂'], ['materials', '建材厂'], ['machinery', '机械厂'],
    ['food', '食品厂'], ['textile', '纺织厂'], ['chemical', '化工厂'],
    ['warehouse', '仓库'], ['__loan', '贷款'], ['__bill', '完整账单']
  ];
  const cols = 3, gap = 6;
  const bw = Math.floor((pw - 24 - (cols - 1) * gap) / cols), bh = 32;
  let x0 = px + 12, y0 = py + 38;
  items.forEach(function (it, i) {
    const cx = x0 + (i % cols) * (bw + gap), cy = y0 + Math.floor(i / cols) * (bh + gap);
    if (it[0] === '__loan') {
      this.add('dr-loan', cx, cy, bw, bh, it[1], () => { this.drawerOpen = false; this.loansOpen = true; }, { fontSize: 11.5 });
    } else if (it[0] === '__bill') {
      this.add('dr-bill', cx, cy, bw, bh, it[1], () => { this.drawerOpen = false; this.billOpen = true; }, { fontSize: 11.5 });
    } else {
      this.add('dr-' + it[0], cx, cy, bw, bh, it[1], () => { this.drawerOpen = false; actions.tool(it[0]); }, { fontSize: 11.5 });
    }
  }, this);
  ctx.restore();
  this.commit();
  this.next.slice(n0).forEach(b => this._button(ctx, b));
};

/* 贷款 / 市政债券面板（Canvas） */
Ui.prototype.drawLoans = function (ctx, w, h, topPad, safeBottom, state) {
  const st = state || CM.game.state;
  if (!st) { this.loansOpen = false; return; }
  CM.sim.ensureOffers(st);
  const pw = Math.min(w - 32, 520), px = Math.round((w - pw) / 2), py = Math.max(topPad + 54, h * 0.16);
  const avail = h - py - safeBottom - 20;
  const offers = st.loanOffers || [], loans = st.loans || [];
  let debt = 0;
  loans.forEach(function (l) { debt += l.remaining || 0; });
  const monthly = CM.sim.loanMonthly(st);
  const rows = offers.length + loans.length;
  const ph = Math.min(avail, 110 + rows * 44 + 46);
  const n0 = this.next.length;
  this.add('ln-dim', 0, 0, w, h, '', () => { this.loansOpen = false; }, { bare: true });
  ctx.save();
  ctx.fillStyle = 'rgba(3,8,12,.66)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(9,19,27,.98)';
  roundRect(ctx, px, py, pw, ph, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(226,180,95,.45)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold; ctx.font = 'bold 14px sans-serif';
  ctx.fillText('贷款 / 市政债券', px + 14, py + 22);
  this.add('ln-close', px + pw - 38, py + 8, 30, 30, '×', () => { this.loansOpen = false; }, { fontSize: 16 });
  ctx.fillStyle = COLORS.muted; ctx.font = '10.5px sans-serif';
  ctx.fillText('额度 ' + CM.money(st.creditLimit || 0) + ' · 欠款 ' + CM.money(debt) + ' · 月供 ' + CM.money(Math.round(monthly)) + '/月', px + 14, py + 44);
  let y = py + 58;
  if (st.mode === 'sandbox') {
    ctx.fillStyle = COLORS.text; ctx.font = '11px sans-serif';
    ctx.fillText('沙盒模式资金无限，不需要贷款。', px + 14, y + 12);
  } else {
    ctx.fillStyle = COLORS.text; ctx.font = '11px sans-serif';
    ctx.fillText('本期限报价（每 ' + CM.LOAN.periodDays + ' 天刷新）', px + 14, y + 6);
    y += 16;
    offers.forEach(function (o) {
      const pay = Math.round(o.amount / o.term + o.amount * o.rate);
      this.add('ln-offer-' + o.id, px + 12, y, pw - 24, 40, '借款 ' + CM.money(o.amount),
        () => {
          if (CM.sim.takeLoan(st, o.id)) { this.toast('已放款 ' + CM.money(o.amount)); CM.ui.refresh && CM.ui.refresh(st); }
          else this.toast('无法借款（已达上限或报价失效）');
        },
        { fontSize: 12, sub: o.term + ' 个月 · 月利率 ' + (o.rate * 100).toFixed(2) + '% · 月供 ' + CM.money(pay) });
      y += 44;
    }, this);
    if (!offers.length) { ctx.fillStyle = COLORS.muted; ctx.font = '11px sans-serif'; ctx.fillText('暂无可借额度', px + 14, y + 8); y += 24; }
    if (loans.length) {
      ctx.fillStyle = COLORS.text; ctx.font = '11px sans-serif';
      ctx.fillText('未还清贷款（' + loans.length + '/' + CM.LOAN.maxLoans + '）', px + 14, y + 6);
      y += 16;
      loans.forEach(function (l) {
        this.add('ln-repay-' + l.id, px + 12, y, pw - 24, 40, '提前还清 ' + CM.money(Math.round(l.remaining)),
          () => {
            if (CM.sim.repayLoan(st, l.id)) { this.toast('已提前还清'); CM.ui.refresh && CM.ui.refresh(st); }
            else this.toast('金库不足，无法还清');
          },
          { fontSize: 12, sub: '还有 ' + l.monthsLeft + ' 个月 · 月利率 ' + (l.rate * 100).toFixed(2) + '%' });
        y += 44;
      }, this);
    }
  }
  ctx.restore();
  this.next.slice(n0).forEach(b => this._button(ctx, b));
};

/* 完整账单面板（Canvas）：收入 / 支出 / 结余 / 今日产业逐项 */
Ui.prototype.drawBill = function (ctx, w, h, topPad, safeBottom, state) {
  const st = state || CM.game.state;
  if (!st) { this.billOpen = false; return; }
  const pw = Math.min(w - 28, 520), px = Math.round((w - pw) / 2), py = Math.max(topPad + 54, h * 0.1);
  const avail = h - py - safeBottom - 16;
  const ph = Math.min(avail, 404);
  const n0 = this.next.length;
  this.add('bl-dim', 0, 0, w, h, '', () => { this.billOpen = false; }, { bare: true });
  ctx.save();
  ctx.fillStyle = 'rgba(3,8,12,.66)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(9,19,27,.98)';
  roundRect(ctx, px, py, pw, ph, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(226,180,95,.45)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold; ctx.font = 'bold 14px sans-serif';
  ctx.fillText('完整账单', px + 14, py + 22);
  this.add('bl-close', px + pw - 38, py + 8, 30, 30, '×', () => { this.billOpen = false; }, { fontSize: 16 });

  const cal = CM.sim.calendar(st.day);
  const tax = st.taxRate || 0.1;
  const sat = st.satisfaction || 0;
  const revRes = (st.pop || 0) * 90 * tax * (0.72 + 0.28 * sat / 100);
  const revBiz = (st.jobs || 0) * 130 * tax;
  const roadsN = (st.tiles || []).filter(function (t) { return t.road; }).length;
  const roadUp = roadsN * CM.COST.roadUpkeep;
  const tradeIncome = st.tradeIncome || 0;
  const satF = Math.max(0, Math.min(1, (sat - 20) / 60));
  const tourCap = st.tourCap || 0, scenic = st.scenic || 0;
  const tourVisitors = (tourCap > 0 && scenic > 0)
    ? Math.min(tourCap, Math.floor(scenic * 1.5 * (0.4 + 0.6 * satF))) : 0;
  const tourIncome = tourVisitors * 12 * 30;
  const loanMonthly = Math.round(CM.sim.loanMonthly(st));
  const revenue = revRes + revBiz + tradeIncome + tourIncome;
  let debt = 0;
  (st.loans || []).forEach(function (l) { debt += l.remaining || 0; });

  /* 运营中建筑维护构成与停摆数量（按当前运营建筑实时汇总） */
  const upMap = {};
  let stoppedN = 0, bldUp = 0;
  (st.tiles || []).forEach(function (t) {
    const b = t.building;
    if (!b || b.kind === 'cityhall') return;
    if (!b.active) { stoppedN++; return; }
    const d = CM.bdef(b.kind);
    if (!d || !d.upkeep) return;
    if (!upMap[b.kind]) upMap[b.kind] = { name: d.name, count: 0, sum: 0 };
    upMap[b.kind].count++;
    upMap[b.kind].sum += d.upkeep;
    bldUp += d.upkeep;
  });
  const upkeep = roadUp + bldUp;
  const net = revenue - upkeep - loanMonthly;
  const upParts = Object.keys(upMap).map(function (k) {
    return upMap[k].name + '×' + upMap[k].count + ' ' + CM.money(upMap[k].sum);
  });

  function flows(obj, dict) {
    const parts = [];
    for (const k in obj) {
      if (obj[k] > 0.05) parts.push((dict[k] ? dict[k].name : k) + ' ' + obj[k].toFixed(1));
    }
    return parts.join('、') || '—';
  }
  function sg(v) { return (v >= 0 ? '+' : '-') + CM.money(Math.abs(v)); }

  ctx.font = '10px sans-serif';
  ctx.fillStyle = COLORS.muted;
  ctx.fillText('第 ' + cal.year + ' 年 ' + cal.month + ' 月 ' + cal.day + ' 日 · ' +
    (st.mode === 'sandbox' ? '沙盒模式（测算）' : '经营模式 · 税率 ' + Math.round(tax * 100) + '%'), px + 14, py + 43);

  const rows = [
    ['收入 · 人口税', '+' + CM.money(revRes), '#9fe6bc'],
    ['收入 · 岗位税', '+' + CM.money(revBiz), '#9fe6bc'],
    ['收入 · 贸易净额（月化）', sg(tradeIncome), tradeIncome >= 0 ? '#9fe6bc' : COLORS.danger],
    ['　今日销售 / 外购', '+' + CM.money(st.tradeRevenue || 0) + ' / -' + CM.money(st.tradeCost || 0), COLORS.text],
    ['　今日贸易净额', sg((st.tradeRevenue || 0) - (st.tradeCost || 0)), ((st.tradeRevenue || 0) - (st.tradeCost || 0)) >= 0 ? '#9fe6bc' : COLORS.danger],
    ['收入 · 旅游（' + tourVisitors + ' 游客）', '+' + CM.money(tourIncome), '#9fe6bc'],
    ['收入合计', '+' + CM.money(revenue), COLORS.gold],
    ['支出 · 道路维护（' + roadsN + ' 格）', '-' + CM.money(roadUp), COLORS.danger],
    ['支出 · 建筑维护', '-' + CM.money(bldUp), COLORS.danger],
    ['　维护构成', upParts.length ? upParts.join(' · ') : '—', COLORS.muted],
    ['支出 · 贷款月供', '-' + CM.money(loanMonthly), COLORS.danger],
    ['支出合计', '-' + CM.money(upkeep + loanMonthly), COLORS.gold],
    ['月净额', sg(net), net >= 0 ? '#9fe6bc' : COLORS.danger],
    ['金库 / 贷款余额', CM.money(st.money) + (debt > 0 ? ' / ' + CM.money(debt) : ''), st.money < 0 ? COLORS.danger : COLORS.text],
    ['今日开采', flows(st.dailyMined || {}, CM.ORE), COLORS.text],
    ['今日加工', flows(st.dailyMade || {}, CM.GOODS), COLORS.text],
    ['景观分 / 游客 / 接待', Math.round(scenic) + ' / ' + tourVisitors + ' / ' + Math.round(tourCap), COLORS.text]
  ];
  if (stoppedN > 0) rows.push(['停摆建筑（不计维护）', stoppedN + ' 座', COLORS.muted]);
  let y = py + 64;
  const rowH = Math.max(13, Math.min(18, Math.floor((py + ph - 50 - y) / rows.length)));
  rows.forEach(function (r) {
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.muted;
    ctx.font = '10.5px sans-serif';
    ctx.fillText(r[0], px + 14, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = r[2];
    ctx.font = '10.5px sans-serif';
    const maxW = pw - 120;
    let val = r[1];
    while (ctx.measureText(val).width > maxW && val.length > 4) val = val.slice(0, -2) + '…';
    ctx.fillText(val, px + pw - 14, y);
    y += rowH;
  });
  ctx.restore();
  this.add('bl-ok', px + 14, py + ph - 38, pw - 28, 28, '关闭', () => { this.billOpen = false; }, { fontSize: 12 });
  this.next.slice(n0).forEach(b => this._button(ctx, b));
};

module.exports = Ui;
