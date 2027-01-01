/* 世界列表流程回归：开始界面创建世界立即落盘并进入；返回列表后可从列表再次进入。
 * 用法：node _dev/worlds.js [index.html 的 file:// URL] [截图名前缀]
 * 无头 Chrome，失败时退出码 1，截图到 _shots/。 */
const { spawn } = require('child_process');
const { killChromeTree, awaitProfileClear } = require('./chrome-proc');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9363;
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_shots');
const BASE = process.argv[2] || ('file://' + ROOT.split(path.sep).join('/') + '/index.html');
const SHOT = (process.argv[3] || 'worlds') + '.png';
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

(async () => {
  await awaitProfileClear(path.join(__dirname, 'profile'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + path.join(__dirname, 'profile'),
    '--window-size=1600,900', 'about:blank'
  ], { stdio: 'ignore' });

  let ws, id = 0;
  const pending = new Map();
  const errors = [];
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, { resolve, reject });
      ws.send(JSON.stringify({ id: i, method, params: params || {} }));
      setTimeout(() => { if (pending.has(i)) { pending.delete(i); reject(new Error('timeout ' + method)); } }, 20000);
    });
  }
  async function js(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result && r.result.value;
  }
  async function shot(name) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  }
  const checks = [];
  function check(name, cond, detail) {
    checks.push({ name: name, ok: !!cond, detail: detail === undefined ? '' : detail });
  }

  try {
    let target = null;
    for (let i = 0; i < 60; i++) {
      try {
        const list = await httpJson('http://127.0.0.1:' + PORT + '/json/list');
        target = list.find(t => t.type === 'page');
        if (target) break;
      } catch (e) { }
      await sleep(250);
    }
    if (!target) throw new Error('no target');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result || {});
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' '));
      }
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: BASE });
    await sleep(1500);

    check('开始界面显示世界列表', await js("!!CM.$('#worldList') && !!CM.$('#btnCreateWorld')"));
    check('初始无对局', await js('CM.game.state === null'));

    /* 清掉上一次测试残留的本地存档，保证每轮从空列表开始 */
    await js('localStorage.clear(); CM.game.state = null; CM.game.worldId = null; CM.game.toStart()');
    await sleep(150);

    /* 输入法组合中的回车不能触发创建 */
    await js("CM.$('#worldNameInput').value = '输入法世界'; CM.$('#seedInput').value = '8'; CM.$('#worldNameInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))");
    await sleep(120);
    check('输入法组合回车不创建世界', await js("CM.game.state === null && CM.game.listSaves().length === 0"));

    await js("CM.$('#worldNameInput').value = '回归测试世界'; CM.$('#seedInput').value = '8888'; CM.$('#btnCreateWorld').click()");
    await sleep(300);
    check('创建世界后立即开局', await js("!!CM.game.state && CM.game.state.seed === '8888'"));
    check('创建世界后 worldId 已设置且名称正确', await js("!!CM.game.worldId && CM.game.slotName(CM.game.worldId) === '回归测试世界'"));
    check('创建的世界已写入列表', await js("CM.game.listSaves().some(function (s) { return s.name === '回归测试世界' && s.isCurrent; })"));
    check('开始界面已隐藏', await js("CM.$('#startScreen').classList.contains('hidden')"));

    /* 返回世界列表，再从列表进入 */
    await js('CM.game.toStart()');
    await sleep(200);
    check('返回后开始界面重新显示', await js("!CM.$('#startScreen').classList.contains('hidden')"));
    check('世界列表含刚创建的世界', await js("CM.game.listSaves().some(function (s) { return s.name === '回归测试世界'; })"));
    const firstSummary = await js("CM.$$('.world-item', CM.$('#worldList'))[0].querySelector('span').textContent");
    check('世界卡片摘要含相对时间', firstSummary.indexOf('刚刚') >= 0 || firstSummary.indexOf('分钟前') >= 0, firstSummary);
    check('世界卡片摘要已压缩（不含种子与完整时间戳）', firstSummary.length < 60 && firstSummary.indexOf('种子') < 0, firstSummary);
    await shot('worlds-reltime.png');
    const actCounts = await js("(function(){ var l=CM.$('#worldList'); return { r:l.querySelectorAll('[data-rename]').length, d:l.querySelectorAll('[data-del]').length, rows:l.querySelectorAll('.world-row').length }; })()");
    check('开始界面世界列表提供重命名/删除按钮', actCounts.r >= 1 && actCounts.d >= 1 && actCounts.rows >= 1, JSON.stringify(actCounts));
    await js("CM.$('#worldList [data-rename]').click()");
    await sleep(150);
    check('重命名按钮打开输入弹窗', await js("!!CM.$('#askTextInput') && CM.$('.modal').textContent.indexOf('重命名世界') >= 0"));
    check('重命名弹窗显示在开始界面之上且可点击', await js("(function(){ var ok=CM.$('#askOk'); var r=ok.getBoundingClientRect(); var el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); var mz=parseFloat(getComputedStyle(CM.$('#modalRoot')).zIndex), sz=parseFloat(getComputedStyle(CM.$('#startScreen')).zIndex); return mz>sz && el===ok; })()"));
    await js("CM.$('#askCancel').click()");
    await sleep(100);
    await js("CM.$('#worldList [data-del]').click()");
    await sleep(150);
    check('删除按钮打开确认弹窗', await js("!!CM.$('#wdCancel') && CM.$('.modal').textContent.indexOf('删除世界') >= 0"));
    await js("CM.$('#wdCancel').click()");
    await sleep(150);
    check('取消删除后世界仍在列表', await js("CM.game.listSaves().some(function (s) { return s.name === '回归测试世界'; })"));
    await js("CM.$$('.world-item', CM.$('#worldList')).filter(function (b) { return b.textContent.indexOf('回归测试世界') >= 0; })[0].click()");
    await sleep(300);
    check('从列表进入世界成功', await js("!!CM.game.state && CM.game.slotName(CM.game.worldId) === '回归测试世界'"));
    await js('CM.ui.showMenu(CM.game.state)');
    check('菜单显示当前世界名与种子',
      await js("CM.$('.modal').textContent.indexOf('当前世界：回归测试世界 · 种子 8888') >= 0"),
      await js("CM.$('.modal').textContent"));
    check('菜单显示最近保存时间',
      await js("['刚刚','分钟前','小时前','天前'].some(function (t) { return CM.$('.modal').textContent.indexOf(t) >= 0; })"),
      await js("CM.$('.modal').textContent"));
    check('菜单提供导出当前城市入口', await js("!!CM.$('#mExport')"));
    check('菜单提供复制种子入口', await js("!!CM.$('#mSeedCopy')"));
    check('菜单提供复制开图链接入口', await js("!!CM.$('#mShareLink')"));
    check('复制长文本提示被截断',
      await js("CM.ui.copyLabel('x'.repeat(200), '开图链接').length <= 70"),
      await js("CM.ui.copyLabel('x'.repeat(200), '开图链接')"));
    check('导出文件名过滤非法字符',
      await js("(function () { var n = CM.ui.exportFileName('经营 · 12:34/测试*?'); return n.indexOf('city-mayor-') === 0 && n.indexOf(':') < 0 && n.indexOf('/') < 0 && n.indexOf('*') < 0 && n.slice(-5) === '.json'; })()"),
      await js("CM.ui.exportFileName('经营 · 12:34/测试*?')"));
    await js("CM.$('#mResume').click()");

    /* 任何回到世界列表的路径都应先写回当前世界 */
    await js('CM.game.state.day += 5');
    await js('CM.game.toStart()');
    await sleep(200);
    check('返回列表后仍显示世界列表', await js("!CM.$('#startScreen').classList.contains('hidden')"));
    check('返回列表后已保存并清空当前世界 id', await js('CM.game.state === null && CM.game.worldId === null'));
    await js("CM.$$('.world-item', CM.$('#worldList')).filter(function (b) { return b.textContent.indexOf('回归测试世界') >= 0; })[0].click()");
    await sleep(250);
    check('从列表再次进入后进度已写回（第 6 天）', await js("!!CM.game.state && CM.game.state.day === 6"), await js('CM.game.state && CM.game.state.day'));

    /* 损坏存档条目：开始界面可直接确认清理，而不是只能看到一个禁用的死档 */
    await js('CM.game.toStart()');
    await js("['auto','s1','s2','s3'].forEach(function (k) { localStorage.removeItem('cm_save_' + k); }); localStorage.setItem('cm_save_index_v2', JSON.stringify([{ id: 'broken-1', name: '损坏世界', at: 0 }])); CM.ui.showStart()");
    await sleep(150);
    check('损坏世界条目可点击清理', await js("!!document.querySelector('.world-item[data-broken]') && !document.querySelector('.world-item[data-broken]').disabled"));
    check('损坏条目文案为清理损坏存档', await js("document.querySelector('.world-item[data-broken] em').textContent === '清理损坏存档'"), await js("document.querySelector('.world-item[data-broken] em').textContent"));
    await shot('worlds-broken.png');
    await js("document.querySelector('.world-item[data-broken]').click()");
    await sleep(100);
    check('清理弹窗显示损坏世界名', await js("!!CM.$('#wbDel') && CM.$('.modal').textContent.indexOf('损坏世界') >= 0"));
    await js("CM.$('#wbDel').click()");
    await sleep(150);
    check('确认后损坏世界被移除', await js("CM.game.listSaves().every(function (s) { return s.id !== 'broken-1'; })"));
    check('列表计数更新为暂无', await js("CM.$('#worldCount').textContent === '暂无'"), await js("CM.$('#worldCount').textContent"));

    /* 游戏内存档面板也提供损坏条目清理入口 */
    await js("CM.game.createWorld('面板测试', 'manage', '3'); CM.ui.hideStart()");
    await sleep(150);
    await js("(function () { var idx = JSON.parse(localStorage.getItem('cm_save_index_v2') || '[]'); idx.unshift({ id: 'broken-2', name: '面板损坏世界', at: 0 }); localStorage.setItem('cm_save_index_v2', JSON.stringify(idx)); CM.ui.showSave(CM.game.state); })()");
    await sleep(150);
    check('游戏内存档面板为损坏条目提供清理按钮', await js("!!CM.$('#svClose') && document.querySelectorAll('[data-clean]').length === 1"));
    await shot('worlds-save-clean.png');
    await js("document.querySelector('[data-clean]').click()");
    await sleep(100);
    check('面板清理确认框显示世界名', await js("!!CM.$('#wbDel') && CM.$('.modal').textContent.indexOf('面板损坏世界') >= 0"));
    await js("CM.$('#wbDel').click()");
    await sleep(150);
    check('面板清理后回到存档面板且条目消失', await js("!!CM.$('#svClose') && CM.game.listSaves().every(function (s) { return s.id !== 'broken-2'; })"));
    await js("CM.$('#svClose').click()");
    check('关闭存档面板后恢复对局', await js("!!CM.game.state && CM.game.state.paused === false"));

    /* 正常世界删除需要二次确认；删除当前世界后回到世界列表 */
    const delId = await js('CM.game.worldId');
    await js("CM.ui.showSave(CM.game.state)");
    await sleep(150);
    await js("document.querySelector('[data-del]').click()");
    await sleep(100);
    check('正常世界删除弹出确认框',
      await js("!!CM.$('#wdDel') && CM.$('.modal').textContent.indexOf('面板测试') >= 0 && CM.$('.modal').textContent.indexOf('不可恢复') >= 0"));
    await shot('worlds-delete-confirm.png');
    await js("CM.$('#wdCancel').click()");
    await sleep(150);
    check('取消删除保留世界与对局',
      await js("CM.game.listSaves().some(function (s) { return s.id === '" + delId + "'; }) && !!CM.game.state && CM.game.worldId === '" + delId + "'"));
    await js("document.querySelector('[data-del]').click()");
    await sleep(100);
    await js("CM.$('#wdDel').click()");
    await sleep(200);
    check('确认删除当前世界后回到世界列表',
      await js("CM.game.state === null && CM.game.worldId === null && CM.game.listSaves().every(function (s) { return s.id !== '" + delId + "'; })"));
    check('删除当前世界后开始界面可见', await js("!CM.$('#startScreen').classList.contains('hidden')"));

    /* 名称/种子输入框回车即可创建世界 */
    await js("CM.$('#worldNameInput').value = '回车世界'; CM.$('#seedInput').value = '9'; CM.$('#worldNameInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
    await sleep(200);
    check('名称输入框回车创建世界',
      await js("!!CM.game.state && CM.game.slotName(CM.game.worldId) === '回车世界' && CM.$('#startScreen').classList.contains('hidden')"));
    await js('CM.game.toStart()');
    await js("CM.$('#worldNameInput').value = '种子回车'; CM.$('#seedInput').value = '7'; CM.$('#seedInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
    await sleep(200);
    check('种子输入框回车创建世界',
      await js("!!CM.game.state && CM.game.slotName(CM.game.worldId) === '种子回车' && CM.game.state.seed === '7'"));
    await js('CM.game.toStart()');
    await js("CM.$('#worldNameInput').value = '随机种子'; CM.$('#seedInput').value = ''; CM.$('#seedInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
    await sleep(200);
    check('种子留空时随机生成世界',
      await js("!!CM.game.state && CM.game.slotName(CM.game.worldId) === '随机种子' && String(CM.game.state.seed) !== '20261115'"),
      await js("CM.game.state && CM.game.state.seed"));
    await js('CM.game.toStart()');

    /* toast 按纯文本显示：世界名中的标签/事件处理器不得执行 */
    await js("window.__toastXss = 0; CM.$('#worldNameInput').value = '<img src=x onerror=window.__toastXss=1>'; CM.$('#seedInput').value = '8'; CM.$('#btnCreateWorld').click()");
    await sleep(200);
    check('创建世界成功提示不解析世界名中的 HTML',
      await js("window.__toastXss === 0 && !document.querySelector('#toasts img')"));
    check('创建世界成功提示保留世界名原文',
      await js("document.querySelector('#toasts').textContent.indexOf('<img src=x onerror=window.__toastXss=1>') >= 0"));
    const xssWorldId = await js('CM.game.worldId');
    await js("CM.game.toStart(); CM.game.deleteSave('" + xssWorldId + "'); window.__toastXss = undefined; CM.$('#toasts').textContent = ''");
    await sleep(100);
    /* 世界列表与存档面板按最近保存排序 */
    await js("CM.game.createWorld('排序早', 'manage', '5')");
    await js('CM.game.toStart()');
    await js("CM.game.createWorld('排序晚', 'manage', '6')");
    await sleep(50);
    const earlyId2 = await js("CM.game.listSaves().filter(function (s) { return s.name === '排序早'; })[0].id");
    await js("CM.game.loadGame('" + earlyId2 + "')");
    await sleep(60);
    await js('CM.game.toStart()');
    await sleep(200);
    check('开始界面按最近保存排序',
      await js("CM.$$('.world-item', CM.$('#worldList'))[0].textContent.indexOf('排序早') >= 0"),
      await js("CM.$$('.world-item', CM.$('#worldList'))[0].textContent"));
    await js("CM.ui.showSave(null)");
    await sleep(100);
    check('存档面板按最近保存排序',
      await js("CM.$$('.slot')[0].textContent.indexOf('排序早') >= 0"),
      await js("CM.$$('.slot')[0].textContent"));
    await js("CM.$('#svClose').click()");

    /* 存档描述转义：导入数据里的恶意种子不能变成页面元素 */
    const escId = await js("CM.game.createWorld('转义测试', 'manage', '8888').id");
    await js("(function () { var k = 'cm_save_" + escId + "'; var o = JSON.parse(localStorage.getItem(k)); o.data.seed = '<i id=injected>x</i>'; localStorage.setItem(k, JSON.stringify(o)); })()");
    await js("CM.ui.showSave(null)");
    await sleep(120);
    check('存档面板转义世界描述中的种子',
      await js("(function () { var b = CM.$$('.slot').filter(function (x) { return x.textContent.indexOf('转义测试') >= 0; })[0]; return !!b && !document.querySelector('#injected') && b.textContent.indexOf('<i id=injected>x</i>') >= 0; })()"),
      await js("(function () { var b = CM.$$('.slot').filter(function (x) { return x.textContent.indexOf('转义测试') >= 0; })[0]; return b ? b.textContent : '未找到转义测试世界'; })()"));
    await js("CM.$('#svClose').click()");

    /* 窄屏（375×667）：开始卡片不得横向溢出 */
    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
    await sleep(150);
    check('窄屏开始界面不横向溢出',
      await js("document.documentElement.scrollWidth <= innerWidth && (function () { var b = document.querySelector('.start-card').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; })()"),
      await js("innerWidth + ' / ' + document.documentElement.scrollWidth"));
    await shot('worlds-mobile.png');

    /* 800×600：顶栏收起品牌文字、低频速度与后台运行按钮，不再横向溢出 */
    await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
    await sleep(120);
    check('800px 顶栏不横向溢出', await js("(function () { var t = document.querySelector('#topbar'); return t.scrollWidth <= innerWidth; })()"),
      await js("(function () { var t = document.querySelector('#topbar'); return t.scrollWidth + ' / ' + innerWidth; })()"));
    check('800px 顶栏收起品牌文字、低频速度与后台运行按钮',
      await js("getComputedStyle(document.querySelector('.brand-text')).display === 'none' && getComputedStyle(document.querySelector('#btnBgRun')).display === 'none' && getComputedStyle(document.querySelector('.sp[data-speed=\"64\"]')).display === 'none'"));

    /* 地图变大后单档体积上升，清理前面创建的测试世界，避免触及 localStorage 配额 */
    await js("(function () { CM.game.listSaves().forEach(function (s) { if (['排序早','排序晚','回车世界','种子回车','随机种子'].indexOf(s.name) >= 0) CM.game.deleteSave(s.id); }); })()");

    /* 直接导入应创建正式世界并载入，而不是落到旧自动档 */
    await js("CM.ui.hideStart(); CM.ui.confirmImport(CM.game.state, CM.game.validateImport(CM.game.exportGame()).st)");
    await sleep(120);
    check('导入确认弹窗提供直接载入', await js("!!document.querySelector('[data-import=play]')"));
    await js("document.querySelector('[data-import=play]').click()");
    await sleep(250);
    check('直接导入创建正式世界而非旧自动档',
      await js("!!CM.game.state && !!CM.game.worldId && CM.game.worldId !== 'auto' && CM.game.slotName(CM.game.worldId) !== '旧自动存档' && CM.game.listSaves().every(function (s) { return s.name !== '旧自动存档'; })"),
      await js("CM.game.worldId && CM.game.slotName(CM.game.worldId)"));
    check('直接导入的默认世界名带导入前缀',
      await js("CM.game.slotName(CM.game.worldId).indexOf('导入') >= 0"),
      await js("CM.game.slotName(CM.game.worldId)"));

    /* 同月再次直接导入时自动追加序号，避免同名 */
    const firstImportName = await js('CM.game.slotName(CM.game.worldId)');
    await js("CM.ui.hideStart(); CM.ui.confirmImport(CM.game.state, CM.game.validateImport(CM.game.exportGame()).st)");
    await sleep(120);
    await js("document.querySelector('[data-import=play]').click()");
    await sleep(250);
    check('重复直接导入自动追加序号',
      await js("CM.game.slotName(CM.game.worldId) !== '" + firstImportName + "' && CM.game.slotName(CM.game.worldId).indexOf(' (2)') >= 0"),
      await js('CM.game.slotName(CM.game.worldId)'));

    /* 开始界面直接导入存档：文件选择 -> 校验 -> 确认 -> 进入游戏 */
    await js('window.__impExport = CM.game.exportGame(); CM.game.toStart()');
    await sleep(150);
    check('开始界面提供导入存档入口', await js("!!CM.$('#btnImportWorld') && !!CM.$('#startImportFile')"));
    await js("(function () { var dt = new DataTransfer(); dt.items.add(new File([window.__impExport], 'save.json', { type: 'application/json' })); var inp = CM.$('#startImportFile'); inp.files = dt.files; inp.dispatchEvent(new Event('change')); })()");
    await sleep(400);
    check('选择存档文件后打开导入确认', await js("!!document.querySelector('[data-import=play]')"));
    check('导入确认框预览将创建的世界名',
      await js("CM.$('.modal').textContent.indexOf('直接载入会创建为') >= 0 && CM.$('.modal').textContent.indexOf('导入') >= 0"),
      await js("CM.$('.modal').textContent"));
    check('导入确认框展示文件名与体积',
      await js("CM.$('.modal').textContent.indexOf('save.json') >= 0 && CM.$('.modal').textContent.indexOf('KB') >= 0"),
      await js("CM.$('.modal').textContent"));
    await js("document.querySelector('[data-import=play]').click()");
    await sleep(300);
    check('开始界面直接导入后进入游戏',
      await js("!!CM.game.state && !!CM.game.worldId && CM.$('#startScreen').classList.contains('hidden')"));
    check('直接导入成功提示包含世界名',
      await js("document.querySelector('#toasts').textContent.indexOf('已载入导入的世界') >= 0 && document.querySelector('#toasts').textContent.indexOf(CM.game.slotName(CM.game.worldId)) >= 0"),
      await js("document.querySelector('#toasts').textContent"));

    /* 拖拽存档文件到开始界面：高亮卡片并走同一导入流程 */
    await js('CM.game.toStart()');
    await js("window.__dt = new DataTransfer(); window.__dt.items.add(new File([window.__impExport], 'save.json', { type: 'application/json' })); CM.$('#startScreen').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt }))");
    await sleep(80);
    check('拖拽存档文件时开始卡片高亮', await js("CM.$('#startScreen').classList.contains('dragging')"));
    await shot('worlds-dragging.png');
    await js("CM.$('#startScreen').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt }))");
    await sleep(400);
    check('拖拽存档到开始界面打开导入确认', await js("!!document.querySelector('[data-import=play]')"));
    await js("CM.$('#impCancel').click()");

    /* 超大导入文件直接拒绝，不进入读取/解析 */
    await js("(function () { var dt = new DataTransfer(); dt.items.add(new File([new ArrayBuffer(6 * 1024 * 1024)], 'big.json', { type: 'application/json' })); var inp = CM.$('#startImportFile'); inp.files = dt.files; inp.dispatchEvent(new Event('change')); })()");
    await sleep(250);
    check('超大导入文件被拒绝',
      await js("!document.querySelector('[data-import=play]') && document.querySelector('#toasts').textContent.indexOf('文件过大') >= 0"),
      await js("document.querySelector('#toasts').textContent"));

    /* 游戏内存档面板也支持拖放导入 */
    await js("CM.game.createWorld('面板拖拽', 'manage', '3'); CM.ui.hideStart(); CM.ui.showSave(CM.game.state)");
    await sleep(150);
    await js("window.__dt2 = new DataTransfer(); window.__dt2.items.add(new File([window.__impExport], 'save.json', { type: 'application/json' })); CM.$('#modalRoot').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt2 }))");
    await sleep(80);
    check('存档面板拖入文件时高亮', await js("CM.$('#modalRoot').classList.contains('dragging')"));
    await shot('worlds-save-drag.png');
    await js("CM.$('#modalRoot').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt2 }))");
    await sleep(400);
    check('存档面板拖放后打开导入确认', await js("!!document.querySelector('[data-import=play]')"));
    check('游戏中导入提示先保存当前世界',
      await js("CM.$('.modal').textContent.indexOf('当前世界会先自动保存') >= 0"),
      await js("CM.$('.modal').textContent"));
    await js("document.querySelector('[data-import=play]').click()");
    await sleep(300);
    check('游戏中导入后提示已保存当前世界',
      await js("document.querySelector('#toasts').textContent.indexOf('已保存当前世界并载入') >= 0"),
      await js("document.querySelector('#toasts').textContent"));

    check('全程无 console/异常', errors.length === 0, errors.join(' | '));

    await shot(SHOT);
  } catch (e) {
    check('测试执行未抛异常', false, String(e && e.message || e));
  } finally {
    try { ws && ws.close(); } catch (e) { }
    killChromeTree(chrome.pid);
  }

  let failures = 0;
  checks.forEach(c => {
    console.log((c.ok ? '✓ ' : '✗ FAIL ') + c.name + (c.detail ? ' — ' + c.detail : ''));
    if (!c.ok) failures++;
  });
  console.log('共 ' + checks.length + ' 项断言，失败 ' + failures + ' 项');
  process.exit(failures ? 1 : 0);
})();
