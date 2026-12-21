/*
 * 美术资产导出脚本（开发工具，不参与运行时）
 * 用法：node tools/export_art.js
 * 依赖本机 Chrome/Chromium（可用环境变量 CHROME 指定路径）+ Node 22（原生 WebSocket/fetch）
 * 作用：用游戏内同一套矢量绘制函数，导出透明背景的角色动作图集 PNG + JSON 锚点配置，供归档/复用。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.TEMP ? path.join(process.env.TEMP, 'bbshot_artexport_' + Date.now()) : path.join(ROOT, '.artexport');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 10800 + Math.floor(Math.random() * 400);
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const proc = spawn(CHROME, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--mute-audio',
    `--remote-debugging-port=${PORT}`, '--user-data-dir=' + path.join(OUT, 'profile'), 'about:blank'], { stdio: 'ignore' });
  let wsUrl = null;
  for (let i = 0; i < 90; i++) {
    await sleep(150);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch (e) {}
  }
  if (!wsUrl) throw new Error('Chrome 未启动');
  const ws = new WebSocket(wsUrl);
  let id = 0; const pend = new Map();
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) {
      const p = pend.get(m.id); pend.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id; pend.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
    return r.result.value;
  };
  try {
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await send('Page.navigate', { url: 'file:///' + ROOT.replace(/\\/g, '/') + '/index.html?debug' });
    await sleep(1200);

    // 1) 角色动作图集：3 点位 × 4 阶段（透明背景，2x 导出，帧 560×800，锚点 (140,190) 虚拟像素）
    const sheetInfo = await ev(`(() => {
      const bb = window.__bb, S = bb.S;
      const FR = { w: 280, h: 400, anchorX: 140, anchorY: 190, scale: 2 };
      const x0 = bb.CAM.handX - FR.anchorX, y0 = bb.CAM.handY - FR.anchorY;
      const phases = [
        { id: 'ready',   label: '持球准备',   ms: 0,    loop: true,  setup: (sp) => { S.phase='ready'; S.aim={active:false,moved:false,len:0}; S.react=null; S.followT=0; S.stepT=0; S.watchT=0; S.followDur=sp.follow; } },
        { id: 'aim',     label: '拖拽蓄力',   ms: 0,    loop: true,  setup: (sp) => { S.phase='aim'; S.aim={active:true,moved:true,len:150}; S.react=null; S.followT=0; S.stepT=0; S.watchT=0; S.followDur=sp.follow; } },
        { id: 'release', label: '投篮出手',   ms: 170,  loop: false, setup: (sp) => { S.phase='fly'; S.aim={active:false,moved:false,len:0}; S.followDur=sp.follow; S.followT=sp.follow*0.58; S.watchT=0; S.lastDip=(sp.hold + sp.crouch*0.72); S.react=null; } },
        { id: 'follow',  label: '随手定格',   ms: 600,  loop: true,  setup: (sp) => { S.phase='fly'; S.aim={active:false,moved:false,len:0}; S.followDur=sp.follow; S.followT=0; S.watchT=0.45; S.lastDip=0; S.react=null; } },
      ];
      const spots = ['ft','two','three'];
      const framePngs = {};
      const meta = { source:'tools/export_art.js（与游戏运行时同一套 Canvas 矢量角色绘制函数）', frame: FR, cols: phases.length, rows: spots.length, frames: [] };
      for (let r = 0; r < spots.length; r++) {
        for (let c = 0; c < phases.length; c++) {
          S.spotIdx = r;
          phases[c].setup(bb.SPOTS[r]);
          const cv = document.createElement('canvas'); cv.width = FR.w * FR.scale; cv.height = FR.h * FR.scale;
          const ctx2 = cv.getContext('2d');
          ctx2.scale(FR.scale, FR.scale); ctx2.translate(-x0, -y0);
          bb.drawPlayer(ctx2);
          framePngs[spots[r] + '_' + phases[c].id] = cv.toDataURL('image/png');
          meta.frames.push({ id: spots[r] + '_' + phases[c].id, row: r, col: c, spot: bb.SPOTS[r].key, spotName: bb.SPOTS[r].name, phase: phases[c].id, label: phases[c].label, durationMs: phases[c].ms, loop: phases[c].loop });
        }
      }
      // 反应帧
      S.spotIdx = 0;
      const reactions = [
        { id: 'make',   label: '命中反应（轻跳握拳）', spot: 0, type: 'make',   dur: 0.72, t: 0.2 },
        { id: 'miss',   label: '失手反应（垂肩低头）', spot: 0, type: 'miss',   dur: 0.6,  t: 0.24 },
        { id: 'buzzer', label: '压哨绝杀（双臂高举）', spot: 2, type: 'buzzer', dur: 1.0,  t: 0.3 },
      ];
      for (const rc of reactions) {
        S.spotIdx = rc.spot; S.phase = 'fly'; S.followT = 0; S.watchT = 0.45; S.aim = {active:false,moved:false,len:0}; S.lastDip = 0; S.followDur = bb.SPOTS[rc.spot].follow;
        S.react = { type: rc.type, t: rc.t, dur: rc.dur };
        const cv = document.createElement('canvas'); cv.width = FR.w * FR.scale; cv.height = FR.h * FR.scale;
        const ctx2 = cv.getContext('2d');
        ctx2.scale(FR.scale, FR.scale); ctx2.translate(-x0, -y0);
        bb.drawPlayer(ctx2);
        framePngs['reaction_' + rc.id] = cv.toDataURL('image/png');
        meta.frames.push({ id: 'reaction_' + rc.id, row: 0, col: 0, spot: bb.SPOTS[rc.spot].key, reaction: rc.type, label: rc.label, durationMs: Math.round(rc.dur * 1000), loop: false });
      }
      S.react = null; S.phase = 'ready'; S.spotIdx = 0; S.watchT = 0;
      return JSON.stringify({ meta, framePngs });
    })()`);
    const parsed = JSON.parse(sheetInfo);
    const meta = parsed.meta;

    // 逐帧写盘 + 合成图集
    const sharp = null;
    // 用浏览器画布合成图集，再取回（避免 Node 依赖图像库）
    // 先在 Node 侧把每帧 PNG 保存成临时文件即可，由页面读取 file:/// 合成受限，改为在浏览器内已经保存的 dataURL 重新组合：
    // 简化：直接在 Node 里把帧写入 art/sprites/frames/ 并生成图集由第二个 evaluate 完成。
    const framesDir = path.join(ROOT, 'art', 'sprites', 'frames');
    fs.mkdirSync(framesDir, { recursive: true });
    const frameNames = [];
    for (const [name, dataUrl] of Object.entries(parsed.framePngs)) {
      fs.writeFileSync(path.join(framesDir, name + '.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
      frameNames.push(name);
    }

    // 合成图集：在页面里读取 dataURL 重绘
    const sheetDataUrl = await ev(`(async () => {
      const src = ${JSON.stringify(parsed.framePngs)};
      const meta = ${JSON.stringify(meta)};
      const phases = ['ready','aim','release','follow'];
      const spots = ['ft','two','three'];
      const fw = meta.frame.w * meta.frame.scale, fh = meta.frame.h * meta.frame.scale;
      const cv = document.createElement('canvas'); cv.width = fw * phases.length; cv.height = fh * spots.length;
      const ctx2 = cv.getContext('2d');
      const load = u => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; });
      for (let r = 0; r < spots.length; r++) for (let c = 0; c < phases.length; c++) {
        const im = await load(src[spots[r] + '_' + phases[c]]);
        ctx2.drawImage(im, c * fw, r * fh);
      }
      return cv.toDataURL('image/png');
    })()`);
    fs.writeFileSync(path.join(ROOT, 'art', 'sprites', 'player_poses.png'), Buffer.from(sheetDataUrl.split(',')[1], 'base64'));

    const reactMeta = { source: meta.source, frame: meta.frame, cols: 3, rows: 1, order: ['make','miss','buzzer'], frames: meta.frames.filter(f => f.reaction) };
    const reactDataUrl = await ev(`(async () => {
      const src = ${JSON.stringify(parsed.framePngs)};
      const fw = ${meta.frame.w * meta.frame.scale}, fh = ${meta.frame.h * meta.frame.scale};
      const ids = ['make','miss','buzzer'];
      const cv = document.createElement('canvas'); cv.width = fw * ids.length; cv.height = fh;
      const ctx2 = cv.getContext('2d');
      const load = u => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; });
      for (let i = 0; i < ids.length; i++) {
        const im = await load(src['reaction_' + ids[i]]);
        ctx2.drawImage(im, i * fw, 0);
      }
      return cv.toDataURL('image/png');
    })()`);
    fs.writeFileSync(path.join(ROOT, 'art', 'sprites', 'player_reactions.png'), Buffer.from(reactDataUrl.split(',')[1], 'base64'));

    fs.writeFileSync(path.join(ROOT, 'art', 'sprites', 'player_poses.json'), JSON.stringify(meta, null, 2));
    fs.writeFileSync(path.join(ROOT, 'art', 'sprites', 'player_reactions.json'), JSON.stringify(reactMeta, null, 2));

    // 2) 场景背景参考层（无 HUD，完整合成，2x）：用于文档/分享
    await send('Page.navigate', { url: 'file:///' + ROOT.replace(/\\/g, '/') + '/index.html?debug&autostart' });
    await sleep(700);
    await ev(`btnMute.click(); __bb.S.hintT = 0;`);
    const sceneDataUrl = await ev(`(() => { __bb.render(); return document.getElementById('c').toDataURL('image/png'); })()`);
    fs.writeFileSync(path.join(ROOT, 'art', 'layers', 'scene_ft_ready.png'), Buffer.from(sceneDataUrl.split(',')[1], 'base64'));

    console.log('exported:', frameNames.length, 'frames + sheets -> art/sprites');
  } finally {
    ws.close(); proc.kill();
    await sleep(300);
  }
})().catch(e => { console.error('EXPORT FAIL', e); process.exit(1); });
