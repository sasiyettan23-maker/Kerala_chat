// Used by both server and browser so they agree on the world and the rules.
export const MAP = 700;                 // world spans -350..350
export const PLAYER_R = 0.5;
export const EYES = [1.6, 1.1, 0.45];      // stand, crouch, prone
export const HEIGHTS = [1.9, 1.35, 0.65];
export const PLANE_Y = 150;
export const SPEED = { walk: 6, sprint: 9.5, crouch: 3, prone: 1.4, fall: 30, chute: 14 };
export const WEAPONS = {
  pistol:  { name:'P9 Pistol', dmg:18, rate:0.28, mag:15, reload:1.4, spread:0.015, range:120, pellets:1, auto:false },
  smg:     { name:'Wasp SMG',  dmg:15, rate:0.09, mag:30, reload:2.0, spread:0.03,  range:100, pellets:1, auto:true },
  rifle:   { name:'AR-7',      dmg:24, rate:0.12, mag:30, reload:2.3, spread:0.012, range:250, pellets:1, auto:true },
  shotgun: { name:'Boomer 12', dmg:12, rate:0.9,  mag:5,  reload:2.6, spread:0.07,  range:45,  pellets:8, auto:false },
  sniper:  { name:'Longshot',  dmg:80, rate:1.4,  mag:5,  reload:3.0, spread:0.002, range:400, pellets:1, auto:false },
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

export function makeMap(seed) {
  const r = rng(seed), boxes = [], trees = [], roofs = [], spots = [];
  const half = MAP / 2;
  const towns = [[0,0],[-200,-180],[210,-150],[-180,200],[190,190],[0,-260],[-270,20],[260,30]];
  const houses = [];
  for (const [tx, tz] of towns) {
    const n = 4 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const w = 10 + r()*6, d = 10 + r()*6, x = tx + (r()-0.5)*80, z = tz + (r()-0.5)*80, h = 4, t = 0.5;
      if (houses.some(o => Math.abs(o.x-x) < (o.w+w)/2+3 && Math.abs(o.z-z) < (o.d+d)/2+3)) continue;
      houses.push({x,z,w,d});
      const door = 3, side = (w - door) / 2, color = Math.floor(r()*4);
      boxes.push({x, z:z-d/2, w, d:t, h, color});                       // back wall
      boxes.push({x:x-w/2+side/2, z:z+d/2, w:side, d:t, h, color});     // front, left of door
      boxes.push({x:x+w/2-side/2, z:z+d/2, w:side, d:t, h, color});     // front, right of door
      boxes.push({x:x-w/2, z, w:t, d, h, color});
      boxes.push({x:x+w/2, z, w:t, d, h, color});
      roofs.push({x,z,w:w+1,d:d+1,h});
      for (let k = 0; k < 3; k++) spots.push([x + (r()-0.5)*(w-3), z + (r()-0.5)*(d-3)]);
    }
  }
  const clear = (x,z,pad) => !houses.some(o => Math.abs(o.x-x) < o.w/2+pad && Math.abs(o.z-z) < o.d/2+pad);
  for (let i = 0; i < 550; i++) {
    const x = (r()-0.5)*(MAP-10), z = (r()-0.5)*(MAP-10), s = 0.7 + r()*0.8;
    if (clear(x,z,3)) trees.push({x,z,r:0.5*s,h:5*s,s});
  }
  for (let i = 0; i < 90; i++) {   // crates and rocks for cover
    const x = (r()-0.5)*(MAP-20), z = (r()-0.5)*(MAP-20), w = 1.5 + r()*3;
    if (clear(x,z,4)) boxes.push({x,z,w,d:1.5+r()*3,h:1.2+r()*1.3,color:4});
  }
  for (let i = 0; i < 130; i++) {
    const x = (r()-0.5)*(MAP-40), z = (r()-0.5)*(MAP-40);
    if (clear(x,z,1)) spots.push([x,z]);
  }
  return { boxes, trees, roofs, spots, half };
}

// Push a player circle out of walls, trees and crates.
export function collide(map, p) {
  for (const b of map.boxes) {
    if ((p.y || 0) >= b.h) continue;
    const dx = p.x - b.x, dz = p.z - b.z, px = b.w/2 + PLAYER_R - Math.abs(dx), pz = b.d/2 + PLAYER_R - Math.abs(dz);
    if (px > 0 && pz > 0) { if (px < pz) p.x += Math.sign(dx || 1)*px; else p.z += Math.sign(dz || 1)*pz; }
  }
  for (const t of map.trees) {
    if ((p.y || 0) >= t.h) continue;
    const dx = p.x - t.x, dz = p.z - t.z, min = t.r + PLAYER_R, d = Math.hypot(dx,dz);
    if (d < min && d > 0.001) { p.x = t.x + dx/d*min; p.z = t.z + dz/d*min; }
  }
  const h = map.half - 1;
  p.x = Math.max(-h, Math.min(h, p.x)); p.z = Math.max(-h, Math.min(h, p.z));
  return p;
}

function rayBox(o, d, min, max) {
  let lo = 0, hi = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < min[i] || o[i] > max[i]) return Infinity; continue; }
    let a = (min[i]-o[i])/d[i], b = (max[i]-o[i])/d[i];
    if (a > b) [a,b] = [b,a];
    lo = Math.max(lo,a); hi = Math.min(hi,b);
    if (lo > hi) return Infinity;
  }
  return lo;
}
function rayCyl(o, d, x, z, r, y0, y1) {
  const ox = o[0]-x, oz = o[2]-z, a = d[0]*d[0]+d[2]*d[2];
  if (a < 1e-9) return Infinity;
  const b = ox*d[0]+oz*d[2], c = ox*ox+oz*oz-r*r, disc = b*b-a*c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc))/a, y = o[1]+d[1]*t;
  return t >= 0 && y >= y0 && y <= y1 ? t : Infinity;
}
// Nearest hit along a ray: {t, target, head}
export function raycast(map, o, d, range, targets) {
  let t = range, target = null, head = false;
  if (d[1] < 0) t = Math.min(t, -o[1]/d[1]);
  for (const b of map.boxes) t = Math.min(t, rayBox(o,d,[b.x-b.w/2,0,b.z-b.d/2],[b.x+b.w/2,b.h,b.z+b.d/2]));
  for (const b of map.roofs) t = Math.min(t, rayBox(o,d,[b.x-b.w/2,b.h,b.z-b.d/2],[b.x+b.w/2,b.h+0.3,b.z+b.d/2]));
  for (const c of map.trees) t = Math.min(t, rayCyl(o,d,c.x,c.z,c.r,0,c.h));
  for (const p of targets) {
    const top = p.y + HEIGHTS[p.stance || 0];
    const h = rayCyl(o,d,p.x,p.z,0.55,p.y,top);
    if (h < t) { t = h; target = p; head = !p.stance ? o[1]+d[1]*h > top-0.45 : o[1]+d[1]*h > top-0.3; }
  }
  return { t, target, head };
}
