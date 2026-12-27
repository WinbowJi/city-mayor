# 小游戏浏览器预览壳

这个目录是**开发辅助工具**，用于在普通桌面浏览器中预览 `minigame/` 微信小游戏壳，不参与小游戏包体，也不会被 `minigame/` 运行时引用。

## 使用方式

预览壳通过绝对路径加载 `/minigame/game.js`，并用同步 XHR 解析 CommonJS 模块，因此不能直接双击 `index.html`（`file://` 会拦截模块读取）。在项目根目录启动任意静态服务器后访问：

```text
http://127.0.0.1:8123/_dev/mgpreview/index.html
```

例如使用系统 Python：

```powershell
python -m http.server 8123 --directory D:\Projects\city-mayor
```

## 自动冒烟

```powershell
node _dev/mgpreview/smoke.js
```

脚本仅使用 Node 标准库和本机 Headless Chrome，会启动临时静态服务、实际打开预览页、检查小游戏装配与开始界面按钮，再用真实鼠标事件点击「经营模式」，守护鼠标到触摸事件的预览桥接和创建世界流程；同时收集 Runtime/console 错误，并输出开始界面与游戏内两张截图到 `_shots/mgpreview-smoke.png`、`_shots/mgpreview-game.png`。

`shots/` 是人工预览时生成的高清截图目录，属于可再生证据，已在根目录 `.gitignore` 中忽略。