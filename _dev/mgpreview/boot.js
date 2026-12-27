/* 开发用：在普通浏览器里跑 minigame/ 小游戏壳（mock wx），用于截取高分备案截图。
   仅本地预览用，不进入小游戏包。 */
(function () {
  var main = document.getElementById('main');
  var mainUsed = false;
  var handlers = { start: [], move: [], end: [], cancel: [] };

  function windowInfo() {
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = window.devicePixelRatio || 1;
    return {
      pixelRatio: dpr, windowWidth: w, windowHeight: h,
      safeArea: { top: 44, bottom: h - 34, left: 0, right: w, width: w, height: h - 78 }
    };
  }

  window.wx = {
    getWindowInfo: windowInfo,
    getSystemInfoSync: windowInfo,
    createCanvas: function () {
      if (!mainUsed) { mainUsed = true; return main; }
      return document.createElement('canvas');
    },
    createImage: function () { return new Image(); },
    getStorageSync: function (k) {
      try { var v = localStorage.getItem('wx_' + k); return v === null ? '' : v; } catch (e) { return ''; }
    },
    setStorageSync: function (k, v) { localStorage.setItem('wx_' + k, String(v)); },
    removeStorageSync: function (k) { localStorage.removeItem('wx_' + k); },
    onTouchStart: function (cb) { handlers.start.push(cb); },
    onTouchMove: function (cb) { handlers.move.push(cb); },
    onTouchEnd: function (cb) { handlers.end.push(cb); },
    onTouchCancel: function (cb) { handlers.cancel.push(cb); },
    onWindowResize: function () {},
    onShow: function (cb) { window.__wxShow = cb; },
    onHide: function (cb) { window.__wxHide = cb; },
    onError: function (cb) { window.__wxError = cb; },
    showModal: function (opt) {
      // 预览用：浏览器原生输入
      try {
        var val = window.prompt(opt.title || '', opt.placeholderText || '');
        if (val === null) { opt.success && opt.success({ confirm: false, cancel: true }); return; }
        opt.success && opt.success({ confirm: true, cancel: false, content: val });
      } catch (e) { opt.success && opt.success({ confirm: false, cancel: true }); }
    }
  };
  window.GameGlobal = window;

  var down = false;
  function fire(kind, ev) {
    var rect = main.getBoundingClientRect();
    var t = { clientX: ev.clientX - rect.left, clientY: ev.clientY - rect.top, identifier: 1 };
    var e = { touches: (kind === 'end' || kind === 'cancel') ? [] : [t], changedTouches: [t] };
    handlers[kind].forEach(function (f) { try { f(e); } catch (err) { console.error(err); } });
  }
  main.addEventListener('pointerdown', function (e) { down = true; try { main.setPointerCapture(e.pointerId); } catch (x) {} fire('start', e); });
  main.addEventListener('pointermove', function (e) { if (down) fire('move', e); });
  main.addEventListener('pointerup', function (e) { if (down) { down = false; fire('end', e); } });
  main.addEventListener('pointercancel', function (e) { if (down) { down = false; fire('cancel', e); } });
  main.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* 同步 CommonJS 加载器 */
  var cache = {};
  function resolve(baseUrl, req) {
    if (req.charAt(0) !== '.') { // 视为根路径模块
      return req.charAt(0) === '/' ? req : '/' + req;
    }
    var base = baseUrl.split('?')[0];
    var parts = base.split('/'); parts.pop();
    var reqParts = req.split('/');
    for (var i = 0; i < reqParts.length; i++) {
      var p = reqParts[i];
      if (p === '.') continue;
      if (p === '..') parts.pop();
      else parts.push(p);
    }
    var u = parts.join('/');
    if (!/\.js$/.test(u)) u += '.js';
    return u;
  }
  function load(url) {
    if (cache[url]) return cache[url].exports;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url + '?t=' + Date.now(), false);
    xhr.send();
    if (xhr.status !== 200) throw new Error('load fail ' + url + ' ' + xhr.status);
    var module = { exports: {} };
    cache[url] = module;
    var fn = new Function('require', 'module', 'exports', xhr.responseText + '\n//# sourceURL=' + url);
    fn(function (r) { return load(resolve(url, r)); }, module, module.exports);
    return module.exports;
  }
  window.__load = load;
  try {
    load('/minigame/game.js');
    window.__mgReady = true;
  } catch (e) {
    window.__mgError = String(e && (e.stack || e.message || e));
    console.error(e);
  }
})();