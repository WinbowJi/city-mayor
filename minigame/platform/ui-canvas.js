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

Ui.prototype.reset = function () { this.btns = []; };

Ui.prototype.add = function (id, x, y, w, h, label, onTap, opt) {
  this.btns.push({ id, x, y, w, h, label, onTap, opt: opt || {} });
  return this;
};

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
  ctx.save();
  if (o.primary) {
    ctx.fillStyle = 'rgba(226,180,95,.92)';
  } else if (o.active) {
    ctx.fillStyle = 'rgba(226,180,95,.22)';
  } else {
    ctx.fillStyle = 'rgba(255,255,255,.08)';
  }
  roundRect(ctx, b.x, b.y, b.w, b.h, 9);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = o.primary ? 'rgba(226,180,95,.95)' : (o.active ? 'rgba(226,180,95,.7)' : COLORS.line);
  ctx.stroke();
  ctx.fillStyle = o.primary ? '#1c1405' : COLORS.text;
  ctx.textBaseline = 'middle';
  if (o.sub) {
    const maxW = b.w - (o.right ? 78 : 24);
    ctx.textAlign = 'left';
    ctx.font = (o.fontSize || 13) + 'px sans-serif';
    ctx.fillText(fitText(ctx, b.label, maxW), b.x + 12, b.y + 15);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '10px sans-serif';
    ctx.fillText(fitText(ctx, o.sub, maxW), b.x + 12, b.y + b.h - 13);
    if (o.right) {
      ctx.textAlign = 'right';
      ctx.fillStyle = o.rightDanger ? COLORS.danger : COLORS.gold;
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

/* ---------- 开始界面 ---------- */
Ui.prototype.drawStart = function (ctx, w, h, worlds, actions, icon, page) {
  this.reset();
  ctx.save();
  ctx.fillStyle = '#081118';
  ctx.fillRect(0, 0, w, h);

  let y = h * 0.09;
  if (icon && icon.width) {
    const s = Math.min(92, w * 0.24);
    ctx.drawImage(icon, (w - s) / 2, y, s, s);
    y += s + 10;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.gold;
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('我的城市', w / 2, y + 20);
  y += 44;
  ctx.fillStyle = COLORS.muted;
  ctx.font = '13px sans-serif';
  ctx.fillText('海中央的一座小岛，大小形状由种子决定', w / 2, y);
  y += 24;

  const list = worlds || [];
  const PER = 3;
  const totalPages = Math.max(1, Math.ceil(list.length / PER));
  const pg = Math.min(Math.max(Math.floor(page || 0), 0), totalPages - 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.text;
  ctx.font = '12px sans-serif';
  ctx.fillText('世界列表', 24, y + 8);
  if (totalPages > 1) {
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.muted;
    ctx.font = '10px sans-serif';
    ctx.fillText('第 ' + (pg + 1) + ' / ' + totalPages + ' 页', w - 24, y + 8);
    ctx.textAlign = 'left';
  }
  y += 20;
  if (list.length) {
    const start = pg * PER;
    const end = Math.min(start + PER, list.length);
    for (let i = start; i < end; i++) {
      const s = list[i];
      const broken = !s.exists || s.desc === '存档损坏' || s.desc === '空存档位';
      this.add('world-' + s.id, 24, y, w - 48, 44, (s.isCurrent ? '● ' : '') + s.name,
        broken ? () => actions.removeBroken(s.id) : () => actions.world(s.id),
        { active: s.isCurrent, fontSize: 13, sub: shortWorldDesc(s),
          right: broken ? '损坏' : '进入', rightDanger: broken });
      y += 50;
    }
    if (totalPages > 1) {
      const pw = (w - 48 - 10) / 2;
      const hasPrev = pg > 0;
      const hasNext = pg < totalPages - 1;
      const singleX = (w - pw) / 2;
      if (hasPrev) this.add('prev-page', hasNext ? 24 : singleX, y, pw, 40, '上一页', () => actions.page(-1), { fontSize: 12 });
      if (hasNext) this.add('next-page', hasPrev ? 24 + pw + 10 : singleX, y, pw, 40, '下一页', () => actions.page(1), { fontSize: 12 });
      y += 48;
    }
  } else {
    ctx.fillStyle = COLORS.muted;
    ctx.font = '12px sans-serif';
    ctx.fillText('还没有世界，创建第一个吧', 24, y + 8);
    y += 28;
  }

  const bw = 150, bh = 46, gap = 14;
  const totalW = bw * 2 + gap;
  const x0 = (w - totalW) / 2;
  const by = Math.max(y + 14, h * 0.64);
  this.add('mode-manage', x0, by, bw, bh, '经营模式', actions.manage, { primary: true, fontSize: 15 });
  this.add('mode-sandbox', x0 + bw + gap, by, bw, bh, '沙盒模式', actions.sandbox, { fontSize: 15 });
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.muted;
  ctx.font = '11px sans-serif';
  ctx.fillText('创建即生成世界存档，下次从上面的世界列表进入', w / 2, by + bh + 18);
  this.btns.forEach(b => this._button(ctx, b));
  this._toastBadge(ctx, w, h, h - 86);
  ctx.restore();
};

/* ---------- 游戏内 HUD + 工具栏 ---------- */
Ui.prototype.drawHud = function (ctx, w, h, st, hud, actions) {
  this.reset();
  const pad = 10;
  const topPad = Math.max(pad, (CM.env.safeTop || 0) + 6);
  const safeBottom = Math.max(0, CM.env.safeBottom || 0);
  // 顶部信息条
  const cal = CM.sim.calendar(st.day);
  const chips = [
    this.shortMoney(st.money, w), '人口 ' + Math.round(st.pop || 0),
    '第 ' + cal.year + ' 年 ' + cal.month + ' 月', CM.sim.clockText(st.tOfDay)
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

  // 速度按钮（右上）
  const speeds = [{ v: 0, l: '暂停' }, { v: 1, l: '1×' }, { v: 2, l: '2×' }, { v: 4, l: '4×' }, { v: 8, l: '8×' }, { v: 16, l: '16×' }];
  const sw = 42, sh = 28, sgap = 5;
  let sx = w - pad - speeds.length * (sw + sgap) + sgap;
  const sy = topPad + chipH + 8;
  speeds.forEach(sp => {
    this.add('speed-' + sp.v, sx, sy, sw, sh, sp.l, () => actions.speed(sp.v), { active: st.speed === sp.v, fontSize: 11 });
    sx += sw + sgap;
  });

  // 底部工具栏（横向）：住宅/商业/工业各一个按钮，重复点击在低/中/高三档间循环
  this.resCycle = this.resCycle || { R: 0, C: 0, I: 0 };
  const RES_SHORT = {
    R1: '低层宅', R2: '多层宅', R3: '高层宅',
    C1: '商铺', C2: '超市', C3: '综合体',
    I1: '小厂', I2: '仓库', I3: '园区'
  };
  const resGroups = [
    { zone: 'R', label: '住宅' }, { zone: 'C', label: '商业' }, { zone: 'I', label: '工业' }
  ].map(function (g) {
    const ids = CM.ZONE_LEVELS[g.zone];
    const kind = ids[this.resCycle[g.zone]];
    return { id: kind, name: CM.RES[kind].name, short: RES_SHORT[kind], cost: CM.RES[kind].cost,
      active: ids.indexOf(st.tool) >= 0,
      onTap: function (self) {
        const cur = ids.indexOf(st.tool);
        if (cur >= 0) self.resCycle[g.zone] = (cur + 1) % ids.length;
        const kind = ids[self.resCycle[g.zone]];
        const d = CM.RES[kind];
        self.toast(d.name + ' · ' + (d.cap ? d.cap + ' 户' : d.jobs + ' 岗位') + ' · ' + CM.money(d.cost));
        actions.tool(kind);
      } };
  }, this);
  const toolsTop = [
    { id: 'select', name: '查看' }, { id: 'clear', name: '开荒' }, { id: 'road', name: '道路' },
    { id: 'reclaim', name: '填海' }
  ];
  const th = 40, tgap = 6;
  const ty2 = h - safeBottom - th - 56;
  const addTool = (t, x, y, width) => {
    const label = t.short && width < 76 ? t.short : t.name;
    if (t.onTap) {
      this.add('tool-' + t.id, x, y, width, th, label, () => t.onTap(this),
        { active: t.active, fontSize: 12, sub: CM.money(t.cost) });
    } else {
      this.add('tool-' + t.id, x, y, width, th, label, () => actions.tool(t.id),
        { active: st.tool === t.id, fontSize: 12 });
    }
  };

  if (w >= 520) {
    /* 宽屏单行 */
    const tools = [toolsTop[0], toolsTop[1], toolsTop[2], resGroups[0], resGroups[1], resGroups[2], toolsTop[3]];
    const tw = 64;
    const totalTW = tools.length * tw + (tools.length - 1) * tgap;
    let tx = Math.max(pad, (w - totalTW) / 2);
    tools.forEach(t => { addTool(t, tx, ty2, tw); tx += tw + tgap; });
  } else {
    /* 窄屏两行：上排四个基础工具，下排三个建筑循环按钮 */
    const row1Y = ty2 - th - tgap;
    const tw = Math.floor((w - pad * 2 - 3 * tgap) / 4);
    let tx = Math.max(pad, (w - (4 * tw + 3 * tgap)) / 2);
    toolsTop.forEach(t => { addTool(t, tx, row1Y, tw); tx += tw + tgap; });
    const row2Total = 3 * tw + 2 * tgap;
    tx = Math.max(pad, (w - row2Total) / 2);
    resGroups.forEach(t => { addTool(t, tx, ty2, tw); tx += tw + tgap; });
  }

  // 右下：存档按钮
  this.add('saves', w - pad - 84, h - safeBottom - 48, 74, 36, '存档', actions.saves, { fontSize: 13 });

  this.btns.forEach(b => this._button(ctx, b));

  // toast
  this._toastBadge(ctx, w, h);
  ctx.restore();
};

module.exports = Ui;
