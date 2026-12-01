# 我的城市 · 微信小游戏版

网页版游戏的小游戏移植，与小程序版共用同一套游戏引擎（地图生成 / 模拟 / 渲染），
由 `../miniprogram/build.py` 一份构建脚本同时产出两个壳的 `engine/`。
小游戏没有 WXML/DOM：主画布上屏，HUD 与工具栏由 Canvas 绘制，弹窗走 wx 系统能力，
存档走 wx 本地存储。

## 目录结构

```
minigame/
├── game.js                  入口：主画布装配 + 触摸手势 + Canvas UI + wx 系统弹窗
├── game.json                小游戏全局配置（竖屏、无状态栏）
├── project.config.json      工程配置（compileType=game）
├── platform/
│   ├── env.js               平台适配层（主/离屏 canvas、存储、尺寸、rAF、触摸转发）
│   └── ui-canvas.js         Canvas UI：开始界面、HUD、工具栏的绘制与触摸命中
└── engine/                  构建产物，由 build.py 从 ../js 机械转换（与小程序版逐字节一致）
    ├── cm.js                引擎共享全局（替代 window.CM）
    └── util/defs/mapgen/sim/render/game.js
```

## 引擎改动如何同步

网页版 `../js` 改动后，在小程序目录执行（同一脚本双目标，默认两个壳一起构建）：

```
python ../miniprogram/build.py
```

也可只构建单个壳：`python ../miniprogram/build.py minigame`。
转换规则与小程序版完全相同（详见 build.py 注释）：IIFE 包装的 `window.CM` 改为模块
单例；`document.createElement('canvas')` → `CM.env.createCanvas()`；localStorage →
wx 存储；`requestAnimationFrame` → 适配层 setTimeout 帧循环。

## 在微信开发者工具中打开

1. 打开微信开发者工具，入口页选「导入项目」，项目类别选「小游戏」
2. 目录选择：`D:\Projects\city-mayor\minigame`
3. AppID 与小程序版同一个（见 project.config.json），也可临时选测试号
4. 导入后自动编译，模拟器即可游玩

## 操作

- 单指拖动：当前工具作画（开荒/道路/区划/填海），查看工具下单指拖动平移视角
- 双指：平移 + 捏合缩放
- 底部工具栏切换工具，右上调速度，右下「存档」管理本机命名存档（与网页/小程序同一套索引格式）
- 切后台自动写入 `auto` 存档，开始界面出现「继续上次自动存档」

## 验证（无需 IDE，Node 环境）

```
# 小游戏壳无头冒烟：mock wx + GameGlobal，33 项断言覆盖
# 壳装配、Canvas UI 命中、触摸手势、wx 弹窗存档、切后台自动存档
node ../_dev/minigame-smoke.js
```

引擎层的纯函数回归（日历/时钟/评分/地图生成/模拟重算等 107 项断言）在仓库根目录运行：

```
node ../_dev/purefunc.js
```

## 与小程序版的差异 / 待办

- 小游戏无 WXML，全部 UI 画在 Canvas 上；文字输入仅靠 `wx.showModal` 的 editable
  能力（新建/重命名存档），引擎 `CM.ui.askText` 保留 noop 垫片兜底
- 仅本机存档；云端账号与网页版的文件导入/导出仍是后续阶段
- 真机预览与上传发布需要正式 AppID 并在小游戏管理后台完成类目配置