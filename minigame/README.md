# 我的城市 · 微信小游戏版

网页版游戏的小游戏移植，引擎由 `../miniprogram/build.py` 从 `../js` 机械转换。
小游戏没有 WXML/DOM：主画布上屏，HUD 与工具栏由 Canvas 绘制，弹窗走 wx 系统能力，
存档走 wx 本地存储。

## 目录结构

```
minigame/
├── game.js                  入口：主画布装配 + 触摸手势 + Canvas UI + wx 系统弹窗
├── game.json                小游戏全局配置（竖屏、无状态栏）
├── project.config.json      工程配置（compileType=game）
├── images/cityhall.png      市政厅造型图标（开始界面）
├── platform/
│   ├── env.js               平台适配层（主/离屏 canvas、存储、尺寸、rAF、触摸转发）
│   └── ui-canvas.js         Canvas UI：开始界面、HUD、工具栏的绘制与触摸命中
└── engine/                  构建产物，由 build.py 从 ../js 机械转换
    ├── cm.js                引擎共享全局（替代 window.CM）
    └── util/defs/mapgen/sim/render/game.js
```

## 引擎改动如何同步

网页版 `../js` 改动后，只构建小游戏壳：

```
python ../miniprogram/build.py minigame
```

转换规则（见 build.py 注释）：IIFE 包装的 `window.CM` 改为模块单例；
`document.createElement('canvas')` → `CM.env.createCanvas()`；localStorage → wx 存储；
`requestAnimationFrame` → 适配层 setTimeout 帧循环。

## 在微信开发者工具中打开

1. 打开微信开发者工具，入口页选「导入项目」，项目类别选「小游戏」
2. 目录选择：`D:\Projects\city-mayor\minigame`
3. AppID 与小程序版同一个（见 project.config.json），也可临时选测试号
4. 导入后自动编译，模拟器即可游玩

## 操作

- 单指拖动：当前工具作画（开荒/道路/区划/填海），查看工具下单指拖动平移视角
- 双指：平移 + 捏合缩放
- 底部工具栏切换工具，右上调速度
- 开始界面先显示世界列表（按最近游玩排序，每页 3 个，超过时用上一页/下一页）；点「经营/沙盒」输入世界名与地图种子（留空随机）即可创建并进入（创建即落盘）
- 右下「存档」打开世界面板：保存并退出、重命名当前世界、删除当前世界、进入其他世界；开始界面的损坏条目点击可确认移除
- 切后台自动写回当前世界

## 网络类型与备案

本小游戏为**单机**：世界列表、建造、模拟、存档全部在本地完成，游戏自身功能不依赖网络。
平台层只使用本地能力：Canvas / 图片、wx 本地存储、系统信息、触摸与生命周期、系统弹窗；
没有 `wx.request`、`wx.connectSocket`、`wx.cloud`、`wx.login`、用户信息、广告或远程配置 API。
上架按**小游戏备案**办理。

如果以后加入云存档、排行榜、远程公告、分享战绩、广告变现或任何 `wx.request` / 云开发，就会变成**联网**，需要按**小程序备案**办理。
冒烟测试中有一条静态扫描断言，防止壳或引擎误引入联网/登录/广告 API。

## 验证（无需 IDE，Node 环境）

```
# 小游戏壳无头冒烟：mock wx + GameGlobal，118 项断言覆盖
# 壳装配、Canvas UI 命中、触摸手势、单机 API 扫描、安全区/刘海避让、窄屏金额缩写、窄屏 375/320px 两行底栏、住宅/商业/工业按钮三档循环（显示具体建筑名与当前档造价，切换时提示名称/容量/造价）、顶部快捷住宅与缩放、数据图层切换、城市概况/财政面板、地块详情（未开发地块不显示水电徽章）、放置预览造价、按钮表原子替换、选中地块回退预览、Canvas 世界与存档面板（超过一屏时分页并显示页码）、保存并退出回到第一页、拆除工具按钮、R1 直接建造、世界列表/创建/存档管理、损坏条目清理、切后台写回
node ../_dev/minigame-smoke.js
```

引擎层的纯函数回归（日历/时钟/评分/地图生成/模拟重算等 107 项断言）在仓库根目录运行：

```
node ../_dev/purefunc.js
```

上线前自审自查见 [SELF_AUDIT.md](SELF_AUDIT.md)。

## 待办

- 小游戏无 WXML，全部 UI 画在 Canvas 上；文字输入仅靠 `wx.showModal` 的 editable
  能力（创建/重命名世界），引擎 `CM.ui.askText` 保留 noop 垫片兜底
- 仅本机存档；云端账号与网页版的文件导入/导出仍是后续阶段
- 真机预览与上传发布需要正式 AppID 并在小游戏管理后台完成类目配置