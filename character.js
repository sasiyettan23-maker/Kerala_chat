// A jointed soldier and its procedural animations.
import * as THREE from '/three.js';

export const LOOKS = {
  skin:  [0xe8b996,0xd59c70,0xb97a50,0x8d5a3a,0x6b422a,0xf1caa8,0xc68a62,0x4f3222],
  shirt: [0x4d6b3c,0x2f4e7a,0x8a2f2f,0x35383d,0xb58a3a,0x5b3d78,0x2d6f6a,0xd8d5cc],
  pants: [0x2b3038,0x4a4632,0x27405e,0x5a4636,0x1b1b1d,0x6b7058,0x7a6a52,0x3d2f45],
};
const cache = new Map();
const mat = c => cache.get(c) || cache.set(c, new THREE.MeshLambertMaterial({ color:c })).get(c);
const geo = new Map();
const capsule = (r,l) => geo.get(r+':'+l) || geo.set(r+':'+l, new THREE.CapsuleGeometry(r,l,3,8)).get(r+':'+l);
const box = new THREE.BoxGeometry(1,1,1), ball = new THREE.SphereGeometry(1,12,10);
const dome = new THREE.SphereGeometry(1,12,8,0,Math.PI*2,0,Math.PI/1.9);

function part(parent, geometry, color, x,y,z, sx=1,sy=1,sz=1) {
  const m = new THREE.Mesh(geometry, mat(color));
  m.position.set(x,y,z); m.scale.set(sx,sy,sz); m.castShadow = true; parent.add(m); return m;
}
function joint(parent, x,y,z) { const g = new THREE.Group(); g.position.set(x,y,z); parent.add(g); return g; }

export function makeGun(type) {
  const g = new THREE.Group(), metal = 0x222428, wood = 0x6b4526;
  const len = { pistol:0.3, smg:0.55, rifle:0.9, shotgun:0.95, sniper:1.25 }[type];
  if (!len) return g;
  part(g,box,metal, 0,0,-len/2, 0.07,0.12,len*0.7);
  part(g,box,metal, 0,0.02,-len*0.95, 0.035,0.035,len*0.45);
  part(g,box,metal, 0,-0.11,-len*0.2, 0.05,0.16,0.08).rotation.x = 0.25;
  if (type !== 'pistol') {
    part(g,box,type === 'shotgun' || type === 'sniper' ? wood : metal, 0,-0.03,0.1, 0.06,0.13,0.28);
    part(g,box,metal, 0,-0.16,-len*0.5, 0.045,0.2,0.09).rotation.x = -0.2;
  }
  if (type === 'sniper' || type === 'rifle') part(g,box,0x111111, 0,0.1,-len*0.4, 0.05,0.06,type === 'sniper' ? 0.34 : 0.14);
  return g;
}

export function makeSoldier(look = [0,0,0]) {
  const skin = LOOKS.skin[look[0]], shirt = LOOKS.shirt[look[1]], pants = LOOKS.pants[look[2]], boot = 0x20180f, gear = 0x454a36;
  const root = new THREE.Group(), body = joint(root,0,0,0), hips = joint(body,0,0.95,0);
  part(hips,capsule(0.17,0.12),pants, 0,0,0, 1.1,0.8,0.8);
  const spine = joint(hips,0,0.08,0);
  part(spine,capsule(0.22,0.3),shirt, 0,0.3,0, 1.15,1,0.75);
  const vest = part(spine,box,gear, 0,0.32,-0.02, 0.52,0.4,0.38);
  part(spine,box,0x5b5238, 0,0.34,0.24, 0.38,0.46,0.22);          // backpack
  part(spine,box,boot, 0,0.03,0, 0.46,0.08,0.34);                 // belt
  const head = joint(spine,0,0.72,0);
  part(head,ball,skin, 0,0.08,0, 0.15,0.17,0.15);
  part(head,box,0x161616, 0,0.1,-0.14, 0.17,0.035,0.02);          // eyes
  const helmet = part(head,dome,gear, 0,0.11,0, 0.19,0.18,0.2);
  const arm = side => {
    const shoulder = joint(spine, side*0.31,0.52,0);
    part(shoulder,capsule(0.08,0.2),shirt, 0,-0.15,0);
    const elbow = joint(shoulder,0,-0.31,0);
    part(elbow,capsule(0.065,0.2),skin, 0,-0.13,0);
    part(elbow,ball,0x2a2a2a, 0,-0.29,0, 0.07,0.08,0.07);
    return { shoulder, elbow };
  };
  const leg = side => {
    const hip = joint(hips, side*0.13,-0.02,0);
    part(hip,capsule(0.105,0.25),pants, 0,-0.22,0);
    const knee = joint(hip,0,-0.45,0);
    part(knee,capsule(0.085,0.25),pants, 0,-0.2,0);
    part(knee,box,boot, 0,-0.43,-0.06, 0.17,0.14,0.3);
    return { hip, knee };
  };
  const chute = new THREE.Group(); chute.position.y = 3.6; chute.visible = false; root.add(chute);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(2,14,6,0,Math.PI*2,0,Math.PI/2.6), new THREE.MeshLambertMaterial({ color:0xe8632b, side:THREE.DoubleSide }));
  canopy.scale.set(1.3,0.8,0.8); chute.add(canopy);
  const lines = [[-2,0],[2,0],[0,-1.2],[0,1.2]].flatMap(([x,z]) => [new THREE.Vector3(x,0.5,z), new THREE.Vector3(0,-2.1,0)]);
  chute.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color:0x222222 })));
  const hand = joint(spine,0.16,0.4,-0.3);
  return { root, body, hips, spine, head, helmet, vest, chute, hand, armL:arm(-1), armR:arm(1), legL:leg(-1), legR:leg(1),
    phase:0, s:0, p:0, gunType:null };
}

const ease = (a,b,k) => a + (b-a)*k;
// st: {speed, stance, mode, aim, weapon, armor, pitch, air, reload, dead}
export function animate(c, st, dt) {
  if (c.gunType !== st.weapon) { c.hand.clear(); c.hand.add(makeGun(st.weapon)); c.gunType = st.weapon; }
  const k = Math.min(1, dt*10);
  c.s = ease(c.s, st.stance === 1 ? 1 : 0, k); c.p = ease(c.p, st.stance === 2 || st.mode === 'fall' ? 1 : 0, k);
  const moving = st.speed > 0.4, run = st.speed > 7.5;
  c.phase += dt * (moving ? 3 + st.speed*1.1 : 0);
  const amp = moving ? Math.min(1, st.speed/7) * (run ? 1.15 : 0.85) : 0, sw = Math.sin(c.phase)*amp, cw = Math.cos(c.phase)*amp;
  const breathe = Math.sin(performance.now()/600)*0.015;
  const L = c.legL, R = c.legR, A = c.armL, B = c.armR;
  // standing, walking, running (positive x rotation swings a limb forward)
  c.hips.position.y = 0.95 - c.s*0.35 + Math.abs(cw)*0.06 + breathe;
  L.hip.rotation.x = sw + c.s*1.25; R.hip.rotation.x = -sw + c.s*0.35;
  L.knee.rotation.x = -Math.max(0,cw)*1.4 - c.s*1.7; R.knee.rotation.x = -Math.max(0,-cw)*1.4 - c.s*1.7;
  c.spine.rotation.x = -(run ? 0.28 : 0.04) - c.s*0.22;
  c.spine.rotation.y = moving && !st.aim ? sw*0.12 : 0;
  c.head.rotation.x = (run ? 0.2 : 0) + (st.pitch || 0)*0.4;
  const armed = !!st.weapon;
  if (armed && !(run && !st.aim)) {           // two hands on the gun
    const up = st.pitch || 0;
    B.shoulder.rotation.set(0.5+up, 0, 0.05); B.elbow.rotation.set(1.25, 0, -0.1);
    A.shoulder.rotation.set(1.15+up, 0, 0.65); A.elbow.rotation.set(0.5, 0, 0.25);
    c.hand.position.set(st.aim ? 0.12 : 0.18, st.aim ? 0.52 : 0.28, st.aim ? -0.4 : -0.3);
    c.hand.rotation.set(up, 0, 0);
    if (st.reload) { A.shoulder.rotation.x = 0.6; A.elbow.rotation.x = 1.4 + Math.sin(performance.now()/90)*0.35; c.hand.rotation.z = 0.5; }
  } else {                                    // free swinging arms
    A.shoulder.rotation.set(-sw*1.1, 0, -0.08); B.shoulder.rotation.set(sw*1.1, 0, 0.08);
    A.elbow.rotation.set(run ? 1.4 : 0.25, 0, 0); B.elbow.rotation.set(run ? 1.4 : 0.25, 0, 0);
    c.hand.position.set(0.2,0.12,-0.2); c.hand.rotation.set(-0.6,0.5,0);
  }
  if (st.air && st.mode === 'ground') { L.hip.rotation.x = 1.0; L.knee.rotation.x = -1.5; R.hip.rotation.x = 0.4; R.knee.rotation.x = -0.9; }
  // lie flat when prone or skydiving
  c.body.rotation.x = -c.p*Math.PI/2; c.body.position.set(0, c.p*0.3, c.p*0.9);
  if (c.p > 0.5) {
    const crawl = st.mode === 'fall' ? 0 : sw*0.5;
    L.hip.rotation.x = crawl; R.hip.rotation.x = -crawl; L.knee.rotation.x = R.knee.rotation.x = -0.15;
    c.spine.rotation.x = 0; c.head.rotation.x = 1.2;
    if (st.mode === 'fall') { A.shoulder.rotation.set(1.6,0,-1.3); B.shoulder.rotation.set(1.6,0,1.3); L.hip.rotation.z = -0.3; R.hip.rotation.z = 0.3; }
    else { A.shoulder.rotation.set(2.8-crawl,0,0.3); B.shoulder.rotation.set(2.6+crawl,0,-0.15); A.elbow.rotation.set(0.4,0,0); B.elbow.rotation.set(0.5,0,0);
      c.hand.position.set(0.15,0.85,-0.22); c.hand.rotation.set(Math.PI/2,0,0); }
  } else { L.hip.rotation.z = R.hip.rotation.z = 0; }
  if (st.mode === 'chute') { A.shoulder.rotation.set(2.9,0,-0.25); B.shoulder.rotation.set(2.9,0,0.25); A.elbow.rotation.set(0.2,0,0); B.elbow.rotation.set(0.2,0,0); L.hip.rotation.x = 0.35; R.hip.rotation.x = 0.2; L.knee.rotation.x = R.knee.rotation.x = -0.4; c.hand.visible = false; }
  else c.hand.visible = st.mode !== 'fall';
  c.chute.visible = st.mode === 'chute'; c.vest.visible = !!st.armor;
}
