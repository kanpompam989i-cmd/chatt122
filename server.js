const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PERIOD = Number(process.env.PERIOD_MS) || 5 * 60 * 1000;
const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));

// ข้อความเก็บในหน่วยความจำเท่านั้น ไม่เขียนลงดิสก์
let messages = [];
const nextClear = () => (Math.floor(Date.now() / PERIOD) + 1) * PERIOD;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});
const wss = new WebSocketServer({ server, maxPayload: 4096 });

function broadcast(data) {
  const s = JSON.stringify(data);
  for (const c of wss.clients) if (c.readyState === WebSocket.OPEN) c.send(s);
}
const online = () => broadcast({ type: 'online', count: wss.clients.size });

wss.on('connection', ws => {
  let last = 0;
  ws.on('error', () => {});
  ws.send(JSON.stringify({ type: 'init', messages, left: nextClear() - Date.now() }));
  online();
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const name = String(m?.name ?? '').trim().slice(0, 24);
    const text = String(m?.text ?? '').trim().slice(0, 500);
    if (!name || !text || Date.now() - last < 500) return; // กันส่งรัว
    last = Date.now();
    const msg = { name, text, at: last };
    messages.push(msg);
    if (messages.length > 200) messages.shift();
    broadcast({ type: 'msg', msg });
  });
  ws.on('close', online);
});

(function schedule() {
  setTimeout(() => {
    messages = [];
    broadcast({ type: 'clear', left: PERIOD });
    schedule();
  }, nextClear() - Date.now() + 20);
})();

server.listen(PORT, () => console.log('เปิดที่ http://localhost:' + PORT));
