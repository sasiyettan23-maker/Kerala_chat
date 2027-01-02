const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const shared = require('./shared');
const MAX_STAGE = 8;
const server = http.createServer((req, res) => {
  fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
    res.writeHead(err ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data || 'Error');
  });
});
const io = new Server(server, { maxHttpBufferSize: 3e6 });
const users = new Map();
const history = [];

const ice = [{ urls: 'stun:stun.l.google.com:19302' }];
if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL, username: process.env.TURN_USER, credential: process.env.TURN_PASS });

const list = () => [...users].map(([id, u]) => ({ id, ...u }));
const update = () => io.to('room').emit('users', list());

io.on('connection', socket => {
  let last = 0;
  socket.on('join', (name, done) => {
    name = String(name || '').trim().slice(0, 18);
    if (!name || typeof done !== 'function' || users.has(socket.id)) return;
    users.set(socket.id, { name, stage: false, muted: false, hand: false });
    socket.join('room');
    done({ id: socket.id, history, ice });
    socket.to('room').emit('joined', socket.id);
    update();
  });

  socket.on('profile', p => {
    const u = users.get(socket.id);
    if (!u || !p) return;
    u.av = String(p.av || '').slice(0, 4);
    u.color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '';
    u.status = String(p.status || '').slice(0, 60);
    u.pmOff = !!p.pmOff;
    update();
  });

  socket.on('msg', m => {
    const u = users.get(socket.id);
    if (!u || !m || Date.now() - last < 500) return;
    const msg = { name: u.name, time: Date.now(), type: m.type };
    const st = m.style || {}, hex = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '';
    msg.style = { av: String(st.av || '').slice(0, 4), color: hex(st.color), tc: hex(st.tc), bold: !!st.bold, serif: !!st.serif };
    if (m.re) msg.re = String(m.re).slice(0, 80);
    if (m.type === 'text') msg.text = String(m.text || '').slice(0, 500);
    else if (m.type === 'anim' && /^[0-9a-f_]{4,20}$/.test(m.code)) msg.code = m.code;
    else if (m.type === 'voice' && Buffer.isBuffer(m.audio) && /^audio\//.test(m.mime)) { msg.audio = m.audio; msg.mime = String(m.mime).slice(0, 60); }
    else if (m.type === 'img' && Buffer.isBuffer(m.img) && m.img.length < 8e5) msg.img = m.img;
    else return;
    if (msg.type === 'text' && !msg.text.trim()) return;
    last = Date.now();
    if (m.to) {
      if (!users.has(m.to) || users.get(m.to).pmOff) return;
      msg.pm = users.get(m.to).name;
      return io.to(m.to).to(socket.id).emit('msg', msg);
    }
    history.push(msg);
    if (history.length > 40) history.shift();
    io.to('room').emit('msg', msg);
  });

  socket.on('state', (s, done) => {
    const u = users.get(socket.id);
    if (!u || !s) return;
    if (s.stage && !u.stage && list().filter(x => x.stage).length >= MAX_STAGE) return done && done(false);
    u.stage = !!s.stage; u.muted = !!s.muted; u.hand = !!s.hand;
    if (done) done(true);
    update();
  });

  socket.on('signal', d => {
    if (users.has(socket.id) && d && users.has(d.to)) io.to(d.to).emit('signal', { ...d, from: socket.id });
  });

  socket.on('disconnect', () => {
    if (users.delete(socket.id)) update();
  });
});

server.listen(process.env.PORT || 3000, () => console.log('Server running'));
