const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PERIOD = Number(process.env.PERIOD_MS) || 5 * 60 * 1000;
const EFFECTS = ['bounce', 'shake', 'rainbow', 'big', 'secret', 'fireworks', 'hearts'];
const AVATARS = ['🐱', '🐶', '🐰', '🐻', '🐼', '🦊', '🐸', '🐧'];
const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));

// ห้องและข้อความเก็บในหน่วยความจำเท่านั้น ไม่เขียนลงดิสก์
const rooms = new Map(); // รหัสห้อง -> { clients, messages }
let nextId = 1;
let nextMid = 1;
const REACTIONS = ['❤️', '😂', '👍'];
const nextClear = () => (Math.floor(Date.now() / PERIOD) + 1) * PERIOD;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});
const wss = new WebSocketServer({ server, maxPayload: 4096 });

// ส่งให้ผู้ใช้เฉพาะจำนวนคนอ่าน ไม่ส่งรายชื่อ
const hide = (k, v) => (k === 'reads' && Array.isArray(v) ? v.length : v);
const send = (ws, data) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data, hide)); };
const broadcast = (room, data, except) => { for (const c of room.clients) if (c !== except) send(c, data); };
const online = room => broadcast(room, { type: 'online', count: room.clients.size });

wss.on('connection', ws => {
  let room, code, name, avatar, last = 0, lastTyping = 0;
  let id;
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const now = Date.now();
    if (m?.type === 'join' && !room) {
      const c = String(m.code ?? '').trim();
      const n = String(m.name ?? '').trim().slice(0, 24);
      if (!n || !/^[0-9]{4}$/.test(c)) return; // รหัสห้องเป็นตัวเลขเท่านั้น
      name = n; code = c;
      avatar = AVATARS.includes(m.avatar) ? m.avatar : '';
      room = rooms.get(code);
      if (!room) rooms.set(code, room = { clients: new Set(), messages: [], ids: new Map() });
      // key เป็นความลับของแต่ละเครื่อง ใช้จำว่าเป็นคนเดิมเมื่อต่อใหม่ ไม่ส่งให้คนอื่น
      const key = String(m.key ?? '').slice(0, 64) || String(Math.random());
      if (!room.ids.has(key)) room.ids.set(key, nextId++);
      id = room.ids.get(key);
      room.clients.add(ws);
      send(ws, { type: 'init', you: id, messages: room.messages, left: nextClear() - now });
      broadcast(room, { type: 'notice', text: `${name} เข้าห้องแล้ว` }, ws);
      online(room);
    } else if (!room) {
      return;
    } else if (m?.type === 'typing') {
      if (now - lastTyping < 1000) return;
      lastTyping = now;
      broadcast(room, { type: 'typing', id, name }, ws);
    } else if (m?.type === 'read') {
      if (!Array.isArray(m.mids)) return;
      for (const msg of room.messages) {
        if (msg.id === id || !m.mids.includes(msg.mid) || msg.reads.includes(id)) continue;
        msg.reads.push(id);
        broadcast(room, { type: 'read', mid: msg.mid, reads: msg.reads.length });
      }
    } else if (m?.type === 'react') {
      const msg = room.messages.find(x => x.mid === m.mid);
      if (!msg || !REACTIONS.includes(m.emoji)) return;
      const who = msg.reactions[m.emoji] ||= [];
      const i = who.indexOf(id);
      if (i < 0) who.push(id); else who.splice(i, 1); // กดซ้ำเพื่อยกเลิก
      broadcast(room, { type: 'react', mid: msg.mid, reactions: msg.reactions });
    } else if (m?.type === 'msg') {
      const text = String(m.text ?? '').trim().slice(0, 500);
      if (!text || now - last < 500) return; // กันส่งรัว
      last = now;
      lastTyping = 0;
      const fx = EFFECTS.includes(m.fx) ? m.fx : '';
      const to = room.messages.find(x => x.mid === m.replyTo);
      const reply = to ? { name: to.name, text: to.fx === 'secret' ? 'ข้อความลับ' : to.text.slice(0, 80) } : null;
      const msg = { reply, avatar, mid: nextMid++, id, name, text, fx, at: now, reactions: {}, reads: [] };
      room.messages.push(msg);
      if (room.messages.length > 200) room.messages.shift();
      broadcast(room, { type: 'msg', msg });
    }
  });
  ws.on('close', () => {
    if (!room) return;
    room.clients.delete(ws);
    broadcast(room, { type: 'stop', id });
    broadcast(room, { type: 'notice', text: `${name} ออกจากห้อง` });
    online(room);
    if (!room.clients.size && !room.messages.length) rooms.delete(code);
  });
});

(function schedule() {
  setTimeout(() => {
    for (const [code, room] of rooms) {
      room.messages = [];
      broadcast(room, { type: 'clear', left: PERIOD });
      if (!room.clients.size) rooms.delete(code);
    }
    schedule();
  }, nextClear() - Date.now() + 20);
})();

server.listen(PORT, () => console.log('เปิดที่ http://localhost:' + PORT));
