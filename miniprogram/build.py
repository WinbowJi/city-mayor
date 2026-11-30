# -*- coding: utf-8 -*-
"""
小程序/小游戏双壳引擎构建：把浏览器版 ../js 机械转换到两个壳的 engine/。
- 包装层 window.CM 改为模块内 CM 单例
- document/window/localStorage 等浏览器 API 替换为 CM.env 适配
- 浏览器输入绑定（bindInput）停用，改由页面触摸事件驱动
每次引擎改动后重跑：python build.py [miniprogram|minigame]（不带参数则两个壳都构建）
"""
import io
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..'))
SRC = os.path.normpath(os.path.join(ROOT, 'js'))

# 同时构建小程序（miniprogram）与小游戏（minigame）两个壳，引擎转换规则一致
TARGETS = ['miniprogram', 'minigame']

HEADER = "const { CM } = require('./cm.js');\n"

# cm.js 统一模板：两个壳的 engine/ 与 platform/ 同级，相对路径一致
CM_TEMPLATE = """/**
 * 引擎共享全局：浏览器里是 window.CM，小程序/小游戏里用模块单例。
 * 由 build.py 生成，勿手改。
 */
const env = require('../platform/env.js');

const noop = function () {};
const CM = {
  env,
  PLATFORM: 'wx',
  /* UI 垫片：小游戏由 Canvas UI/系统弹窗覆盖，小程序由页面覆盖 */
  ui: {
    modalOpen: false,
    lastChips: '', lastSide: '', lastInfo: '', lastDate: '',
    resetHud: noop, refresh: noop, setTool: noop, setLayer: noop,
    setSpeed: noop, syncBg: noop, hideStart: noop, showStart: noop,
    closeModal: noop, toast: noop, cloudBadge: noop, askText: noop
  }
};

module.exports = { CM };
"""


def common(src):
    src = src.replace('window.CM = window.CM || {};', '/* CM 由 cm.js 模块提供 */')
    return src.replace('})(window.CM);', '})(CM);')


def build_util(s):
    s = common(s)
    # CM.$ / CM.$$ / CM.el 是 DOM 专用，小程序无 document，加保护返回 null
    s = s.replace(
        "CM.$ = function (sel, root) { return (root || document).querySelector(sel); };",
        "CM.$ = function (sel, root) { try { return (root || document).querySelector(sel); } catch (e) { return null; } };")
    s = s.replace(
        "CM.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };",
        "CM.$$ = function (sel, root) { try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; } };")
    s = s.replace(
        "  CM.el = function (tag, cls, html) {\n    const e = document.createElement(tag);",
        "  CM.el = function (tag, cls, html) {\n    if (typeof document === 'undefined') return null;\n    const e = document.createElement(tag);")
    s = s.replace(
        "CM.now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };",
        "CM.now = function () { return CM.env.now(); };")
    return HEADER + s


def build_defs(s):
    return HEADER + common(s)


def build_mapgen(s):
    return HEADER + common(s)


def build_sim(s):
    return HEADER + common(s)


def build_render(s):
    s = common(s)
    s = s.replace("document.createElement('canvas')", "CM.env.createCanvas()")
    s = s.replace("window.addEventListener('resize', function () { R.resize(); })",
                  "CM.env.onResize(function () { R.resize(); })")
    s = s.replace("window.innerWidth", "CM.env.width").replace("window.innerHeight", "CM.env.height")
    s = s.replace("window.devicePixelRatio || 1", "CM.env.dpr")
    # 小程序 canvas 节点无 style；侧栏不存在，右边距固定
    s = s.replace("""    const w = CM.env.width, h = CM.env.height;
    const side = CM.$('#sidepanel');
    const rightVisible = side && getComputedStyle(side).display !== 'none';
    R.ui.right = rightVisible ? 252 : 12;""",
                  """    const w = CM.env.width, h = CM.env.height;
    R.ui.right = 12;""")
    s = re.sub(r"^\s*R\.canvas\.style\.width = w \+ 'px';\n\s*R\.canvas\.style\.height = h \+ 'px';",
               "    if (R.canvas.style) { R.canvas.style.width = w + 'px'; R.canvas.style.height = h + 'px'; }",
               s, flags=re.M)
    # drawIcon 等 DOM 工具栏路径：无 style 的 canvas 节点上跳过
    s = re.sub(r"^(\s*)canvas\.style\.(width|height) = ([^;]+);",
               r"\1if (canvas.style) canvas.style.\2 = \3;", s, flags=re.M)
    # R.resize 空值守卫：onReady 异常或时序问题时不连锁崩溃
    s = s.replace("  R.resize = function () {\n",
                  "  R.resize = function () {\n    if (!R.canvas) return;\n", 1)
    return HEADER + s


def build_game(s):
    s = common(s)
    # storage 走适配层
    s = s.replace("localStorage.getItem(k)", "CM.env.storage.get(k)")
    s = s.replace("localStorage.setItem(k, v)", "CM.env.storage.set(k, v)")
    s = s.replace("localStorage.removeItem(k)", "CM.env.storage.remove(k)")
    # 前后台可见性
    s = s.replace("if (document.hidden) return;", "if (CM.env.hidden) return;")
    # 浏览器 DOM 输入绑定在小程序停用（触摸事件由页面接管）
    s = s.replace("  function bindInput() {", "  function bindInput() { return;")
    # 全局 rAF 走适配层
    s = s.replace("requestAnimationFrame(loop)", "CM.env.raf(loop)")
    # 定时器纳入 env 管理，页面卸载时可统一销毁
    s = s.replace("setInterval(function () { if (G.state && G.state.bgRun) pumpGame(); }, 1000);",
                  "CM.env.setInterval(function () { if (G.state && G.state.bgRun) pumpGame(); }, 1000);")
    # 小程序 canvas 节点无 classList，DOM 样式切换加保护
    s = s.replace("CM.renderer.canvas.classList.toggle('placing', key !== 'select');",
                  "if (CM.renderer.canvas.classList) CM.renderer.canvas.classList.toggle('placing', key !== 'select');")
    s = s.replace("cv.classList.add('dragging');",
                  "if (cv.classList) cv.classList.add('dragging');")
    s = s.replace("CM.renderer.canvas.classList.remove('dragging');",
                  "if (CM.renderer.canvas.classList) CM.renderer.canvas.classList.remove('dragging');")
    # 暴露闭包内的工具方法给触摸层
    s = s.replace("  G.init = function () {",
                  "  G.applyTool = applyTool;\n  G.lineTiles = lineTiles;\n\n  G.init = function () {")
    # G.init 换成小程序版：只启动帧循环与后台心跳，不碰 DOM/UI
    marker = "  /* ---------- 开发自测：?demo=1&d=180&tod=0.5&size=24 ---------- */"
    pre, post = s.split(marker, 1)
    init_start = pre.index("  G.init = function () {")
    new_init = """  G.init = function () {
    CM.env.destroyed = false;
    CM.env.raf(loop);
    CM.env.setInterval(function () { if (G.state && G.state.bgRun) pumpGame(); }, 1000);
  };

  G.destroy = function () { CM.env.destroy(); };

"""
    pre = pre[:init_start] + new_init
    s = pre + marker + post
    return HEADER + s


BUILDERS = {
    'util.js': build_util,
    'defs.js': build_defs,
    'mapgen.js': build_mapgen,
    'sim.js': build_sim,
    'render.js': build_render,
    'game.js': build_game,
}


def main():
    import sys
    targets = sys.argv[1:] or TARGETS
    for target in targets:
        if target not in TARGETS:
            print('未知目标:', target, '可选', TARGETS)
            continue
        dst = os.path.join(ROOT, target, 'engine')
        os.makedirs(dst, exist_ok=True)
        with io.open(os.path.join(dst, 'cm.js'), 'w', encoding='utf-8', newline='\n') as f:
            f.write(CM_TEMPLATE)
        for name, fn in BUILDERS.items():
            with io.open(os.path.join(SRC, name), encoding='utf-8') as f:
                src = f.read()
            out = fn(src)
            with io.open(os.path.join(dst, name), 'w', encoding='utf-8', newline='\n') as f:
                f.write(out)
            print('[%s] built %s (%d)' % (target, name, len(out)))


if __name__ == '__main__':
    main()
