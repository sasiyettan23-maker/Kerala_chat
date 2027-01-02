import * as THREE from '/three.js';
import { MAP, SPEED, EYES, PLANE_Y, WEAPONS, makeMap, collide, raycast } from '/shared.js';
import { makeSoldier, animate, LOOKS } from '/character.js';
import { buildWorld, makeSky, makePlane, block } from '/world.js';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const mobile = matchMedia('(pointer:coarse)').matches || new URLSearchParams(location.search).has('touch');
if (mobile) document.body.classList.add('mobile');

// ---------- saved settings ----------
const store = { get(k) { try { return localStorage.getItem('lz.'+k); } catch { return null; } }, set(k,v) { try { localStorage.setItem('lz.'+k,v); } catch {} } };
const settings = { quality:mobile ? 'medium' : 'high', sens:1, adsSens:1, size:1, volume:0.6, leftFire:true, autoLoot:true, invert:false, fps:false };
try { Object.assign(settings, JSON.parse(store.get('settings')) || {}); } catch {}
let token = store.get('token');
if (!token) { token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join(''); store.set('token', token); }
let look = [0,0,0]; try { look = JSON.parse(store.get('look')) || look; } catch {}

// ---------- renderer and scenes ----------
const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:'high-performance' });
document.body.prepend(renderer.domElement);
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe3ee, 150, 600);
const sky = makeSky(); scene.add(sky);
scene.add(new THREE.HemisphereLight(0xdfefff, 0x556040, 1.9));
const sun = new THREE.DirectionalLight(0xffedc8, 2.2); sun.shadow.mapSize.set(1024,1024);
Object.assign(sun.shadow.camera, { left:-45, right:45, top:45, bottom:-45, near:1, far:260 }); sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);
const planeModel = makePlane(); planeModel.visible = false; scene.add(planeModel);

const lobbyScene = new THREE.Scene(); lobbyScene.background = new THREE.Color(0x24343c);
lobbyScene.add(new THREE.HemisphereLight(0xcfe8ff, 0x30281c, 2));
const spot = new THREE.DirectionalLight(0xffd9a0, 2.5); spot.position.set(3,6,-4); spot.castShadow = true; lobbyScene.add(spot);
const floor = new THREE.Mesh(new THREE.CylinderGeometry(3.4,3.8,0.3,40), new THREE.MeshLambertMaterial({ color:0x4a5a50 }));
floor.position.y = -0.15; floor.receiveShadow = true; lobbyScene.add(floor);
const crateMat = new THREE.MeshLambertMaterial({ color:0x6a5836 });
for (const [x,z,s] of [[-4,3,1.4],[-3,4,0.9],[4.2,3,1.2],[5,1.5,0.8]]) block(lobbyScene,s,s,s,x,s/2-0.3,z,crateMat);

let lineup = [];
function showLineup() {
  for (const c of lineup) lobbyScene.remove(c.root);
  const others = social?.party?.members.filter(m => m.code !== social.me.code) || [];
  lineup = [{ look }, ...others].map((m,i) => {
    const c = makeSoldier(m.look); c.weapon = i ? 'smg' : 'rifle';
    c.root.position.set([0,-1.5,1.5,-2.7][i], 0, i ? 0.6 : 0); c.root.rotation.y = i ? [0,-0.15,0.15,-0.25][i] : 0.25;
    lobbyScene.add(c.root); return c;
  });
}

let map = makeMap(1), world = null, seedNow = 1;
function loadWorld(seed) {
  seedNow = seed;
  if (world) { scene.remove(world); world.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
  map = makeMap(seed); world = buildWorld(map, seed, settings.quality); scene.add(world);
}
function applySettings() {
  store.set('settings', JSON.stringify(settings));
  const q = settings.quality;
  renderer.setPixelRatio(Math.min(devicePixelRatio, { low:1, medium:1.5, high:2 }[q]));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix();
  sun.castShadow = renderer.shadowMap.enabled = q !== 'low';
  document.documentElement.style.setProperty('--s', settings.size);
  $('bFire2').style.display = settings.leftFire ? '' : 'none';
}
addEventListener('resize', applySettings);
applySettings();

// ---------- sound ----------
let audio;
function noise(volume, length, tone) {
  volume *= settings.volume;
  if (!audio || volume < 0.006) return;
  const n = Math.floor(audio.sampleRate*length), buf = audio.createBuffer(1,n,audio.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random()*2-1) * Math.pow(1-i/n, 4);
  const src = audio.createBufferSource(), gain = audio.createGain(), filter = audio.createBiquadFilter();
  gain.gain.value = volume; filter.type = 'lowpass'; filter.frequency.value = tone;
  src.buffer = buf; src.connect(filter).connect(gain).connect(audio.destination); src.start();
}

// ---------- network ----------
const me = { id:0, team:0, x:0, y:0, z:0, vy:0, yaw:0, pitch:0, stance:0, mode:'ground', alive:false };
const others = new Map(), loot = new Map(), fx = [], corpses = [];
const noInv = { hp:100, armor:0, weapons:[null,null], slot:0, ammo:0, meds:0, kills:0 };
let inv = noInv, reloadUntil = 0, healUntil = 0, state = null, social = null;
let ws, inMatch = false, ping = 0, banner = '', bannerUntil = 0, spectate = null;
const out = m => ws?.readyState === 1 && ws.send(JSON.stringify(m));
const say = (text, secs) => { banner = text; bannerUntil = performance.now() + secs*1000; };
let toastTimer;
function toast(text, action) {
  const t = $('toast'); t.replaceChildren(el('span', text)); t.style.display = 'flex';
  clearTimeout(toastTimer);
  if (action) { const b = el('button', action[0], 'y'), x = el('button','✕'); b.onclick = () => { action[1](); t.style.display = 'none'; }; x.onclick = () => t.style.display = 'none'; t.append(b,x); }
  toastTimer = setTimeout(() => t.style.display = 'none', action ? 20000 : 2500);
}
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => out({ t:'hello', token, name:store.get('name') || '', look });
  ws.onmessage = e => onMessage(JSON.parse(e.data));
  ws.onclose = () => { exitMatch(); social = null; $('card').textContent = 'Reconnecting…'; setTimeout(connect, 2500); };
}

function button(text, fn, cls) { const b = el('button', text, cls); b.onclick = fn; return b; }
function renderSocial() {
  const s = social, st = s.me.stats;
  $('card').replaceChildren(el('b', s.me.name), el('div', `ID ${s.me.code}`), el('div', `${st.matches} matches · ${st.wins} wins · ${st.kills} kills`));
  $('myId').textContent = s.me.code;
  if (document.activeElement !== $('name')) $('name').value = s.me.name;
  $('badge').textContent = s.requests.length || '';
  const list = $('list'); list.replaceChildren();
  const row = (label, ...buttons) => { const r = el('div',undefined,'row'); r.append(el('span',label), ...buttons); list.append(r); };
  for (const r of s.requests) row(`${r.name} wants to be friends`, button('Accept', () => out({t:'accept',code:r.code}),'y'), button('✕', () => out({t:'decline',code:r.code})));
  for (const f of [...s.friends].sort((a,b) => b.online-a.online)) {
    const btns = f.online && !f.playing ? [button('Invite', () => out({t:'invite',code:f.code}),'y')] : [];
    btns.push(button('Remove', e => { if (e.target.textContent === 'Sure?') out({t:'remove',code:f.code}); else e.target.textContent = 'Sure?'; }));
    row(`${f.playing ? '🟡' : f.online ? '🟢' : '⚫'} ${f.name}`, ...btns);
  }
  if (!s.friends.length && !s.requests.length) row('No friends yet. Share your ID.');
  const squad = $('squad'); squad.replaceChildren();
  const leader = !s.party || s.party.leader === s.me.code;
  if (s.party) {
    for (const m of s.party.members) squad.append(el('div', `${m.code === s.party.leader ? '★' : '•'} ${m.name}`));
    squad.append(button('Leave squad', () => out({t:'leaveParty'})));
  }
  $('start').textContent = leader ? 'START' : 'WAITING…'; $('start').disabled = !leader;
  showLineup();
}

function enterMatch() {
  inMatch = true; $('lobby').style.display = 'none'; $('game').style.display = 'block';
  document.querySelectorAll('.panel').forEach(p => p.style.display = 'none');
}
function exitMatch() {
  inMatch = false; state = null; inv = noInv; me.alive = false; firing = false; aiming = false; bannerUntil = 0;
  $('lobby').style.display = ''; $('game').style.display = 'none'; planeModel.visible = false; $('feed').replaceChildren();
  for (const p of others.values()) scene.remove(p.c.root); others.clear();
  for (const id of [...loot.keys()]) removeLoot(id);
  for (const c of corpses.splice(0)) scene.remove(c.c.root);
  document.exitPointerLock?.();
}

const LOOT = { pistol:0xbbbbbb, smg:0xffa030, rifle:0xff5030, shotgun:0xb060ff, sniper:0x30e0ff, medkit:0xffffff, armor:0x3070ff, ammo:0xd8c020 };
const LABEL = { medkit:'Medkit', armor:'Armor vest', ammo:'Ammo' };
function addLoot(it) {
  const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color:LOOT[it.type], emissive:LOOT[it.type], emissiveIntensity:0.25 });
  if (it.type === 'medkit') { block(g,0.6,0.35,0.6,0,0,0,m,false); const red = new THREE.MeshLambertMaterial({ color:0xdd2222 }); block(g,0.42,0.05,0.12,0,0.2,0,red,false); block(g,0.12,0.05,0.42,0,0.2,0,red,false); }
  else if (it.type === 'armor') { block(g,0.6,0.6,0.28,0,0.05,0,m,false); block(g,0.16,0.2,0.28,-0.2,0.45,0,m,false); block(g,0.16,0.2,0.28,0.2,0.45,0,m,false); }
  else if (it.type === 'ammo') block(g,0.45,0.3,0.3,0,0,0,m,false);
  else { block(g,it.type === 'pistol' ? 0.5 : 1.1,0.16,0.14,0,0,0,m,false); block(g,0.15,0.34,0.12,-0.2,-0.2,0,m,false); }
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.5,0.62,20), new THREE.MeshBasicMaterial({ color:LOOT[it.type], transparent:true, opacity:0.6 }));
  halo.rotation.x = -Math.PI/2; halo.position.y = -0.4; g.add(halo);
  g.position.set(it.x,0.45,it.z); scene.add(g); loot.set(it.id, { ...it, g });
}
function removeLoot(id) { const l = loot.get(id); if (l) { scene.remove(l.g); loot.delete(id); } }

function onMessage(m) {
  if (m.t === 'social') { social = m; renderSocial(); }
  else if (m.t === 'note') toast(m.text);
  else if (m.t === 'invite') toast(`${m.name} invited you to a squad`, ['Join', () => out({t:'join',code:m.code})]);
  else if (m.t === 'welcome') {
    exitMatch(); loadWorld(m.seed); m.loot.forEach(addLoot);
    Object.assign(me, { id:m.id, team:m.team, x:m.x, y:0, z:m.z, vy:0, pitch:0, stance:0, mode:'ground', alive:m.alive });
    enterMatch(); if (!m.alive) say('Match in progress\nWatching', 6);
  } else if (m.t === 'left') exitMatch();
  else if (m.t === 'spawn') { me.mode = 'plane'; me.y = PLANE_Y; me.stance = 0; me.alive = true; me.pitch = -0.35; say('Choose your drop spot, then tap JUMP', 5); }
  else if (m.t === 'eject') Object.assign(me, { mode:'fall', x:m.x, y:m.y, z:m.z, vy:0 });
  else if (m.t === 'correct') { me.x = m.x; me.z = m.z; }
  else if (m.t === 'inv') { inv = m; reloadUntil = m.reload ? performance.now()+m.reload*1000 : 0; healUntil = m.heal ? performance.now()+m.heal*1000 : 0; }
  else if (m.t === 'state') { if (inMatch) { state = m; syncPlayers(); } }
  else if (m.t === 'loot+') addLoot(m.item);
  else if (m.t === 'loot-') removeLoot(m.id);
  else if (m.t === 'shot') shot(m);
  else if (m.t === 'hit') { $('cross').style.filter = m.head ? 'brightness(.6) sepia(1) saturate(20) hue-rotate(-50deg)' : 'sepia(1) saturate(9)'; setTimeout(() => $('cross').style.filter = '', 140); noise(0.4,0.04,6000); }
  else if (m.t === 'hurt') { $('hurt').style.opacity = 0.8; setTimeout(() => $('hurt').style.opacity = 0, 250); }
  else if (m.t === 'kill') {
    const line = el('div', `${m.killer} ⚔ ${m.victim}${m.weapon ? ' ('+m.weapon+')' : ''}`);
    $('feed').append(line); setTimeout(() => line.remove(), 6000);
    while ($('feed').children.length > 4) $('feed').firstChild.remove();
    const c = makeSoldier(m.look); c.root.position.set(m.body[0],0,m.body[1]); c.root.rotation.y = m.body[2]; scene.add(c.root);
    animate(c, { speed:0, stance:0, mode:'ground' }, 1); corpses.push({ c, t:0 });
    if (m.kid === me.id) say(`You eliminated ${m.victim}`, 2.5);
    if (m.vid === me.id) { me.alive = false; say(`Eliminated by ${m.killer}\n#${m.place}\nWatching…`, 8); }
  } else if (m.t === 'end') say(m.team === me.team ? '🏆 WINNER!\nYou are the last squad standing' : m.winner ? `${m.winner} wins the match` : 'Match over', 12);
  else if (m.t === 'pong') ping = Math.round(performance.now() - m.at);
}

function syncPlayers() {
  const seen = new Set();
  for (const [id,x,y,z,yaw,stance,name,mode,team,lk,weapon,aim,armor,reload] of state.players) {
    if (id === me.id) continue;
    seen.add(id);
    let p = others.get(id);
    if (!p) { p = { c:makeSoldier(lk), x, y, z, speed:0 }; scene.add(p.c.root); others.set(id,p); }
    Object.assign(p, { id, tx:x, ty:y, tz:z, yaw, stance, name, mode, team, weapon:weapon || null, aim, armor, reload });
  }
  for (const [id,p] of others) if (!seen.has(id)) { scene.remove(p.c.root); others.delete(id); }
}
function shot(m) {
  const from = new THREE.Vector3(...m.o); from.y -= 0.25;
  for (const e of m.ends) {
    const end = new THREE.Vector3(...e), dir = end.clone().sub(from).normalize();
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from.clone().addScaledVector(dir,0.9), end]), new THREE.LineBasicMaterial({ color:0xffe9a0 }));
    scene.add(line); fx.push({ o:line, t:0.07 });
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.1,5,4), new THREE.MeshBasicMaterial({ color:0xd8c8a0 }));
    puff.position.copy(end); scene.add(puff); fx.push({ o:puff, t:0.15 });
    if (m.id === me.id && e === m.ends[0]) {
      const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09,6,4), new THREE.MeshBasicMaterial({ color:0xffc040 }));
      flash.position.copy(from).addScaledVector(dir,1); scene.add(flash); fx.push({ o:flash, t:0.05 });
    }
  }
  noise(0.5 / (1 + Math.hypot(m.o[0]-me.x, m.o[2]-me.z)/14), 0.2, m.id === me.id ? 5000 : 1800);
}

// ---------- lobby buttons ----------
const startAudio = () => { try { audio ||= new AudioContext(); audio.resume(); } catch {} };
function fullscreen() {
  if (!mobile) return;
  document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
}
$('start').onclick = () => { startAudio(); fullscreen(); out({ t:'play', room:$('room').value }); };
$('exit').onclick = e => { e.target.blur(); out({t:'leave'}); };
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => $(b.dataset.open).style.display = 'block');
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('.panel').style.display = 'none');
document.querySelectorAll('[data-look]').forEach(b => b.onclick = () => {
  const i = +b.dataset.look, list = Object.values(LOOKS)[i];
  look[i] = (look[i]+1) % list.length; store.set('look', JSON.stringify(look)); showLineup(); out({ t:'profile', name:$('name').value, look });
});
$('add').onclick = () => { out({ t:'add', code:$('fid').value.trim() }); $('fid').value = ''; };
$('name').onchange = () => { store.set('name', $('name').value); out({ t:'profile', name:$('name').value, look }); };
document.querySelectorAll('[data-set]').forEach(input => {
  const k = input.dataset.set, check = input.type === 'checkbox';
  input[check ? 'checked' : 'value'] = settings[k];
  input.onchange = () => {
    settings[k] = check ? input.checked : input.type === 'range' ? +input.value : input.value;
    applySettings(); if (k === 'quality' && inMatch) loadWorld(seedNow);
  };
});
$('room').value = new URLSearchParams(location.search).get('room') || '';

// ---------- controls ----------
const keys = {};
let firing = false, aiming = false, triggerUsed = false, stick = { x:0, y:0 }, sprintLock = false;
function look_(dx,dy,s) {
  s *= aiming ? settings.adsSens*(inv.weapons[inv.slot]?.type === 'sniper' ? 0.3 : 0.6) : settings.sens;
  me.yaw -= dx*s; me.pitch = Math.max(-1.25, Math.min(1.2, me.pitch - dy*s*(settings.invert ? -1 : 1)));
}
const setStance = s => { if (me.mode === 'ground') me.stance = me.stance === s ? 0 : s; };
const actions = {
  use:() => out({t:'use'}), reload:() => out({t:'reload'}), heal:() => out({t:'heal'}),
  jump:() => { if (me.mode === 'plane') out({t:'jumpPlane'}); else if (me.stance) me.stance = 0; else if (me.y === 0) me.vy = 6.5; },
  crouch:() => setStance(1), prone:() => setStance(2), aim:() => aiming = !aiming,
};
addEventListener('keydown', e => {
  if (!inMatch) return;
  if (e.code === 'Space') e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  const a = { KeyE:'use', KeyF:'use', KeyR:'reload', KeyH:'heal', Space:'jump', KeyC:'crouch', KeyZ:'prone' }[e.code];
  if (a) actions[a]();
  if (e.code === 'Digit1') out({t:'slot',s:0});
  if (e.code === 'Digit2') out({t:'slot',s:1});
});
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('blur', () => { for (const k in keys) keys[k] = false; firing = false; });
const canvas = renderer.domElement;
canvas.addEventListener('mousedown', e => {
  if (mobile || !inMatch) return;
  startAudio();
  if (document.pointerLockElement !== canvas) { try { canvas.requestPointerLock()?.catch?.(() => {}); } catch {} return; }
  if (e.button === 0) firing = true; if (e.button === 2) aiming = true;
});
addEventListener('mouseup', e => { if (mobile) return; if (e.button === 0) firing = false; if (e.button === 2) aiming = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) look_(e.movementX, e.movementY, 0.0025); });

// touch: left half = joystick (push far up to auto-sprint), right half = look
const touches = new Map();
const knob = () => $('knob').style.transform = `translate(${stick.x*40}px,${stick.y*40}px)`;
canvas.addEventListener('pointerdown', e => {
  if (!mobile || !inMatch) return;
  const moveSide = e.clientX < innerWidth*0.45;
  if (moveSide) sprintLock = false;
  touches.set(e.pointerId, { moveSide, sx:e.clientX, sy:e.clientY, x:e.clientX, y:e.clientY });
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  const t = touches.get(e.pointerId); if (!t) return;
  if (t.moveSide) {
    const dx = e.clientX-t.sx, dy = e.clientY-t.sy, k = Math.max(50, Math.hypot(dx,dy));
    stick = { x:dx/k, y:dy/k }; t.lock = dy < -95; knob();
  } else look_(e.clientX-t.x, e.clientY-t.y, 0.0055);
  t.x = e.clientX; t.y = e.clientY;
});
const release = e => {
  const t = touches.get(e.pointerId);
  if (t?.moveSide) { sprintLock = !!t.lock; stick = { x:0, y:sprintLock ? -1 : 0 }; knob(); }
  touches.delete(e.pointerId);
};
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
const press = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); fn(); });
for (const [id,a] of Object.entries({ bJump:'jump', bReload:'reload', bHeal:'heal', bCrouch:'crouch', bProne:'prone', bAim:'aim' })) press(id, actions[a]);
press('loot', actions.use); press('jumpPlane', actions.jump);
document.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); out({t:'slot',s:+b.dataset.slot}); }));
for (const id of ['bFire','bFire2']) {     // fire buttons also let you drag to aim
  const b = $(id); let drag = null;
  press(id, () => {});
  b.addEventListener('pointerdown', e => { firing = true; drag = [e.clientX,e.clientY]; b.setPointerCapture(e.pointerId); });
  b.addEventListener('pointermove', e => { if (drag) { look_(e.clientX-drag[0], e.clientY-drag[1], 0.0055); drag = [e.clientX,e.clientY]; } });
  for (const ev of ['pointerup','pointercancel']) b.addEventListener(ev, () => { firing = false; drag = null; });
}

// ---------- main loop ----------
const dirFromLook = () => [-Math.sin(me.yaw)*Math.cos(me.pitch), Math.sin(me.pitch), -Math.cos(me.yaw)*Math.cos(me.pitch)];
let myBody = makeSoldier(look), myLook = String(look);
scene.add(myBody.root);
const zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1,1,1,72,1,true),
  new THREE.MeshBasicMaterial({ color:0x3b8bff, transparent:true, opacity:0.22, side:THREE.DoubleSide, depthWrite:false }));
scene.add(zoneWall);
let last = performance.now(), sendAcc = 0, pingAcc = 0, nextShot = 0, mySpeed = 0, stepAt = 0, autoAt = 0, fpsCount = 0, fpsAt = 0, fps = 0;

function updateMe(dt) {
  mySpeed = 0;
  if (!me.alive) return;
  if (me.mode === 'plane') {
    if (state?.plane) { const [sx,sz,ex,ez,k] = state.plane; me.x = sx+(ex-sx)*k; me.z = sz+(ez-sz)*k; }
    return;
  }
  const fx_ = (keys.KeyD?1:0)-(keys.KeyA?1:0) + stick.x, fz = (keys.KeyS?1:0)-(keys.KeyW?1:0) + stick.y;
  const len = Math.hypot(fx_,fz), air = me.mode !== 'ground';
  if (len > 0.12) {
    const sprint = (keys.ShiftLeft || sprintLock || (mobile && len > 0.97 && fz < -0.6)) && fz < 0 && !aiming && !firing;
    if (sprint) me.stance = 0;
    const sp = air ? SPEED[me.mode] : me.stance === 2 ? SPEED.prone : me.stance === 1 ? SPEED.crouch : sprint ? SPEED.sprint : SPEED.walk * (aiming ? 0.6 : 1);
    const k = sp*dt/Math.max(1,len), s = Math.sin(me.yaw), c = Math.cos(me.yaw);
    me.x += (fx_*c + fz*s)*k; me.z += (fz*c - fx_*s)*k; mySpeed = sp*Math.min(1,len);
  }
  if (air) {
    me.mode = me.y < 60 ? 'chute' : 'fall';
    me.y = Math.max(0, me.y - (me.mode === 'chute' ? (fz < -0.5 ? 11 : 8) : 25)*dt);
    if (me.y === 0) me.mode = 'ground';
  } else { me.vy -= 19*dt; me.y += me.vy*dt; if (me.y <= 0) { me.y = 0; me.vy = 0; } }
  collide(map, me);
  sendAcc += dt;
  if (sendAcc > 0.05) { sendAcc = 0; out({ t:'move', x:me.x, y:me.y, z:me.z, yaw:me.yaw, stance:me.stance, aim:aiming }); }
  if (!air && me.y === 0 && mySpeed > 2 && me.stance === 0 && performance.now() > stepAt) { stepAt = performance.now() + 2600/mySpeed; noise(0.09,0.07,700); }
}

function updateCamera(dt, targets) {
  let focus = me;
  if (!me.alive) {
    if (!spectate || !others.has(spectate.id)) spectate = targets.find(p => p.team === me.team) || targets[0] || null;
    focus = spectate || me;
  }
  const weapon = inv.weapons[inv.slot], scoped = aiming && me.alive && me.mode === 'ground' && weapon?.type === 'sniper';
  const dir = dirFromLook(), right = [Math.cos(me.yaw), 0, -Math.sin(me.yaw)];
  if (focus.mode === 'plane') {
    const back = dir.map(v => -v);
    camera.position.set(focus.x+back[0]*34, PLANE_Y+8+back[1]*34, focus.z+back[2]*34);
  } else if (scoped) camera.position.set(me.x+dir[0]*0.6, me.y+EYES[me.stance]+0.1+dir[1]*0.6, me.z+dir[2]*0.6);
  else {
    const air = focus.mode !== 'ground';
    const dist = air ? 8 : aiming ? 1.5 : 3.8, side = air ? 0 : aiming ? 0.55 : 0.75;
    const pivot = [focus.x + right[0]*side, focus.y + EYES[focus.stance] + 0.35, focus.z + right[2]*side];
    const back = dir.map(v => -v), d = Math.max(0.3, raycast(map, pivot, back, dist, []).t - 0.2);
    camera.position.set(...pivot.map((v,i) => v + back[i]*d));
    camera.position.y = Math.max(0.25, camera.position.y);
  }
  camera.lookAt(camera.position.x+dir[0], camera.position.y+dir[1], camera.position.z+dir[2]);
  const fov = scoped ? 18 : aiming ? 48 : 70;
  if (Math.abs(camera.fov-fov) > 0.1) { camera.fov += (fov-camera.fov)*Math.min(1,dt*14); camera.updateProjectionMatrix(); }
  $('scope').style.display = scoped ? 'block' : 'none';
  sky.position.copy(camera.position);
  sun.position.set(focus.x+50, 90, focus.z+30); sun.target.position.set(focus.x,0,focus.z);
  return scoped;
}

function shoot(t, targets) {
  if (!firing) triggerUsed = false;
  const weapon = inv.weapons[inv.slot];
  if (!firing || !me.alive || me.mode !== 'ground' || !weapon || t < nextShot || reloadUntil > t) return;
  const def = WEAPONS[weapon.type];
  if (!def.auto && triggerUsed) return;
  triggerUsed = true; nextShot = t + def.rate*1000;
  if (weapon.mag <= 0) return out({t:'reload'});
  const dir = dirFromLook(), c = camera.position.toArray(), origin = [me.x, me.y + EYES[me.stance], me.z];
  const skip = Math.hypot(...c.map((v,i) => v-origin[i])), start = c.map((v,i) => v + dir[i]*skip);
  const hit = raycast(map, start, dir, def.range, targets.filter(p => p.mode === 'ground' && p.team !== me.team));
  out({ t:'fire', d: start.map((v,i) => v + dir[i]*hit.t - origin[i]) });
  look_(0, -1, { pistol:0.008, smg:0.004, rifle:0.006, shotgun:0.02, sniper:0.03 }[weapon.type] * (me.stance === 2 ? 0.4 : 1) / (aiming ? settings.adsSens : settings.sens));
}

function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t-last)/1000); last = t;
  fpsCount++; if (t - fpsAt > 1000) { fps = fpsCount; fpsCount = 0; fpsAt = t; }
  pingAcc += dt; if (pingAcc > 2) { pingAcc = 0; out({ t:'ping', at:performance.now() }); }
  if (!inMatch) {
    for (const [i,c] of lineup.entries()) animate(c, { speed:0, stance:0, mode:'ground', weapon:c.weapon, armor:i === 0, pitch:-0.25 }, dt);
    camera.fov = 45; camera.updateProjectionMatrix(); camera.position.set(0.4,1.7,-4.6); camera.lookAt(0,1.05,0);
    renderer.render(lobbyScene, camera); return;
  }
  updateMe(dt);
  const targets = [...others.values()];
  for (const p of targets) {
    const k = Math.min(1, dt*12), ox = p.x, oz = p.z;
    p.x += (p.tx-p.x)*k; p.y += (p.ty-p.y)*k; p.z += (p.tz-p.z)*k;
    p.speed += (Math.hypot(p.x-ox,p.z-oz)/Math.max(dt,0.001) - p.speed)*Math.min(1,dt*8);
    p.c.root.position.set(p.x,p.y,p.z); p.c.root.rotation.y = p.yaw;
    p.c.root.visible = Math.hypot(p.x-camera.position.x, p.z-camera.position.z) < 300;
    animate(p.c, p, dt);
  }
  const scoped = updateCamera(dt, targets);
  shoot(t, targets);
  const weapon = inv.weapons[inv.slot];
  if (String(look) !== myLook) { scene.remove(myBody.root); myBody = makeSoldier(look); myLook = String(look); scene.add(myBody.root); }
  myBody.root.visible = me.alive && me.mode !== 'plane' && !scoped;
  myBody.root.position.set(me.x,me.y,me.z); myBody.root.rotation.y = me.yaw;
  animate(myBody, { speed:mySpeed, stance:me.stance, mode:me.mode, aim:aiming || firing, weapon:weapon?.type || null,
    armor:inv.armor > 0, pitch:me.pitch, air:me.y > 0.15, reload:reloadUntil > t }, dt);
  planeModel.visible = !!state?.plane;
  if (state?.plane) {
    const [sx,sz,ex,ez,k] = state.plane;
    planeModel.position.set(sx+(ex-sx)*k, PLANE_Y+2, sz+(ez-sz)*k); planeModel.rotation.y = Math.atan2(sx-ex, sz-ez);
  }
  for (const l of loot.values()) l.g.rotation.y += dt*1.5;
  for (const c of corpses) { c.t += dt; c.c.root.rotation.x = Math.min(Math.PI/2, c.t*c.t*8); c.c.root.position.y = Math.min(0.25, c.t); }
  while (corpses.length && corpses[0].t > 20) scene.remove(corpses.shift().c.root);
  for (let i = fx.length-1; i >= 0; i--) { const f = fx[i]; if ((f.t -= dt) <= 0) { scene.remove(f.o); f.o.geometry.dispose(); f.o.material.dispose(); fx.splice(i,1); } }
  zoneWall.visible = state?.phase === 'play';
  if (state) { const [zx,zz,zr] = state.zone; zoneWall.position.set(zx,60,zz); zoneWall.scale.set(Math.max(0.1,zr),120,Math.max(0.1,zr)); }
  hud(t);
  renderer.render(scene, camera);
}

let hudAt = 0;
function hud(t) {
  if (t - hudAt < 100 || !state) return; hudAt = t;
  const [zx,zz,zr,tx,tz,tr] = state.zone;
  const deg = ((-me.yaw*180/Math.PI) % 360 + 360) % 360, names = ['N','NE','E','SE','S','SW','W','NW'], i = Math.round(deg/45) % 8;
  $('compass').textContent = `${names[(i+7)%8]}   ·   ${names[i]} ${Math.round(deg)}°   ·   ${names[(i+1)%8]}`;
  $('stats').textContent = `Alive ${state.alive}  ·  Kills ${inv.kills || 0}  ·  ${ping} ms${settings.fps ? '  ·  '+fps+' FPS' : ''}`;
  $('hp').firstChild.style.width = inv.hp+'%'; $('hp').firstChild.style.background = inv.hp < 35 ? '#ff5a4a' : '#eee'; $('ar').firstChild.style.width = inv.armor+'%';
  document.querySelectorAll('[data-slot]').forEach((b,n) => {
    const w = inv.weapons[n], on = n === inv.slot;
    b.className = on ? 'on' : '';
    b.textContent = !w ? `${n+1}: empty` : on && reloadUntil > t ? 'Reloading…' : `${WEAPONS[w.type].name}\n${w.mag} / ${inv.ammo}`;
  });
  $('bHeal').textContent = healUntil > t ? Math.ceil((healUntil-t)/1000)+'s' : `HEAL ${inv.meds}`;
  $('bCrouch').classList.toggle('on', me.stance === 1); $('bProne').classList.toggle('on', me.stance === 2); $('bAim').classList.toggle('on', aiming);
  $('jumpPlane').style.display = me.mode === 'plane' && me.alive && state.phase === 'play' ? 'block' : 'none';
  $('msg').textContent = t < bannerUntil ? banner : state.phase === 'lobby' ? `Match starts in ${state.timer}` :
    me.alive && me.mode !== 'ground' ? (me.mode === 'plane' ? '' : `${Math.round(me.y)} m`) :
    me.alive && Math.hypot(me.x-zx, me.z-zz) > zr ? '⚠ Outside the zone' : '';
  let near = null, best = 2.8;
  if (me.alive && me.mode === 'ground') for (const l of loot.values()) {
    const d = Math.hypot(l.x-me.x,l.z-me.z);
    if (d < best) { best = d; near = l; }
  }
  $('loot').style.display = near ? 'block' : 'none';
  if (near) {
    $('loot').textContent = `${mobile ? '✋' : 'E'}  ${WEAPONS[near.type]?.name || LABEL[near.type]}`;
    const wanted = near.type === 'ammo' ? inv.ammo < 180 : near.type === 'medkit' ? inv.meds < 5 : near.type === 'armor' && inv.armor <= 0;
    if (settings.autoLoot && wanted && t > autoAt) { autoAt = t + 400; out({t:'use'}); }
  }
  const mates = [...others.values()].filter(p => p.team === me.team);
  $('team').replaceChildren(...mates.map(p => el('div', `▲ ${p.name} · ${Math.round(Math.hypot(p.x-me.x,p.z-me.z))}m`)));
  const g = $('mini').getContext('2d'), s = 150/MAP, X = v => (v+MAP/2)*s;
  g.clearRect(0,0,150,150); g.fillStyle = '#c9b28c';
  for (const o of map.roofs) g.fillRect(X(o.x-o.w/2), X(o.z-o.d/2), o.w*s+1, o.d*s+1);
  const ring = (x,z,r,c) => { g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.arc(X(x),X(z),Math.max(0,r*s),0,7); g.stroke(); };
  if (state.phase === 'play') { ring(zx,zz,zr,'#3b8bff'); ring(tx,tz,tr,'#fff'); }
  if (state.plane) { const [sx,sz,ex,ez] = state.plane; g.strokeStyle = '#ffd23e'; g.setLineDash([4,3]); g.beginPath(); g.moveTo(X(sx),X(sz)); g.lineTo(X(ex),X(ez)); g.stroke(); g.setLineDash([]); }
  g.fillStyle = '#4dff6a'; for (const p of mates) g.fillRect(X(p.x)-3, X(p.z)-3, 6, 6);
  g.save(); g.translate(X(me.x),X(me.z)); g.rotate(-me.yaw); g.fillStyle = '#ffd000';
  g.beginPath(); g.moveTo(0,-7); g.lineTo(5,5); g.lineTo(-5,5); g.fill(); g.restore();
}

window.__game = { me, others, loot, get state() { return state; }, get social() { return social; } };
showLineup();
connect();
requestAnimationFrame(frame);
