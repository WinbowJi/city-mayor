const { CM } = require('./cm.js');
/* ===== 模拟：覆盖、连通、人口、经济、满意度（按天推进） ===== */
(function (CM) {
  'use strict';

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function bdef(b) { return CM.bdef(b.kind); }

  /* ---------- 覆盖与连通 ---------- */
  function recompute(st) {
    const tiles = st.tiles;
    const W = st.W;
    let i, t;

    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      t.cov = {};
      t.access = false;
      t.roadConn = false;
      t.pollution = 0;
      t.value = 0;
    }

    /* 1. 道路连通（从市政厅出发） */
    const hall = CM.tileAt(st, st.hall.x, st.hall.y);
    const q = [];
    const seen = {};
    function seed(t2) {
      if (!t2 || !t2.road) return;
      const id = t2.y * W + t2.x;
      if (seen[id]) return;
      seen[id] = 1; t2.roadConn = true; t2.access = true; q.push(t2);
    }
    for (i = 0; i < 4; i++) seed(CM.tileAt(st, hall.x + DIRS[i][0], hall.y + DIRS[i][1]));
    hall.access = true;
    while (q.length) {
      const cur = q.shift();
      for (i = 0; i < 4; i++) {
        const o = CM.tileAt(st, cur.x + DIRS[i][0], cur.y + DIRS[i][1]);
        if (o && o.road) {
          const id = o.y * W + o.x;
          if (!seen[id]) { seen[id] = 1; o.roadConn = true; o.access = true; q.push(o); }
        }
      }
    }

    /* 2. 公共服务覆盖（设施必须挨着已连通道路才起作用）
     *    基础覆盖 = 以设施为中心的圆形半径；
     *    沿路覆盖 = 服务顺着连通道路再送达 roadRange 格，沿途道路和两侧地块
     *              都算覆盖到（服务车辆沿路上门），所以路网也决定服务效率。 */
    let roads = 0, trees = 0, parks = 0, sea = 0, reclaimed = 0, land = 0;
    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      if (t.road) roads++;
      if (t.terrain === 'sea') { sea++; continue; }
      land++;
      if (t.terrain === 'reclaimed') reclaimed++;
      if (t.terrain === 'forest' && !t.cleared && !t.building) trees++;
      const b = t.building;
      if (!b) continue;
      const d = bdef(b);
      if (!d) continue;
      /* 公共设施（或挖到地下水的矿井）提供覆盖；需要挨着连通道路 */
      let svcKey = d.svc || null;
      let radius = d.radius || 0;
      let rr = d.svc ? CM.roadRangeOf(d) : 0;
      if (b.kind === 'mine') CM.ensureDeposit(st, t);
      if (b.kind === 'mine' && t.deposit && CM.depositTypes(t.deposit).indexOf('groundwater') >= 0) {
        svcKey = 'water'; radius = 5; rr = 8;
      }
      if (!svcKey || !radius) continue;
      if (CM.PUB[b.kind] && d.svc === 'park') parks++;

      let acc = false;
      for (let k = 0; k < 4; k++) {
        const o = CM.tileAt(st, t.x + DIRS[k][0], t.y + DIRS[k][1]);
        if (o && o.road && o.roadConn) { acc = true; break; }
      }
      t.access = acc;
      b.active = acc;
      if (!acc) continue;

      /* 基础圆形覆盖 */
      const R2 = radius * radius;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > R2) continue;
          const o = CM.tileAt(st, t.x + dx, t.y + dy);
          if (o) o.cov[svcKey] = true;
        }
      }

      /* 沿连通道路延伸：从设施旁的路上车，逐格沿路扩散。
       * 每走到一个路口，把该格与紧邻四格都纳入覆盖——这样沿街住宅也能享受服务。 */
      if (rr > 0) {
        const q2 = [];
        const seen2 = {};
        const pushRoad = (o, dist) => {
          if (!o || !o.road || !o.roadConn || o.terrain === 'sea') return;
          const id = o.y * W + o.x;
          if (seen2[id]) return;
          seen2[id] = 1;
          q2.push({ t: o, dist: dist });
        };
        for (let k = 0; k < 4; k++) {
          pushRoad(CM.tileAt(st, t.x + DIRS[k][0], t.y + DIRS[k][1]), 1);
        }
        let qi = 0;
        while (qi < q2.length) {
          const cur = q2[qi++];
          cur.t.cov[svcKey] = true;
          for (let k = 0; k < 4; k++) {
            const o = CM.tileAt(st, cur.t.x + DIRS[k][0], cur.t.y + DIRS[k][1]);
            if (o && o.terrain !== 'sea') o.cov[svcKey] = true;
          }
          if (cur.dist >= rr) continue;
          for (let k = 0; k < 4; k++) {
            pushRoad(CM.tileAt(st, cur.t.x + DIRS[k][0], cur.t.y + DIRS[k][1]), cur.dist + 1);
          }
        }
      }
    }

    /* 3. 私人建筑（住宅/商业/工厂/矿井/旅游）运转状态与统计 */
    let cap = 0, jobs = 0, jobsC = 0, jobsI = 0, resN = 0, ciN = 0, polSources = 0, units = 0, tourCap = 0;
    const rateUnit = { water: 0, power: 0, police: 0, fire: 0, school: 0, health: 0, culture: 0, park: 0, waste: 0 };

    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      const b = t.building;
      if (!b) continue;
      const d = bdef(b);
      if (!d) continue;
      if (b.kind === 'cityhall') { b.active = true; continue; }
      if (!CM.isPrivate(b.kind)) continue;   // 公共设施已在上一轮处理

      let acc = false;
      for (let k = 0; k < 4; k++) {
        const o = CM.tileAt(st, t.x + DIRS[k][0], t.y + DIRS[k][1]);
        if (o && o.road && o.roadConn) { acc = true; break; }
      }
      t.access = acc;
      b.active = acc && !!t.cov.power && !!t.cov.water;
      if (b.kind === 'mine') CM.ensureDeposit(st, t);
      if (b.kind === 'mine' && t.deposit && !CM.depositAlive(t.deposit)) b.active = false;

      if (b.active) {
        if (d.cap) { cap += d.cap; resN++; units++; }
        if (d.jobs) {
          jobs += d.jobs; ciN++; units++;
          if (CM.RES[b.kind] && CM.RES[b.kind].zone === 'C') jobsC += d.jobs;
          else if (CM.TOUR[b.kind]) jobsC += d.jobs;
          else if (CM.IND[b.kind] || b.kind === 'mine') jobsI += d.jobs;
        }
        if (d.tcap) tourCap += d.tcap;
        const w = (d.cap || d.jobs || d.tcap || 1);
        for (const k in rateUnit) if (t.cov[k]) rateUnit[k] += w;
        if (d.pol) polSources += d.pol;
      }
    }

    const svcRates = {};
    const unitsDen = Math.max(units, 1);
    for (const k in rateUnit) svcRates[k] = units ? CM.clamp(rateUnit[k] / unitsDen, 0, 1) : 0;

    /* 4. 局部污染与地价 */
    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      const b = t.building;
      if (b && b.active && CM.isPrivate(b.kind)) {
        const bd = CM.bdef(b.kind);
        if (bd && bd.pol) {
          const pol = bd.pol;
          const rad = 3;
          for (let dy = -rad; dy <= rad; dy++) {
            for (let dx = -rad; dx <= rad; dx++) {
              const dd = Math.sqrt(dx * dx + dy * dy);
              if (dd > rad) continue;
              const o = CM.tileAt(st, t.x + dx, t.y + dy);
              /* 污染会飘过海面，但海面不计入地价 */
              if (o && o.terrain !== 'sea') o.pollution += pol * 2 * (1 - dd / rad);
            }
          }
        }
      }
      const p = t.building && CM.PUB[t.building.kind];
      if (p && p.svc === 'park' && t.building.active) {
        const rad = p.radius <= 4 ? 2 : 4;
        for (let dy = -rad; dy <= rad; dy++) {
          for (let dx = -rad; dx <= rad; dx++) {
            const o = CM.tileAt(st, t.x + dx, t.y + dy);
            if (o && o.terrain !== 'sea') o.pollution = Math.max(0, o.pollution - (rad > 2 ? 5 : 3));
          }
        }
      }
    }

    /* 城市污染指数：取已开发地块（口径与污染图层一致）的平均局部污染。
     * 不按全岛平均，否则大面积未开发地会把指数稀释到恒为 0，
     * 顶部污染指示与 wellbeing 的污染惩罚将完全失效。 */
    let polSum = 0, polN = 0;
    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      if (t.terrain === 'sea') { t.value = 0; continue; }
      const dist = Math.abs(t.x - st.hall.x) + Math.abs(t.y - st.hall.y);
      let v = 22 + Math.max(0, 12 - dist) * 3;
      let sc = 0;
      for (const k in t.cov) if (t.cov[k]) sc++;
      v += sc * 4;
      v -= t.pollution * 1.1;
      if (t.road) v -= 3;
      /* 临海地价加成：沙滩、填海地、靠海的住宅最贵 */
      if (t.coast) v += 16;
      if (t.terrain === 'beach') v += 4;
      t.value = Math.round(CM.clamp(v, 6, 180));
      if (t.cleared || t.road || t.building) { polSum += t.pollution; polN++; }
    }
    st.pollution = polN ? Math.round(CM.clamp(polSum / polN, 0, 100)) : 0;

    /* 5. 旅游景观分：旅游区地块的自然/配套条件 + 运营中的旅游建筑加成 */
    let scenicSum = 0;
    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      t.scenic = 0;
      if (t.terrain === 'sea' || !t.tzone) continue;
      let sc = 1;
      if (t.coast) sc += 3;
      if (t.terrain === 'beach') sc += 2;
      if (t.terrain === 'forest' && !t.cleared && !t.building) sc += 2;
      if (t.terrain === 'hill' && !t.cleared && !t.building) sc += 2;
      if (t.cov.park) sc += 1;
      if (t.cov.culture) sc += 2;
      sc -= t.pollution * 0.15;
      sc = CM.clamp(sc, 0, 10);
      t.scenic = Math.round(sc * 10);
      scenicSum += sc;
    }
    for (i = 0; i < tiles.length; i++) {
      t = tiles[i];
      const b = t.building;
      if (!b || !b.active || !CM.TOUR[b.kind]) continue;
      scenicSum += CM.TOUR[b.kind].scenic || 0;
    }
    st.scenic = Math.round(scenicSum);
    st.tourCap = tourCap;

    st.summary = {
      cap: cap, jobs: jobs, resN: resN, ciN: ciN, roads: roads,
      trees: trees, parks: parks, sea: sea, land: land, reclaimed: reclaimed,
      coastLand: st.coastLand || 0,
      polSources: polSources, svcRates: svcRates,
      tourCap: tourCap, scenic: st.scenic,
      jobsC: jobsC, jobsI: jobsI
    };
    st.capacity = cap;
    st.jobs = jobs;
    st.green = land > 0 ? Math.round(CM.clamp((trees + parks) / land * 100, 0, 100)) : 0;
    st.landArea = land;
    st.seaArea = sea;
    st.reclaimedCount = reclaimed;
  }

  /* ---------- 生产：矿井开采 → 工厂加工（库存优先，不足市价外购）→ 当日卖出 ---------- */
  function production(st) {
    const stock = {};
    const daily = { mined: {}, made: {}, revenue: 0, cost: 0 };
    const warehouses = [];
    let i, t, b;
    for (i = 0; i < st.tiles.length; i++) {
      t = st.tiles[i];
      if (t.building && t.building.kind === 'warehouse' && t.building.active) warehouses.push(t);
    }
    function discount(tile) {
      for (let k = 0; k < warehouses.length; k++) {
        if (Math.abs(warehouses[k].x - tile.x) + Math.abs(warehouses[k].y - tile.y) <= 4) return 0.9;
      }
      return 1;
    }
    const sn = st.seedNum != null ? st.seedNum : CM.seedToNum(st.seed);

    /* 1) 矿井开采：同一矿井下 1～3 种矿脉同时开采，每种产量各有 ±10% 确定性波动；地下水不计入库存（作为供水源） */
    for (i = 0; i < st.tiles.length; i++) {
      t = st.tiles[i];
      b = t.building;
      if (!b || b.kind !== 'mine' || !b.active) continue;
      CM.ensureDeposit(st, t);
      const dep = t.deposit;
      if (!dep) continue;
      CM.normalizeDeposit(dep);
      const types = CM.depositTypes(dep);
      for (let ti = 0; ti < types.length; ti++) {
        const type = types[ti];
        const od = CM.ORE[type];
        if (!od || !od.rate) continue;
        const variance = 0.9 + 0.2 * CM.hash2(t.x, t.y, ((sn + st.day * 17 + 3 + ti * 37) >>> 0));
        const qty = Math.min(dep.ores[type], od.rate * variance);
        dep.ores[type] = Math.max(0, dep.ores[type] - qty);
        stock[type] = (stock[type] || 0) + qty;
        daily.mined[type] = (daily.mined[type] || 0) + qty;
      }
    }

    /* 2) 工厂加工：先跑无原料工厂（农场等），再跑消耗原料的工厂，保证本地原料当天可用；
     *    原料先扣当日库存，缺的按市价外购（物流仓库 4 格内 9 折） */
    for (let pass = 0; pass < 2; pass++) {
      for (i = 0; i < st.tiles.length; i++) {
        t = st.tiles[i];
        b = t.building;
        if (!b || !b.active || !CM.IND[b.kind]) continue;
        const d = CM.IND[b.kind];
        const hasInput = Object.keys(d.inputs).length > 0;
        if ((pass === 0) === hasInput) continue;
        const disc = discount(t);
        for (const k in d.inputs) {
          const need = d.inputs[k];
          const have = Math.min(stock[k] || 0, need);
          if (have > 0) stock[k] -= have;
          const short = need - have;
          if (short > 0) {
            const od = CM.ORE[k] || CM.GOODS[k];
            if (od) daily.cost += short * (od.buy || od.price) * disc;
          }
        }
        /* 农场靠天吃饭：每天产量有 ±10% 的确定性波动（同种子同日同地块稳定） */
        const farmVar = b.kind === 'farm' ? (0.9 + 0.2 * CM.hash2(t.x, t.y, ((sn + st.day * 23 + 11) >>> 0))) : 1;
        for (const k in d.outputs) {
          const qty = d.outputs[k] * farmVar;
          stock[k] = (stock[k] || 0) + qty;
          daily.made[k] = (daily.made[k] || 0) + qty;
        }
      }
    }

    /* 3) 当日剩余原料与全部加工品按市价卖出 */
    for (const k in stock) {
      const qty = stock[k];
      if (qty <= 0) continue;
      const od = CM.ORE[k] || CM.GOODS[k];
      if (od && od.price) daily.revenue += qty * od.price;
    }
    st.tradeRevenue = Math.round(daily.revenue);
    st.tradeCost = Math.round(daily.cost);
    st.tradeNet = st.tradeRevenue - st.tradeCost;
    st.tradeIncome = st.tradeNet * 30;
    st.dailyMined = daily.mined;
    st.dailyMade = daily.made;
    st.stock = {};
  }

  /* ---------- 市政贷款 ---------- */
  function loanLimit(st) {
    if (!st || st.mode === 'sandbox') return 0;
    const base = 50000 + (st.pop || 0) * 1500 + (st.satisfaction || 0) * 800 + Math.max(0, st.net || 0) * 10;
    let out = 0;
    (st.loans || []).forEach(function (l) { out += l.remaining || 0; });
    return Math.max(0, Math.round(Math.min(5000000, base) - out * 0.5));
  }
  function loanMonthly(st) {
    let m = 0;
    (st.loans || []).forEach(function (l) { m += l.principal / l.term + l.remaining * l.rate; });
    return m;
  }
  function ensureOffers(st) {
    if (!Array.isArray(st.loans)) st.loans = [];
    if (st.mode === 'sandbox') { st.loanOffers = []; st.loanPeriod = -1; st.creditLimit = 0; return; }
    st.creditLimit = loanLimit(st);
    const period = Math.floor((Math.max(1, st.day) - 1) / CM.LOAN.periodDays);
    if (st.loanPeriod === period && Array.isArray(st.loanOffers)) return;
    st.loanPeriod = period;
    if (st.creditLimit < 1000) { st.loanOffers = []; return; }
    const sn = st.seedNum != null ? st.seedNum : CM.seedToNum(st.seed);
    const rnd = CM.rng((sn + period * 131 + 7) >>> 0);
    const terms = [12, 24, 36];
    const fracs = [0.5, 0.75, 1];
    const offers = [];
    for (let i = 0; i < CM.LOAN.offerCount; i++) {
      const amount = Math.max(1000, Math.round(st.creditLimit * fracs[i] / 100) * 100);
      const term = terms[Math.floor(rnd() * terms.length)];
      const rate = Math.round((CM.LOAN.minRate + rnd() * (CM.LOAN.maxRate - CM.LOAN.minRate)) * 10000) / 10000;
      offers.push({ id: 'L' + period + '_' + i, amount: amount, term: term, rate: rate });
    }
    st.loanOffers = offers;
  }
  function takeLoan(st, offerId) {
    if (!st || st.mode === 'sandbox') return false;
    ensureOffers(st);
    if ((st.loans || []).length >= CM.LOAN.maxLoans) return false;
    const idx = (st.loanOffers || []).findIndex(function (o) { return o.id === offerId; });
    if (idx < 0) return false;
    const o = st.loanOffers[idx];
    st.loanOffers.splice(idx, 1);
    st.loans.push({ id: o.id, principal: o.amount, remaining: o.amount, rate: o.rate, term: o.term, monthsLeft: o.term });
    st.money += o.amount;
    return true;
  }
  function repayLoan(st, loanId) {
    if (!st || !Array.isArray(st.loans)) return false;
    const idx = st.loans.findIndex(function (l) { return l.id === loanId; });
    if (idx < 0) return false;
    const l = st.loans[idx];
    if (st.mode !== 'sandbox' && st.money < l.remaining) return false;
    if (st.mode !== 'sandbox') st.money -= l.remaining;
    st.loans.splice(idx, 1);
    return true;
  }
  function processLoans(st) {
    if (!Array.isArray(st.loans) || !st.loans.length) return;
    const missed = st.mode !== 'sandbox' && st.money < 0;
    if (missed) st.satisfaction = Math.max(0, st.satisfaction - CM.LOAN.defaultPenalty);
    for (let i = st.loans.length - 1; i >= 0; i--) {
      const l = st.loans[i];
      l.remaining = Math.max(0, l.remaining - l.principal / l.term);
      l.monthsLeft -= 1;
      if (l.monthsLeft <= 0 || l.remaining <= 0.5) st.loans.splice(i, 1);
    }
    if (missed) st.loanDefaults = (st.loanDefaults || 0) + 1;
  }

  /* ---------- 财政 ---------- */
  function economy(st) {
    const s = st.summary;
    const roadUpkeep = s.roads * CM.COST.roadUpkeep;
    let upkeep = roadUpkeep;
    for (let i = 0; i < st.tiles.length; i++) {
      const b = st.tiles[i].building;
      if (!b) continue;
      const d = bdef(b);
      if (d && d.upkeep && b.active) upkeep += d.upkeep;
    }

    const tax = st.taxRate;
    const revRes = st.pop * 90 * tax * (0.72 + 0.28 * st.satisfaction / 100);
    const revBiz = s.jobs * 130 * tax;

    /* 旅游收入（月）：游客量受接待容量、景观分、满意度约束 */
    const tourCap = st.tourCap || 0;
    const satF = CM.clamp((st.satisfaction - 20) / 60, 0, 1);
    const visitors = (tourCap > 0 && st.scenic > 0)
      ? Math.min(tourCap, Math.floor(st.scenic * 1.5 * (0.4 + 0.6 * satF))) : 0;
    st.tourVisitors = visitors;
    st.tourismIncome = visitors * 12 * 30;

    st.loanMonthly = Math.round(loanMonthly(st));
    st.revRes = revRes;
    st.revBiz = revBiz;
    st.upkeepRoads = roadUpkeep;
    st.upkeepBuildings = upkeep - roadUpkeep;
    st.revenue = revRes + revBiz + (st.tradeIncome || 0) + st.tourismIncome;
    st.upkeep = upkeep;
    st.net = st.revenue - upkeep - st.loanMonthly;

    /* 按月结算，摊到每一天 */
    if (st.mode !== 'sandbox') st.money += st.net / CM.DAYS_PER_MONTH;
  }

  /* ---------- 人口与需求 ---------- */
  function population(st) {
    const s = st.summary;
    const labor = st.pop * 0.55;
    st.labor = labor;
    st.employed = Math.min(labor, s.jobs);
    const un = labor > 0.5 ? CM.clamp(1 - s.jobs / labor, 0, 1) : 0;
    st.unemployment = un;

    const cap = s.cap;
    const satF = CM.clamp((st.satisfaction - 25) / 55, 0, 1);
    const satMul = 0.5 + 0.5 * satF;
    const jobsC = s.jobsC || 0, jobsI = s.jobsI || 0;
    const vac = cap > 0 ? Math.max(0, (cap - st.pop) / cap) : 1;

    /* 住宅需求：没有住房 → 100%；空置越多需求越低，接近住满时升高；岗位多而缺人时也提升 */
    if (cap <= 0) {
      st.demandR = 1;
    } else {
      let dR = CM.clamp((0.15 - vac) / 0.15, 0, 1);
      if (st.pop < 26) dR = Math.max(dR, 0.2);
      if (s.jobs > labor * 1.1 && vac > 0.05) dR = Math.max(dR, 0.55);
      st.demandR = CM.clamp(dR * satMul + 0.04, 0, 1);
    }
    /* 商业需求：按“每 4 个居民约需 1 个商业/服务岗位”估算覆盖度，缺商业或失业高时升高，建了商业/服务后立即下降 */
    if (st.pop < 5) {
      st.demandC = jobsC > 0 ? 0.06 : 0.32;
    } else {
      const cover = CM.clamp(jobsC / (st.pop * 0.25), 0, 1.5);
      st.demandC = CM.clamp((1 - Math.min(1, cover)) * 0.85 + un * 0.35, 0, 1);
    }
    /* 工业需求：失业越高越需要岗位；工业岗位已占劳动人口 45% 以上后回落，建工厂后立即下降 */
    if (st.pop < 5) {
      st.demandI = jobsI > 0 ? 0.06 : 0.30;
    } else {
      const indNeed = labor * 0.45;
      const shortI = indNeed > 0 ? CM.clamp((indNeed - jobsI) / indNeed, 0, 1) : 0;
      st.demandI = CM.clamp(un * 0.85 + shortI * 0.35, 0, 1);
    }

    const unEff = un * CM.clamp(labor / 25, 0.2, 1);
    let target = cap * (0.45 + 0.55 * satF) * (1 - CM.clamp(unEff * 0.85, 0, 0.78));
    if (cap > 0 && st.pop < 14) target = Math.max(target, Math.min(cap, 14));

    /* 一天的步长：按差距的 5% 逼近 + 每天固定流入 0.1 人
     * （旧值是 0.004 / 0.012，填满一栋 12 户小楼要一年；现在约一个月）
     * 上限钳在 target，人口不会因为固定流入而超过住宅容量 */
    if (target > st.pop) {
      st.pop = Math.min(target, st.pop + (target - st.pop) * 0.05 + 0.1);
    } else {
      st.pop += (target - st.pop) * 0.012;
    }
    st.pop = Math.max(0, st.pop);
  }

  /* ---------- 私营建筑维护（直接建造后不再有开发商生楼/自动升级） ---------- */
  function development(st) {
    const tiles = st.tiles;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const b = t.building;
      if (!b || !CM.RES[b.kind]) continue;
      if (!b.active) {
        b.idle = (b.idle || 0) + 1;
        if (b.idle > 180) t.building = null;   // 长期停摆 → 荒废
      } else {
        b.idle = 0;
      }
    }
  }

  /* ---------- 满意度 ---------- */
  function wellbeing(st) {
    const s = st.summary;
    const r = s.svcRates;
    let sat = 34;
    sat += r.water * 9 + r.power * 9;
    sat += r.police * 6 + r.fire * 4;
    sat += r.school * 7 + r.health * 6;
    sat += r.culture * 6;
    sat += r.park * 4 + r.waste * 4;

    const un = st.unemployment || 0;
    const laborW = CM.clamp((st.pop * 0.55) / 25, 0.3, 1);
    sat -= un * 30 * laborW * (st.pop < 40 ? 0.6 : 1);
    sat -= st.pollution * 0.3;
    sat -= Math.max(0, st.taxRate - 0.1) * 190;
    sat += Math.min(5, (st.scenic || 0) * 0.04);

    if (st.pop < 1) sat = Math.max(sat, 55);
    sat = CM.clamp(sat, 3, 97);

    /* 满意度按天缓慢趋近目标 */
    st.satisfaction += (sat - st.satisfaction) * 0.014;
    st.satisfaction = CM.clamp(st.satisfaction, 0, 100);
  }

  /* ---------- 一天 ---------- */
  function tick(st) {
    st.day += 1;
    recompute(st);
    production(st);
    economy(st);
    if (st.day % CM.DAYS_PER_MONTH === 0) processLoans(st);
    ensureOffers(st);
    population(st);
    development(st);
    recompute(st);
    wellbeing(st);
  }

  /* ---------- 日历 ---------- */
  function calendar(day) {
    const total = Math.max(1, day);
    const year = Math.floor((total - 1) / (CM.MONTHS_PER_YEAR * CM.DAYS_PER_MONTH)) + 1;
    const month = Math.floor(((total - 1) % (CM.MONTHS_PER_YEAR * CM.DAYS_PER_MONTH)) / CM.DAYS_PER_MONTH) + 1;
    const dom = ((total - 1) % CM.DAYS_PER_MONTH) + 1;
    return { year: year, month: month, day: dom };
  }

  function clockText(tOfDay) {
    const totalMin = Math.floor(tOfDay * 24 * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  /* ---------- 评分（仅用于菜单里的城市概览） ---------- */
  function score(st) {
    const popScore = CM.clamp(st.pop / 400 * 35, 0, 35);
    const satScore = CM.clamp(st.satisfaction / 100 * 30, 0, 30);
    const moneyScore = CM.clamp(Math.max(0, st.money) / 300000 * 20, 0, 20);
    const envScore = CM.clamp(st.green / 100 * 15, 0, 15);
    return Math.round(popScore + satScore + moneyScore + envScore);
  }

  CM.sim = {
    recompute: recompute,
    tick: tick,
    production: production,
    loanLimit: loanLimit,
    loanMonthly: loanMonthly,
    ensureOffers: ensureOffers,
    takeLoan: takeLoan,
    repayLoan: repayLoan,
    calendar: calendar,
    clockText: clockText,
    score: score
  };

})(CM);
