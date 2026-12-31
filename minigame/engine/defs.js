const { CM } = require('./cm.js');
/* ===== 数值与定义 ===== */
(function (CM) {
  'use strict';

  CM.TW = 64;            // 地块宽（等距菱形）
  CM.TH = 32;            // 地块高
  CM.DAY_SECONDS = 300;  // 1× 速度下，一个游戏日 = 300 秒（5 分钟）
  CM.DAYS_PER_MONTH = 30;
  CM.MONTHS_PER_YEAR = 12;
  CM.SPEEDS = [0, 1, 2, 4, 8, 16, 32, 64, 128];
  CM.MAX_SPEED = 100000;   // 自定义倍速上限（超过会导致单帧补算过多天）

  CM.MAP_MIN = 24;
  CM.MAP_MAX = 80;

  /* ---------- 地形 ---------- */
  /* sea=海洋，不可开垦、不可建造，只能填海造陆；
     beach=岛缘沙滩，开垦便宜；reclaimed=填海所得的新陆地，可直接建设 */
  CM.TERRAIN = {
    grass:     { name: '草地',   color: '#679a40', clearCost: 220, land: true,
                 desc: '开阔的天然草场，最容易开垦。' },
    forest:    { name: '林地',   color: '#3f6b30', clearCost: 620, land: true,
                 desc: '成片林木。开垦费更高，砍伐会降低绿地率。' },
    hill:      { name: '缓丘',   color: '#8a9160', clearCost: 880, land: true,
                 desc: '起伏的土丘，需要平整，造价最高。' },
    beach:     { name: '沙滩',   color: '#e3d3a2', clearCost: 180, land: true,
                 desc: '海岸沙滩，开垦便宜；适合做滨海公园与住宅，地价有加成。' },
    reclaimed: { name: '填海地', color: '#c2bda8', clearCost: 0,   land: true,
                 desc: '刚填出来的新陆地，已经平整，可以直接建设。' },
    sea:       { name: '海洋',   color: '#2b6f9c', clearCost: 0,   land: false,
                 desc: '海域。不能开垦或建造，只能填海造陆（必须与已有陆地相邻）。' }
  };

  /* ---------- 填海造陆 ---------- */
  CM.RECLAIM = {
    base: 800,        // 紧邻陆地（深度 0）的造价
    perDepth: 700,    // 每深一格加价
    maxDepth: 6,      // 计价封顶深度
    refund: 0
  };


  /* ---------- 区划 ---------- */
  CM.ZONES = {
    R: { key: 'R', name: '住宅区', color: '#5fd98a', letter: '住', desc: '住宅区。开发商按地价与需求自建：低层住宅楼 → 多层公寓 → 高层住宅。' },
    C: { key: 'C', name: '商业区', color: '#4fb0f0', letter: '商', desc: '商业区。按人流与地价自建：临街商铺 → 小型超市 → 大型综合体。' },
    I: { key: 'I', name: '工业区', color: '#f2b95c', letter: '工', desc: '工业区。按需求自建：小型工厂 → 物流仓库 → 重工业园区，污染随之上升。' }
  };

  /* ---------- 私营建筑（玩家直接选建筑、即时建成） ---------- */
  /* level: 1 低 2 中 3 高；cost=建造造价（另收开荒费）；cap=居住容量；jobs=岗位；pol=污染 */
  CM.RES = {
    R1: { key: 'R1', name: '低层住宅楼', zone: 'R', level: 1, h: 18, cap: 12, cost: 800,  color: '#e6d2b4', roof: '#b4583f', style: 'house',
          desc: '3～4 层的砖混住宅，住 12 户。' },
    R2: { key: 'R2', name: '多层公寓',   zone: 'R', level: 2, h: 34, cap: 36, cost: 2400, color: '#e9e1cf', roof: '#8f8371', style: 'walkup',
          desc: '7～9 层带电梯的公寓，住 36 户。' },
    R3: { key: 'R3', name: '高层住宅',   zone: 'R', level: 3, h: 58, cap: 90, cost: 6000, color: '#dfe6ea', roof: '#8aa0ae', style: 'tower',
          desc: '20 层以上的高层，住 90 户，需要好地段。' },
    C1: { key: 'C1', name: '临街商铺',   zone: 'C', level: 1, h: 16, jobs: 7,  cost: 1000, color: '#87c0d8', style: 'shop',
          desc: '沿街两层小店面，提供 7 个岗位。' },
    C2: { key: 'C2', name: '小型超市',   zone: 'C', level: 2, h: 22, jobs: 18, cost: 3000, color: '#9ec9d8', style: 'supermarket',
          desc: '带停车位的社区超市，18 个岗位。' },
    C3: { key: 'C3', name: '大型综合体', zone: 'C', level: 3, h: 50, jobs: 48, cost: 8000, color: '#a9c8da', style: 'mall',
          desc: '商场＋写字楼，48 个岗位，显著抬高周边地价。' }
  };

  CM.ZONE_LEVELS = { R: ['R1', 'R2', 'R3'], C: ['C1', 'C2', 'C3'], I: ['food', 'steel', 'chemical'] };

  /* 工具栏分组（与 PUB_GROUPS 同一渲染方式） */
  CM.RES_GROUPS = [
    { name: '住宅建筑', items: ['R1', 'R2', 'R3'] },
    { name: '商业建筑', items: ['C1', 'C2', 'C3'] }
  ];

  /* ---------- 地下资源（任意陆地地块都有；种类与储量由种子决定，储量不显示） ---------- */
  /* weight=出现权重；price=卖出价；buy=市价外购价；reserve=[最少,最多] 单位；rate=矿井每天基准产量 */
  CM.ORE = {
    stone:       { key: 'stone',       name: '石矿',   price: 60,   buy: 80,   weight: 26, reserve: [120, 320], rate: 1.6, color: '#9c9a90' },
    groundwater: { key: 'groundwater', name: '地下水', price: 0,    buy: 0,    weight: 18, reserve: [200, 600], rate: 0,   color: '#5f97bb', special: 'water' },
    coal:        { key: 'coal',        name: '煤矿',   price: 90,   buy: 120,  weight: 16, reserve: [100, 280], rate: 1.2, color: '#4d4a46' },
    iron:        { key: 'iron',        name: '铁矿',   price: 140,  buy: 180,  weight: 14, reserve: [90, 240],  rate: 1.0, color: '#8f6d5a' },
    copper:      { key: 'copper',      name: '铜矿',   price: 170,  buy: 220,  weight: 10, reserve: [80, 200],  rate: 0.9, color: '#b0764a' },
    oil:         { key: 'oil',         name: '石油',   price: 180,  buy: 240,  weight: 10, reserve: [70, 180],  rate: 0.8, color: '#3d3a36' },
    gold:        { key: 'gold',        name: '金矿',   price: 1200, buy: 1500, weight: 6,  reserve: [40, 110],  rate: 0.35, color: '#d8b24a' }
  };

  /* ---------- 采矿：统一矿井（盲建，建好后才知道挖到什么；储量永远未知） ---------- */
  CM.MINE = {
    mine: { key: 'mine', name: '矿井', cost: 4500, upkeep: 120, jobs: 16, pol: 8, h: 24, color: '#8c7f68', style: 'mine',
            desc: '建在开荒后的任意陆地上，开采地下矿藏（种类与储量未知，挖完枯竭）；挖到地下水时作为供水源。' }
  };

  /* ---------- 工业：分类工厂 + 炼矿 ---------- */
  /* inputs 不足时按市价外购；outputs 每日产出后按市价卖出；cap=居住容量，tcap=旅游接待容量 */
  CM.IND = {
    steel:     { key: 'steel',     name: '炼钢厂',   cost: 12000, upkeep: 260, jobs: 40, pol: 18, h: 24, color: '#9a8f7c', style: 'factory2',
                 inputs: { iron: 2, coal: 1 }, outputs: { steel: 1.5 }, desc: '铁 + 煤 → 钢材。污染重。' },
    copper:    { key: 'copper',    name: '炼铜厂',   cost: 9000,  upkeep: 180, jobs: 28, pol: 12, h: 20, color: '#a08d7a', style: 'factory',
                 inputs: { copper: 1.5 }, outputs: { copperGoods: 1.2 }, desc: '铜矿 → 铜材。' },
    refinery:  { key: 'refinery',  name: '炼油厂',   cost: 14000, upkeep: 300, jobs: 36, pol: 20, h: 26, color: '#8e8a80', style: 'factory2',
                 inputs: { oil: 2 }, outputs: { fuel: 1.6 }, desc: '石油 → 燃油。污染重。' },
    materials: { key: 'materials', name: '建材厂',   cost: 6000,  upkeep: 110, jobs: 18, pol: 8,  h: 16, color: '#b0a48c', style: 'factory',
                 inputs: { stone: 2 }, outputs: { materials: 1.8 }, desc: '石矿 → 建材。' },
    machinery: { key: 'machinery', name: '机械厂',   cost: 16000, upkeep: 340, jobs: 48, pol: 14, h: 24, color: '#9c9a8e', style: 'factory2',
                 inputs: { steel: 1.5 }, outputs: { machinery: 1 }, desc: '钢材 → 机械。' },
    farm:      { key: 'farm',      name: '农场',     cost: 7000,  upkeep: 120, jobs: 14, pol: 2,  h: 12, color: '#9fb35a', style: 'farm',
                 inputs: {}, outputs: { grain: 1, cotton: 1 }, desc: '种粮食和棉花，供食品厂与纺织厂做原料；需要供水。' },
    food:      { key: 'food',      name: '食品厂',   cost: 9000,  upkeep: 140, jobs: 16, pol: 4,  h: 16, color: '#c8b89a', style: 'factory',
                 inputs: { grain: 1 }, outputs: { food: 0.8 }, desc: '粮食 → 食品，原料不足按市价外购，需要供水。' },
    textile:   { key: 'textile',   name: '纺织厂',   cost: 10000, upkeep: 160, jobs: 22, pol: 5,  h: 16, color: '#c2b6a0', style: 'factory',
                 inputs: { cotton: 1 }, outputs: { textile: 0.8 }, desc: '棉花 → 纺织品，原料不足按市价外购，需要供水。' },
    chemical:  { key: 'chemical',  name: '化工厂',   cost: 11000, upkeep: 220, jobs: 30, pol: 24, h: 22, color: '#8f8f7c', style: 'factory2',
                 inputs: { oil: 1 }, outputs: { chemical: 1.4 }, desc: '石油 → 化工品，污染重，需要供水。' },
    warehouse: { key: 'warehouse', name: '物流仓库', cost: 3500,  upkeep: 70,  jobs: 24, pol: 3,  h: 14, color: '#b0a190', style: 'warehouse',
                 inputs: {}, outputs: {}, boost: true, desc: '不生产货物；给半径 4 格内工厂的外购原料打 9 折。' }
  };

  /* 加工品（工厂产出，按市价自动卖出） */
  CM.GOODS = {
    steel:       { name: '钢材',   price: 420,  buy: 520 },
    copperGoods: { name: '铜材',   price: 380,  buy: 460 },
    fuel:        { name: '燃油',   price: 420,  buy: 520 },
    materials:   { name: '建材',   price: 150,  buy: 190 },
    machinery:   { name: '机械',   price: 900,  buy: 1100 },
    food:        { name: '食品',   price: 130,  buy: 160 },
    textile:     { name: '纺织品', price: 150,  buy: 180 },
    grain:       { name: '粮食',   price: 60,   buy: 80 },
    cotton:      { name: '棉花',   price: 70,   buy: 90 },
    chemical:    { name: '化工品', price: 360,  buy: 440 }
  };

  CM.IND_GROUPS = [
    { name: '冶炼与重工', items: ['steel', 'copper', 'refinery', 'materials', 'machinery'] },
    { name: '农业与原料', items: ['farm'] },
    { name: '轻工制造', items: ['food', 'textile', 'chemical'] },
    { name: '物流', items: ['warehouse'] }
  ];

  /* 旧工业档迁移：I1/I2/I3 → 新工厂 */
  CM.LEGACY_IND = { I1: 'food', I2: 'warehouse', I3: 'steel' };

  /* ---------- 旅游：画旅游区 + 玩家自建旅游建筑 ---------- */
  CM.TOUR = {
    lookout:   { key: 'lookout',   name: '观景台',   cost: 4000,  upkeep: 60,  jobs: 6,  pol: 0, h: 18, color: '#d8c8a0', style: 'lookout', scenic: 8,
                 desc: '旅游区内的观景平台，提供景观分（+8）。' },
    beach:     { key: 'beach',     name: '海滨浴场', cost: 8000,  upkeep: 120, jobs: 14, pol: 0, h: 6,  color: '#e3d3a2', style: 'beachResort', scenic: 6, tcap: 40, coastal: true,
                 desc: '临海旅游设施，接待 40 名游客，景观分 +6。' },
    homestay:  { key: 'homestay',  name: '民宿',     cost: 6000,  upkeep: 80,  jobs: 8,  pol: 1, h: 16, color: '#e6d2b4', style: 'house', scenic: 2, tcap: 25,
                 desc: '小型住宿，接待 25 名游客，景观分 +2。' },
    hotel:     { key: 'hotel',     name: '度假酒店', cost: 18000, upkeep: 320, jobs: 40, pol: 3, h: 38, color: '#e9e1cf', style: 'walkup', scenic: 3, tcap: 120,
                 desc: '大型度假酒店，接待 120 名游客，景观分 +3。' },
    lighthouse:{ key: 'lighthouse',name: '灯塔',     cost: 5000,  upkeep: 50,  jobs: 4,  pol: 0, h: 40, color: '#f0ebe0', style: 'lighthouse', scenic: 5, coastal: true,
                 desc: '临海地标，景观分 +5。' }
  };

  CM.TOUR_GROUPS = [
    { name: '旅游设施（需旅游区）', items: ['lookout', 'beach', 'homestay', 'hotel', 'lighthouse'] }
  ];

  /* 统一建筑定义查询 */
  CM.bdef = function (kind) {
    return CM.RES[kind] || CM.PUB[kind] || CM.IND[kind] || CM.TOUR[kind] || CM.MINE[kind] || null;
  };
  CM.isPrivate = function (kind) {
    return !!(CM.RES[kind] || CM.IND[kind] || CM.TOUR[kind] || CM.MINE[kind]);
  };

  /* ---------- 公共设施（玩家直接建造） ---------- */
  CM.PUB = {
    wind:       { key: 'wind',       name: '风力发电机', cost: 6000,  upkeep: 90,  radius: 5, h: 26, svc: 'power', color: '#d7dee2', style: 'wind',
                  desc: '小型风机，便宜、安静，供电半径 5 格。' },
    substation: { key: 'substation', name: '变电站',     cost: 7000,  upkeep: 130, radius: 6, h: 12, svc: 'power', color: '#b9c2c8', style: 'substation',
                  desc: '把电送进远处街区，供电半径 6 格，沿道路延伸效果强。' },
    power:      { key: 'power',      name: '燃气发电厂', cost: 18000, upkeep: 260, radius: 8, h: 23, svc: 'power', color: '#c8a24f', style: 'power',
                  desc: '稳定的大功率电源，供电半径 8 格，有烟。' },
    waterSmall: { key: 'waterSmall', name: '小型水站',   cost: 5000,  upkeep: 90,  radius: 5, h: 15, svc: 'water', color: '#6fa3c4', style: 'waterSmall',
                  desc: '地下水站，供水半径 5 格。' },
    water:      { key: 'water',      name: '自来水厂',   cost: 12000, upkeep: 220, radius: 8, h: 17, svc: 'water', color: '#5f97bb', style: 'water',
                  desc: '集中供水，半径 8 格。' },
    waterTower: { key: 'waterTower', name: '高位水塔',   cost: 6500,  upkeep: 120, radius: 6, h: 30, svc: 'water', color: '#8fb6cc', style: 'waterTower',
                  desc: '高位水塔水压足，供水半径 6 格，并沿道路继续延伸。' },
    police:     { key: 'police',     name: '派出所',     cost: 8000,  upkeep: 120, radius: 4, h: 16, svc: 'police', color: '#e2e6ea', style: 'police',
                  desc: '治安覆盖半径 4 格。' },
    fire:       { key: 'fire',       name: '消防站',     cost: 8000,  upkeep: 120, radius: 4, h: 16, svc: 'fire',   color: '#e9e3dc', style: 'fire',
                  desc: '消防覆盖半径 4 格。' },
    school:     { key: 'school',     name: '小学',       cost: 12000, upkeep: 200, radius: 5, h: 16, svc: 'school', color: '#d8c89a', style: 'school',
                  desc: '教育覆盖半径 5 格。' },
    school2:    { key: 'school2',    name: '中学',       cost: 22000, upkeep: 340, radius: 7, h: 20, svc: 'school', color: '#c9b06a', style: 'school2',
                  desc: '教育覆盖半径 7 格，比小学更强。' },
    library:    { key: 'library',    name: '图书馆',     cost: 14000, upkeep: 220, radius: 6, h: 18, svc: 'school', color: '#d9b98c', style: 'library',
                  desc: '教育与阅读中心，教育半径 6 格，沿道路延伸范围更大。' },
    clinic:     { key: 'clinic',     name: '社区诊所',   cost: 9000,  upkeep: 160, radius: 4, h: 14, svc: 'health', color: '#eef1f3', style: 'clinic',
                  desc: '医疗覆盖半径 4 格。' },
    hospital:   { key: 'hospital',   name: '综合医院',   cost: 26000, upkeep: 420, radius: 7, h: 25, svc: 'health', color: '#d8dde2', style: 'hospital',
                  desc: '医疗覆盖半径 7 格，人口多时必需。' },
    gallery:    { key: 'gallery',    name: '美术馆',     cost: 18000, upkeep: 260, radius: 6, roadRange: 10, h: 17, svc: 'culture', color: '#e6e0d2', style: 'gallery',
                  desc: '文化设施，覆盖半径 6 格，沿道路可送达 10 格，明显提升满意度。' },
    stadium:    { key: 'stadium',    name: '体育场',     cost: 30000, upkeep: 480, radius: 8, h: 22, svc: 'culture', color: '#cdd9c2', style: 'stadium',
                  desc: '大型体育文化设施，文化覆盖半径 8 格。' },
    park:       { key: 'park',       name: '街心公园',   cost: 3000,  upkeep: 40,  radius: 4, h: 2,  svc: 'park',   color: '#6fb463', style: 'park',
                  desc: '绿地半径 4 格，吸附污染、提升地价。' },
    park2:      { key: 'park2',      name: '中央公园',   cost: 9000,  upkeep: 100, radius: 7, h: 2,  svc: 'park',   color: '#5da355', style: 'park2',
                  desc: '大片绿地与水景，半径 7 格，周边地价明显上涨。' },
    community:  { key: 'community',  name: '社区服务中心', cost: 5500, upkeep: 80, radius: 5, h: 13, svc: 'park', color: '#a8c78f', style: 'community',
                  desc: '便宜的社区绿地与活动中心，绿地半径 5 格，沿道路延伸。' },
    wasteSmall: { key: 'wasteSmall', name: '垃圾转运站', cost: 8000,  upkeep: 160, radius: 5, h: 12, svc: 'waste', color: '#8f959b', style: 'wasteSmall',
                  desc: '环卫覆盖半径 5 格。' },
    waste:      { key: 'waste',      name: '垃圾处理厂', cost: 16000, upkeep: 280, radius: 7, h: 17, svc: 'waste', color: '#8a8f96', style: 'waste',
                  desc: '环卫覆盖半径 7 格。' },
    cityhall:   { key: 'cityhall',   name: '市政厅',     cost: 0,     upkeep: 0,   radius: 0, h: 28, svc: null, color: '#ddd6c6', style: 'cityhall',
                  desc: '市政府所在地，道路网络的根。不可拆除。' }
  };

  CM.PUB_GROUPS = [
    { name: '能源与供水', items: ['wind', 'substation', 'power', 'waterSmall', 'waterTower', 'water'] },
    { name: '治安与消防', items: ['police', 'fire'] },
    { name: '教育与医疗', items: ['school', 'school2', 'library', 'clinic', 'hospital'] },
    { name: '文化休闲', items: ['gallery', 'stadium'] },
    { name: '环境与环卫', items: ['park', 'park2', 'community', 'wasteSmall', 'waste'] }
  ];

  CM.SVC = {
    water: '供水', power: '供电', police: '治安', fire: '消防',
    school: '教育', health: '医疗', culture: '文化', park: '绿地', waste: '环卫'
  };

  /* ---------- 建造价格 ---------- */
  CM.COST = {
    road: 400, roadUpkeep: 5, zone: 40,
    clearSurcharge: 1.35,
    refund: 0.4
  };

  /* ---------- 数据图层 ---------- */
  CM.LAYERS = [
    { key: 'none',      name: '无' },
    { key: 'service',   name: '服务覆盖' },
    { key: 'pollution', name: '污染' },
    { key: 'value',     name: '地价' },
    { key: 'road',      name: '道路连通' },
    { key: 'tourism',   name: '旅游' }
  ];

  /* ---------- 市政贷款 ---------- */
  CM.LOAN = {
    periodDays: 60,       // 每 60 个游戏日刷新一批随机报价
    offerCount: 3,
    minRate: 0.012,       // 月利率下限
    maxRate: 0.028,       // 月利率上限
    maxLoans: 3,
    defaultPenalty: 8     // 违约一次扣满意度
  };

  /* ---------- 教程 ---------- */
  CM.TUTORIAL = [
    { key: 'clear', text: '用左栏「<em>开荒</em>」清出至少 3 块地' },
    { key: 'road',  text: '用「<em>道路</em>」把地块连到<em>市政厅</em>' },
    { key: 'build', text: '选「<em>低层住宅楼</em>」直接建 4 栋，建筑即时建成' },
    { key: 'util',  text: '建<em>小型水站</em>与<em>风力发电机</em>，没有水电房子不会有人住' },
    { key: 'jobs',  text: '建 2 栋<em>临街商铺</em>：居民要有工作，城市才有税收' },
    { key: 'layer', text: '点底部「<em>服务覆盖</em>」图层，检查哪里还有缺口' }
  ];

  /* ---------- 模式 ---------- */
  CM.MODE = {
    manage: {
      key: 'manage', name: '经营模式', tag: '财政有限',
      money: 0,          // 由地图面积计算，见 startMoney()
      desc: '预算有限，钱要算着花。政府的钱来自税收，赤字时不能动工。'
    },
    sandbox: {
      key: 'sandbox', name: '沙盒模式', tag: '资金无限',
      money: 1000000000,
      desc: '资金无限，随便造。市民仍会因失业和服务不足而不满。'
    }
  };

  CM.startMoney = function (W, H) {
    return Math.round(100000 + W * H * 250);
  };

  /* 服务沿连通道路继续延伸的格数。
   * 默认由服务半径派生（约为 1.6 倍），个别建筑可在定义里用 roadRange 覆写。
   * 0 表示该设施只提供半径内的圆形覆盖。 */
  CM.roadRangeOf = function (d) {
    if (!d || !d.radius) return 0;
    return d.roadRange != null ? d.roadRange : Math.round(d.radius * 1.6);
  };

})(CM);
