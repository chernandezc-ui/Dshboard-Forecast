const { spawn } = require('child_process');
const [exe, url, port, ud] = process.argv.slice(2);
const p = spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${ud}`, `--remote-debugging-port=${port}`, url], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let targets;
  for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find(t => t.type === 'page' && t.url.startsWith('file:'))) break; } catch (e) {} await sleep(500); }
  const t = targets.find(t => t.type === 'page' && t.url.startsWith('file:'));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  const res = await new Promise(r => { ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id === 1) r(d); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: "new Promise(r => setTimeout(r, 12000)).then(() => document.getElementById('out').textContent)", awaitPromise: true, returnByValue: true } })); });
  console.log(res.result.result.value);
  ws.close(); p.kill();
  setTimeout(() => process.exit(0), 500);
})().catch(e => { console.log('ERR', e.message); p.kill(); process.exit(1); });
