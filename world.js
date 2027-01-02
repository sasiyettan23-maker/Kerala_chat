// Sky, terrain, buildings, vegetation, plane.
import * as THREE from '/three.js';
import { MAP, rng } from '/shared.js';

const mat = (c, extra) => new THREE.MeshLambertMaterial({ color:c, ...extra });
const cube = new THREE.BoxGeometry(1,1,1);
export function block(parent, w,h,d, x,y,z, material, shadow = true) {
  const m = new THREE.Mesh(cube, material); m.scale.set(w,h,d); m.position.set(x,y,z);
  m.castShadow = m.receiveShadow = shadow; parent.add(m); return m;
}
function noiseTexture(base, vary, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), r = rng(7);
  g.fillStyle = base; g.fillRect(0,0,256,256);
  for (let i = 0; i < 5000; i++) { g.fillStyle = vary[Math.floor(r()*vary.length)]; g.fillRect(r()*256, r()*256, 1+r()*3, 1+r()*3); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat,repeat); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export function makeSky() {
  const geo = new THREE.SphereGeometry(800,24,12), colors = [], p = geo.attributes.position;
  const top = new THREE.Color(0x3f7fc4), low = new THREE.Color(0xcfe3ee);
  for (let i = 0; i < p.count; i++) { const c = low.clone().lerp(top, Math.max(0, Math.min(1, p.getY(i)/400))); colors.push(c.r,c.g,c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors:true, side:THREE.BackSide, fog:false, depthWrite:false }));
}
function instances(parent, geometry, material, list, place, shadow) {
  const m = new THREE.InstancedMesh(geometry, material, list.length), o = new THREE.Object3D();
  list.forEach((item,i) => { o.rotation.set(0,0,0); o.scale.set(1,1,1); place(o,item,i); o.updateMatrix(); m.setMatrixAt(i,o.matrix); });
  m.castShadow = !!shadow; parent.add(m); return m;
}
export function buildWorld(map, seed, quality) {
  const world = new THREE.Group(), r = rng(seed ^ 99);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(MAP*3,MAP*3), mat(0xffffff, { map:noiseTexture('#6b8f45',['#5f823d','#789c4e','#86a258','#6a7a3c','#8c8a55'], 140) }));
  ground.rotation.x = -Math.PI/2; ground.receiveShadow = true; world.add(ground);
  const plaster = noiseTexture('#e8e8e8',['#d6d6d6','#f4f4f4','#cccccc'], 2);
  const walls = [0xc9b28c,0xa8654a,0x8f9aa3,0xd8d2c0,0x8a7250].map(c => mat(c, { map:plaster }));
  for (const b of map.boxes) {
    block(world, b.w,b.h,b.d, b.x,b.h/2,b.z, walls[b.color]);
    if (b.color < 4) block(world, b.w+0.08,0.35,b.d+0.08, b.x,0.17,b.z, mat(0x55504a), false);
    else { block(world, b.w+0.06,0.1,b.d+0.06, b.x,b.h,b.z, mat(0x5e4c32), false); }
  }
  const roofMat = mat(0x8a3f30);
  for (const o of map.roofs) {
    block(world, o.w,0.3,o.d, o.x,o.h+0.15,o.z, roofMat);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.707,1,4), roofMat);
    cone.rotation.y = Math.PI/4; cone.position.set(o.x,o.h+1.5,o.z); const g = new THREE.Group();
    cone.position.set(0,0,0); g.add(cone); g.position.set(o.x,o.h+1.4,o.z); g.scale.set(o.w,2.2,o.d); cone.castShadow = true; world.add(g);
    block(world, o.w-1.2,0.05,o.d-1.2, o.x,0.03,o.z, mat(0x7a6a55), false);            // floor
    const glass = mat(0x243848, { emissive:0x0a141c }), frame = mat(0xf0ead8);
    for (const s of [-1,1]) {                                                          // windows
      block(world,0.08,1.4,2, o.x+s*((o.w-1)/2+0.28),2.2,o.z, frame, false);
      block(world,0.1,1.2,1.8, o.x+s*((o.w-1)/2+0.29),2.2,o.z, glass, false);
    }
    block(world,2.4,1.4,0.08, o.x,2.2,o.z-(o.d-1)/2-0.28, frame, false);
    block(world,2.2,1.2,0.1, o.x,2.2,o.z-(o.d-1)/2-0.29, glass, false);
  }
  // trees
  instances(world, new THREE.CylinderGeometry(0.32,0.55,1,7), mat(0x6b4a2b), map.trees, (o,t) => { o.position.set(t.x,t.h/2,t.z); o.scale.set(t.s,t.h,t.s); }, true);
  const leaf = new THREE.ConeGeometry(1,1,9);
  [[0x2f6335,0,2.9,3.2],[0x387540,1.7,2.3,2.8],[0x43894a,3.2,1.6,2.4]].forEach(([color,up,wide,tall]) =>
    instances(world, leaf, mat(color), map.trees, (o,t) => { o.position.set(t.x,t.h-0.6+up*t.s,t.z); o.scale.set(wide*t.s,tall*t.s,wide*t.s); }, true));
  // grass, bushes, roads, mountains
  const open = (x,z) => !map.roofs.some(o => Math.abs(o.x-x) < o.w/2+1 && Math.abs(o.z-z) < o.d/2+1);
  const points = n => Array.from({length:n}, () => [(r()-0.5)*MAP, (r()-0.5)*MAP]).filter(([x,z]) => open(x,z));
  const tufts = { low:0, medium:3500, high:9000 }[quality];
  if (tufts) instances(world, new THREE.ConeGeometry(0.18,0.55,4), mat(0x7fa650), points(tufts), (o,[x,z]) => { o.position.set(x,0.22,z); o.scale.setScalar(0.6+r()); });
  instances(world, new THREE.IcosahedronGeometry(0.9,0), mat(0x4f7d38), points(350), (o,[x,z]) => { o.position.set(x,0.35,z); o.scale.set(0.7+r(),0.6+r()*0.5,0.7+r()); o.rotation.y = r()*6; });
  const road = mat(0x8a7a5c);
  for (const [x1,z1,x2,z2] of [[0,0,-200,-180],[0,0,210,-150],[0,0,-180,200],[0,0,190,190],[0,0,0,-260],[0,0,-270,20],[0,0,260,30]]) {
    const len = Math.hypot(x2-x1,z2-z1), m = block(world, 5,0.02,len, (x1+x2)/2,0.012+r()*0.01,(z1+z2)/2, road, false);
    m.rotation.y = Math.atan2(x2-x1,z2-z1); m.receiveShadow = true;
  }
  for (let i = 0; i < 40; i++) {
    const a = i/40*Math.PI*2, d = MAP*0.82 + r()*80, h = 50 + r()*100;
    const m = new THREE.Mesh(new THREE.ConeGeometry(60+r()*70,h,6), mat(0x6d8496));
    m.position.set(Math.cos(a)*d, h/2-4, Math.sin(a)*d); world.add(m);
  }
  return world;
}
export function makePlane() {
  const g = new THREE.Group(), body = mat(0x6d7a62), dark = mat(0x404a3a);
  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(1.6,11,4,10), body); hull.rotation.x = Math.PI/2; g.add(hull);
  block(g,22,0.3,2.6, 0,0.8,0, body, false); block(g,8,0.25,1.6, 0,0.6,6.2, body, false); block(g,0.3,3.4,1.8, 0,2,6.2, dark, false);
  for (const x of [-7,-3.5,3.5,7]) block(g,0.9,0.9,2, x,0.3,-0.8, dark, false);
  return g;
}
