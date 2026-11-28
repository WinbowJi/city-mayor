/* Chrome 自测的进程清理与启动护栏（仅 Windows 需要，非 Windows 自动回退）：
 * headless 浏览器主进程退出瞬间，renderer/utility/crashpad 等子进程可能被系统重新领养
 * （父子关系断裂）成为孤儿，且 taskkill /F 后浏览器进程对象与 _dev/profile 单实例锁的
 * 释放还有数秒延迟；紧接着启动的同 profile 自测会被 Chrome 单实例机制转发，连不上自己的
 * 调试端口而报 "no target"，表现为间歇性失败（flaky）。两道保险：
 *   1) 退出时 killChromeTree：先按进程树杀，再按 --user-data-dir 精确补杀被领养的孤儿；
 *   2) 启动前 awaitProfileClear：轮询直到该 profile 的 Chrome 全部消失（必要时先补杀），
 *      确认单实例锁真正释放后再 spawn。
 * 全程只按本测试 profile 的命令行匹配，绝不误伤用户日常浏览器；纯 Node 标准库 + 系统内置
 * taskkill/powershell，零新增依赖。 */
const { spawnSync } = require('child_process');

function profilePs(inner) {
  return [
    "$d = $env:CM_CHROME_PROFILE",
    "Get-CimInstance Win32_Process -Filter \"name='chrome.exe'\" | ForEach-Object {",
    "  $cl = $_.CommandLine -replace '\"',''",
    "  if (($cl -like \"*--user-data-dir=$d *\") -or ($cl -like \"*--user-data-dir=$d\")) {",
    '    ' + inner,
    "  }",
    "}"
  ].join('\n');
}

function runProfilePs(profileDir, inner) {
  const encoded = Buffer.from(profilePs(inner), 'utf16le').toString('base64');
  return spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    encoding: 'utf8',
    env: Object.assign({}, process.env, { CM_CHROME_PROFILE: String(profileDir) })
  });
}

/* 仍占用该 profile 的 chrome.exe PID 列表（数字数组）；profile 与 profile2 靠完整路径区分 */
function scanProfilePids(profileDir) {
  const out = runProfilePs(profileDir, '$_.ProcessId');
  return String(out.stdout || '').split(/\r?\n/).map(s => parseInt(s.trim(), 10)).filter(n => n > 0);
}

function taskkillPid(pid) {
  try {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch (e) { }
}

/* 一次性按 profile 扫描并强杀整棵进程树（含被重新领养的孤儿） */
function killProfileChrome(profileDir) {
  runProfilePs(profileDir, '& taskkill /pid $_.ProcessId /T /F 2>$null');
}

/* 退出清理：先杀 spawn 出的进程树，再按 profile 补杀孤儿 */
function killChromeTree(chrome, profileDir) {
  if (process.platform !== 'win32') {
    if (chrome && chrome.pid) {
      try { chrome.kill(); } catch (e) { }
    }
    return;
  }
  if (chrome && chrome.pid) {
    taskkillPid(chrome.pid);
  }
  if (profileDir) {
    killProfileChrome(profileDir);
  }
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/* 启动护栏：轮询直到该 profile 无残留 chrome（单实例锁已释放）；首轮若发现残留先补杀。
 * 返回 true 表示已清空可安全 spawn；false 表示超时仍有残留，调用方应中止以免必然 flaky。 */
async function awaitProfileClear(profileDir, timeoutMs) {
  if (process.platform !== 'win32' || !profileDir) return true;
  const deadline = Date.now() + (timeoutMs || 10000);
  let swept = false;
  while (Date.now() < deadline) {
    const pids = scanProfilePids(profileDir);
    if (pids.length === 0) return true;
    if (!swept) {
      killProfileChrome(profileDir);
      swept = true;
    }
    await sleep(200);
  }
  return scanProfilePids(profileDir).length === 0;
}

module.exports = { killChromeTree, awaitProfileClear };