# 我的城市 · 微信小程序版

网页版游戏的小程序移植，同一套游戏引擎（地图生成 / 模拟 / 渲染）经构建脚本转换后运行在
微信小程序 Canvas 2D 上，UI 用 WXML/WXSS 重写，存档走 wx 本地存储。

## 目录结构

```
miniprogram/
├── app.json / app.js / app.wxss     小程序全局配置
├── project.config.json              工程配置（开发用测试号 appid）
├── platform/env.js                  平台适配层（存储/离屏 canvas/尺寸/rAF）
├── engine/                          构建产物，由 build.py 从 ../js 机械转换
│   ├── cm.js                        引擎共享全局（替代 window.CM）
│   └── util/defs/mapgen/sim/render/game.js
├── pages/game/                      游戏页（canvas + HUD + 开始界面 + 存档弹窗）
└── build.py                         引擎构建：浏览器 API → CM.env 适配
```

## 引擎改动如何同步

网页版 `../js` 改动后，在本目录执行：

```
python build.py
```

转换规则（均在 build.py 内，机械可重复）：IIFE 包装的 `window.CM` 改为模块单例；
`document.createElement('canvas')` → `CM.env.createCanvas()`；localStorage → wx 存储；
DOM 输入绑定 `bindInput` 停用，触摸事件由页面接管；`requestAnimationFrame` → 适配层。

## 在微信开发者工具中打开

1. 打开微信开发者工具（已安装），入口页选「导入项目」
2. 目录选择：`D:\Projects\city-mayor\miniprogram`
3. AppID 使用测试号 `wxe3a043edf9a9dc50`（`project.config.json` 已写入；CLI 也可直接打开此项目）
4. 导入后自动编译，模拟器即可游玩

> CLI 自动化（`cli open/auto`）需要先在 IDE「设置 → 安全设置 → 服务端口」手动开启，
> 该开关是微信要求用户确认的安全项，开启后可用 miniprogram-automator 做无人值守回归。

## 操作

- 单指拖动：当前工具作画（开荒/道路/区划/填海），查看工具下单指拖动平移视角
- 双指：平移 + 捏合缩放
- 底部工具栏切换工具，顶部调速度，存档按钮管理本机命名存档（与网页版同一套索引格式）

## 验证（无需 IDE，Node 环境）

```
# 引擎层：mock wx 后跑地图生成、开局、存档（10 项）
node ../../_ops/mp-engine-smoke.js
# 页面层：完整生命周期 + 触摸手势 + 存档流程（17 项）
node ../../_ops/mp-page-smoke.js
# 静态校验：JSON/WXML 闭合/事件与数据引用/require 路径/浏览器 API 残留（27 项）
python ../../_ops/mp_validate.py
```

## 与网页版的差异 / 待办

- 仅本机存档；云端账号（wx.login + 后端 session）是下一阶段，需在小程序管理后台配置
  request 合法域名 `winbow-net.com`，并扩展后端登录接口
- 存档与网页版一致：开始界面先选世界，创建世界即落盘；游戏内自动写回当前世界
- 图标 `images/cityhall.png` 取自游戏里的市政厅造型，用于开始界面与分享卡片
- 网页版的文件导入/导出在小程序改为后续的分享/文件管理器方案
- 真机预览与上传发布需要正式 AppID（当前测试号只能在开发工具内运行）
