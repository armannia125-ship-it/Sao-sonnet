import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Human, WorldState, Building } from '../core/types';
import { heightAt, slopeAt, biomeColorAt, WORLD_SIZE, LAKE, WATER_LEVEL, RIVER, fbm } from '../world/GeographySystem';
import { woodAvailable, woodCapacity, foodAvailable, foodCapacity } from '../world/Ecosystem';
import { BUILDINGS } from '../core/data';
import { DAYS_PER_YEAR, toWorldTime } from '../core/WorldClock';
import { hashStr } from '../core/rng';
import { settlementKnow } from '../civilization/KnowledgeTransfer';

export type CamMode = 'free' | 'character' | 'family' | 'top' | 'settlement' | 'region';
export type Quality = 'low' | 'medium' | 'high';
const MAX_RIGS = 110;
const col = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

interface Rig {
  id: string; group: THREE.Group; pivot: THREE.Group; head: THREE.Group; armL: THREE.Group; armR: THREE.Group; elbL: THREE.Group; elbR: THREE.Group; legL: THREE.Group; legR: THREE.Group; kneeL: THREE.Group; kneeR: THREE.Group;
  key: string; pos: THREE.Vector3; tgt: THREE.Vector3; yaw: number; phase: number; moving: boolean; label?: HTMLDivElement; bubbleUntil: number; hit: THREE.Mesh; height: number; speed: number; lie: number;
}
const skinOf = (v: number) => new THREE.Color().setRGB(0.96 - 0.6 * v, 0.8 - 0.57 * v, 0.68 - 0.55 * v);
const hairOf = (v: number, curl: number) => new THREE.Color().setRGB(0.85 - 0.8 * v + 0.05 * curl, 0.68 - 0.65 * v, 0.4 - 0.37 * v);
const eyeOf = (v: number) => new THREE.Color().setRGB(0.3 - 0.2 * v, 0.5 - 0.35 * v, 0.75 - 0.6 * v);

export class SceneManager {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera; controls: OrbitControls;
  private sun = new THREE.DirectionalLight(0xfff2d6, 2.2); private hemi = new THREE.HemisphereLight(0xbfd8ff, 0x55603a, 0.7); private sky!: THREE.Mesh; private skyMat!: THREE.ShaderMaterial; private stars!: THREE.Points; private sunMesh!: THREE.Mesh; private moonMesh!: THREE.Mesh;
  private terrain!: THREE.Mesh; private water!: THREE.Mesh; private rigs = new Map<string, Rig>(); private bldg = new Map<string, THREE.Group>();
  private trees!: { crown: THREE.InstancedMesh; trunk: THREE.InstancedMesh; data: { x: number; y: number; z: number; s: number; t: number; loc: string }[]; vis: number[] };
  private bushes!: { mesh: THREE.InstancedMesh; data: { x: number; y: number; z: number; s: number; t: number; loc: string }[]; vis: number[] };
  private animals: { mesh: THREE.Group; loc: string; kind: string; ph: number; home: THREE.Vector2; v: THREE.Vector2 }[] = [];
  private rain!: THREE.LineSegments; private snow!: THREE.Points; private fire!: THREE.PointLight; private flame!: THREE.Mesh;
  private labelRoot: HTMLElement; private ray = new THREE.Raycaster(); private down = { x: 0, y: 0 }; private keys = new Set<string>();
  mode: CamMode = 'free'; followId: string | null = null; onPick: (id: string | null) => void = () => {}; quality: Quality = 'medium';
  private lastVeg = 0; private convSeen = 0; private clock = new THREE.Clock(); daylight = 1; private flash = 0; private tmp = new THREE.Vector3(); private dispose_: (() => void)[] = [];
  visibleCount = 0; fps = 60; private fpsAcc = 0; private fpsN = 0;

  constructor(canvas: HTMLCanvasElement, labelRoot: HTMLElement, quality: Quality) {
    this.quality = quality; this.labelRoot = labelRoot;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = quality !== 'low'; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 2200); this.camera.position.set(-30, 26, 60);
    this.controls = new OrbitControls(this.camera, canvas); this.controls.enableDamping = true; this.controls.dampingFactor = 0.08; this.controls.maxPolarAngle = Math.PI * 0.495; this.controls.minDistance = 4; this.controls.maxDistance = 520; this.controls.target.set(-5, 3, 10);
    this.scene.fog = new THREE.FogExp2(0xa9c7e3, 0.0016);
    this.setQuality(quality); this.buildSky(); this.buildTerrain(); this.buildWater(); this.buildVegetation(); this.buildWeather(); this.buildFire();
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = quality !== 'low'; this.sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    const sc = this.sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 400; this.sun.shadow.bias = -0.0006;
    const onDown = (e: PointerEvent) => { this.down.x = e.clientX; this.down.y = e.clientY; };
    const onUp = (e: PointerEvent) => { if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 5) this.pick(e); };
    const kd = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return; this.keys.add(e.key.toLowerCase()); };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointerup', onUp); window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    this.dispose_.push(() => { canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointerup', onUp); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); });
  }
  setQuality(q: Quality) {
    this.quality = q; this.renderer.setPixelRatio(q === 'low' ? 1 : q === 'medium' ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = q !== 'low'; this.sun.castShadow = q !== 'low';
  }
  resize(w: number, h: number) { this.renderer.setSize(w, h, false); this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix(); }

  // ---------- static world ----------
  private buildSky() {
    this.skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: col(0.2, 0.4, 0.8) }, bottom: { value: col(0.7, 0.82, 0.95) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
      fragmentShader: 'varying vec3 vP; uniform vec3 top; uniform vec3 bottom; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(bottom, top, pow(max(h,0.0),0.55)),1.0);} ' });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 24, 16), this.skyMat); this.scene.add(this.sky);
    const sp = new Float32Array(900 * 3); for (let i = 0; i < 900; i++) { const a = Math.random() * 6.283, b = Math.acos(Math.random() * 0.95 + 0.05); sp[i * 3] = Math.sin(b) * Math.cos(a) * 1700; sp[i * 3 + 1] = Math.cos(b) * 1700; sp[i * 3 + 2] = Math.sin(b) * Math.sin(a) * 1700; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })); this.scene.add(this.stars);
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff4c2, fog: false })); this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(26, 16, 12), new THREE.MeshBasicMaterial({ color: 0xdfe6f5, fog: false }));
    this.scene.add(this.sunMesh, this.moonMesh);
  }
  private buildTerrain() {
    const seg = this.quality === 'low' ? 110 : 170; const g = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position; const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i); const y = heightAt(x, z); p.setY(i, y);
      const [r, gg, b] = biomeColorAt(x, z, y, slopeAt(x, z)); colors[i * 3] = r; colors[i * 3 + 1] = gg; colors[i * 3 + 2] = b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); g.computeVertexNormals();
    this.terrain = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })); this.terrain.receiveShadow = true; this.scene.add(this.terrain);
  }
  private buildWater() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; x.fillStyle = '#7fb0d4'; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`; x.beginPath(); x.ellipse(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 8, 1 + Math.random() * 2, 0, 0, 6.28); x.fill(); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(90, 90);
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE * 1.6, WORLD_SIZE * 1.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a78a8, map: tex, transparent: true, opacity: 0.8, roughness: 0.12, metalness: 0.15 }));
    this.water.position.y = WATER_LEVEL; this.scene.add(this.water);
    void LAKE; void RIVER;
  }
  private buildVegetation() {
    const N = this.quality === 'low' ? 700 : this.quality === 'medium' ? 1500 : 2600; const data: any[] = [];
    let guard = 0;
    while (data.length < N && guard++ < N * 20) {
      const x = (Math.random() - 0.5) * WORLD_SIZE * 0.92, z = (Math.random() - 0.5) * WORLD_SIZE * 0.92; const y = heightAt(x, z);
      if (y < 0.8 || y > 50 || slopeAt(x, z) > 0.75) continue; const d = fbm(x * 0.012 + 40, z * 0.012 + 7, 3);
      if (d < 0.5 && Math.random() > 0.08) continue; if (Math.hypot(x + 5, z - 10) < 22) continue;
      data.push({ x, y, z, s: 0.7 + Math.random() * 0.9, t: Math.random(), loc: this.nearestLoc(x, z) });
    }
    const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1.9, 5.5, 7).translate(0, 5, 0), new THREE.MeshStandardMaterial({ color: 0x2f6b34, roughness: 0.9 }), data.length);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.4, 3, 6).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: 0x5a3f28, roughness: 1 }), data.length);
    crown.castShadow = trunk.castShadow = this.quality !== 'low'; this.scene.add(crown, trunk);
    this.trees = { crown, trunk, data, vis: new Array(data.length).fill(-1) };
    const B = this.quality === 'low' ? 350 : 800; const bd: any[] = []; guard = 0;
    while (bd.length < B && guard++ < B * 30) {
      const x = (Math.random() - 0.5) * WORLD_SIZE * 0.8, z = (Math.random() - 0.5) * WORLD_SIZE * 0.8; const y = heightAt(x, z);
      if (y < 0.9 || y > 22 || slopeAt(x, z) > 0.5) continue; bd.push({ x, y, z, s: 0.5 + Math.random() * 0.7, t: Math.random(), loc: this.nearestLoc(x, z) });
    }
    const bm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 0).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x4f8f3a, roughness: 0.9, flatShading: true }), bd.length); this.scene.add(bm);
    this.bushes = { mesh: bm, data: bd, vis: new Array(bd.length).fill(-1) };
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8a867f, roughness: 1, flatShading: true }), 180); const m = new THREE.Matrix4(); let rn = 0; guard = 0;
    while (rn < 180 && guard++ < 6000) { const x = (Math.random() - 0.5) * WORLD_SIZE * 0.9, z = (Math.random() - 0.5) * WORLD_SIZE * 0.9; const y = heightAt(x, z); if (y < 0.5 || (y < 6 && Math.random() > 0.1)) continue; const s = 0.5 + Math.random() * 2; m.compose(new THREE.Vector3(x, y + s * 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random(), Math.random() * 6, Math.random())), new THREE.Vector3(s, s * 0.7, s)); rocks.setMatrixAt(rn++, m); }
    rocks.count = rn; rocks.castShadow = this.quality !== 'low'; this.scene.add(rocks);
  }
  private locs: { id: string; x: number; z: number }[] = [];
  private nearestLoc(x: number, z: number): string {
    if (!this.locs.length) this.locs = [['loc_camp', -5, 10], ['loc_meadow', -60, 60], ['loc_river', 30, 15], ['loc_forest', -110, -60], ['loc_hill', 95, -75], ['loc_cave', 130, -135], ['loc_lake', -170, 120], ['loc_marsh', 60, 150], ['loc_valley', -200, -150], ['loc_coast', 215, 60], ['loc_mountain', -40, -250], ['loc_desert', -240, 230]].map(([id, a, b]) => ({ id: id as string, x: a as number, z: b as number }));
    let best = this.locs[0], bd = 1e9; for (const l of this.locs) { const d = Math.hypot(l.x - x, l.z - z); if (d < bd) { bd = d; best = l; } } return best.id;
  }
  private buildWeather() {
    const n = 2400; const pos = new Float32Array(n * 6); for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 140, y = Math.random() * 70, z = (Math.random() - 0.5) * 140; pos.set([x, y, z, x, y - 1.6, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb8cfe8, transparent: true, opacity: 0.45 })); this.rain.visible = false; this.rain.frustumCulled = false; this.scene.add(this.rain);
    const sp = new Float32Array(1800 * 3); for (let i = 0; i < 1800; i++) sp.set([(Math.random() - 0.5) * 140, Math.random() * 60, (Math.random() - 0.5) * 140], i * 3);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0.9 })); this.snow.visible = false; this.snow.frustumCulled = false; this.scene.add(this.snow);
  }
  private buildFire() {
    this.fire = new THREE.PointLight(0xff9a3c, 0, 40, 1.6); this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 6), new THREE.MeshBasicMaterial({ color: 0xffa640 })); this.flame.visible = false;
    this.scene.add(this.fire, this.flame);
  }

  // ---------- characters ----------
  private buildRig(h: Human, ageY: number): Rig {
    const H = Math.max(0.5, h.body.height / 100); const child = Math.max(0, 1 - ageY / 17); const g = new THREE.Group(); const pivot = new THREE.Group(); g.add(pivot);
    const skin = new THREE.MeshStandardMaterial({ color: skinOf(h.phenotype.skin), roughness: 0.8 }); const hairM = new THREE.MeshStandardMaterial({ color: hairOf(h.phenotype.hair, h.phenotype.hairCurl), roughness: 0.9 });
    const hue = new THREE.Color().setHSL(hashStr(h.id) * 0.12 + 0.02, 0.35, 0.35 + hashStr(h.id + 'x') * 0.15); const cloth = new THREE.MeshStandardMaterial({ color: hue, roughness: 1 });
    const legLen = H * (0.47 - 0.08 * child), torsoLen = H * (0.3 - 0.02 * child), headR = H * (0.062 + 0.045 * child), armLen = H * (0.4 - 0.06 * child); const lim = H * 0.05 * (h.sex === 'male' ? 1.1 : 0.95) * (1 + 0.15 * (h.phenotype.build - 0.5));
    const cap = (r: number, l: number, m: THREE.Material) => { const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, l), 4, 8), m); mesh.castShadow = this.quality !== 'low'; return mesh; };
    const hipY = legLen; const mkLeg = (x: number) => { const hip = new THREE.Group(); hip.position.set(x, hipY, 0); const up = cap(lim * 0.95, legLen * 0.42, cloth); up.position.y = -legLen * 0.25; hip.add(up); const knee = new THREE.Group(); knee.position.y = -legLen * 0.5; const lo = cap(lim * 0.8, legLen * 0.38, skin); lo.position.y = -legLen * 0.25; knee.add(lo); hip.add(knee); pivot.add(hip); return { hip, knee }; };
    const L = mkLeg(-H * 0.055), R = mkLeg(H * 0.055);
    const torso = cap(H * (h.sex === 'male' ? 0.095 : 0.085) * (1 + 0.2 * (h.phenotype.build - 0.5)), torsoLen * 0.8, cloth); torso.position.y = hipY + torsoLen * 0.55; pivot.add(torso);
    const neckY = hipY + torsoLen * 1.0; const head = new THREE.Group(); head.position.y = neckY + headR * 0.9; const sk = new THREE.Mesh(new THREE.SphereGeometry(headR, 14, 12), skin); sk.castShadow = this.quality !== 'low'; head.add(sk);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(headR * 1.06, 14, 10, 0, Math.PI * 2, 0, Math.PI * (0.55 + 0.1 * h.phenotype.hairCurl)), hairM); hair.position.y = headR * 0.05; hair.rotation.x = -0.2; head.add(hair);
    if (h.sex === 'female' && ageY > 10) { const bun = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.5, 8, 8), hairM); bun.position.set(0, headR * 0.1, -headR * 0.95); head.add(bun); }
    const eyeM = new THREE.MeshBasicMaterial({ color: eyeOf(h.phenotype.eye) }); for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.13, 6, 6), eyeM); e.position.set(sx * headR * 0.38, headR * 0.1, headR * 0.9); head.add(e); }
    pivot.add(head);
    const mkArm = (x: number) => { const sh = new THREE.Group(); sh.position.set(x, neckY - H * 0.02, 0); const up = cap(lim * 0.7, armLen * 0.42, cloth); up.position.y = -armLen * 0.25; sh.add(up); const el = new THREE.Group(); el.position.y = -armLen * 0.5; const lo = cap(lim * 0.6, armLen * 0.4, skin); lo.position.y = -armLen * 0.25; el.add(lo); sh.add(el); pivot.add(sh); return { sh, el }; };
    const AL = mkArm(-H * 0.135), AR = mkArm(H * 0.135);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.6, H * 0.5), 6, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = H * 0.5; hit.userData.id = h.id; g.add(hit);
    this.scene.add(g);
    return { id: h.id, group: g, pivot, head, armL: AL.sh, armR: AR.sh, elbL: AL.el, elbR: AR.el, legL: L.hip, legR: R.hip, kneeL: L.knee, kneeR: R.knee, key: '', pos: new THREE.Vector3(), tgt: new THREE.Vector3(), yaw: 0, phase: Math.random() * 6, moving: false, bubbleUntil: 0, hit, height: H, speed: 2.4, lie: 0 };
  }
  private spot(s: WorldState, h: Human, night: boolean, byId: Map<string, Rig>): THREE.Vector3 {
    const st = s.settlements[h.settlementId]; const loc = s.locations[h.locationId] ?? (st && s.locations[st.locationId]);
    const camp = st ? new THREE.Vector2(st.x, st.z) : new THREE.Vector2(-5, 10); const a = hashStr(h.id) * 6.283, a2 = hashStr(h.id + h.activity) * 6.283;
    let x: number, z: number; const act = h.activity; const age = (s.time - h.birthTime) / DAYS_PER_YEAR;
    if (age < 2) { const m = h.motherId ? byId.get(h.motherId) : undefined; if (m) return new THREE.Vector3(m.pos.x + 0.7, 0, m.pos.z + 0.4); }
    if (night && act !== 'expedition') { const homes = Object.values(s.buildings).filter((b) => b.settlementId === h.settlementId && b.builtAt !== null && BUILDINGS[b.type].capacity > 0); const home = homes.length ? homes[Math.floor(hashStr(h.id) * homes.length)] : undefined; if (home) { x = home.x + Math.cos(a) * 1.4; z = home.z + Math.sin(a) * 1.4; } else { x = camp.x + Math.cos(a) * 5; z = camp.y + Math.sin(a) * 5; } }
    else if (['forage', 'hunt', 'fish', 'fetch_water', 'gather_wood', 'gather_stone', 'explore'].includes(act) && loc) { const r = loc.radius * 0.55 * (0.3 + hashStr(h.id + loc.id)); x = loc.x + Math.cos(a2) * r; z = loc.z + Math.sin(a2) * r; }
    else if ((act === 'build' || act === 'farm') && h.target && s.buildings[h.target]) { const b = s.buildings[h.target]; x = b.x + Math.cos(a) * (BUILDINGS[b.type].size * 0.7 + 1); z = b.z + Math.sin(a) * (BUILDINGS[b.type].size * 0.7 + 1); }
    else if ((act === 'tend_child' || act === 'tend_sick' || act === 'teach' || act === 'learn') && h.target && byId.get(h.target)) { const o = byId.get(h.target)!; x = o.pos.x + Math.cos(a) * 1.4; z = o.pos.z + Math.sin(a) * 1.4; }
    else { const r = 4 + hashStr(h.id + act) * 11; x = camp.x + Math.cos(a2) * r; z = camp.y + Math.sin(a2) * r; }
    return new THREE.Vector3(x, 0, z);
  }
  private poseFor(h: Human, night: boolean, moving: boolean, ageY: number): string {
    if (night && h.activity !== 'expedition') return 'sleep';
    if (moving) return h.activity === 'hunt' ? 'hunt' : 'walk';
    if (ageY < 2) return 'lie';
    switch (h.activity) {
      case 'forage': case 'gather_stone': return 'gather'; case 'gather_wood': case 'build': case 'craft': return 'hammer'; case 'farm': return 'gather';
      case 'fish': return 'fish'; case 'rest': return 'sit'; case 'socialize': return 'talk'; case 'play': return 'play'; case 'tend_child': case 'tend_sick': return 'care';
      case 'teach': case 'govern': return 'point'; case 'research': case 'learn': return 'think'; default: return 'idle';
    }
  }
  private animate(r: Rig, pose: string, t: number, h: Human, ageY: number, dt: number) {
    const s = Math.sin(t * (r.speed > 3 ? 9 : 5.5) + r.phase), c = Math.cos(t * 5.5 + r.phase); const old = ageY > 62 ? 0.25 : 0; const slow = ageY < 12 ? 1.2 : 1;
    let px = old, py = 0, legL = 0, legR = 0, knL = 0, knR = 0, aL = 0, aR = 0, eL = 0, eR = 0, hx = 0, lie = 0, lowY = 0, hz = 0, tz = 0;
    switch (pose) {
      case 'walk': legL = s * 0.7; legR = -s * 0.7; knL = Math.max(0, -s) * 0.9; knR = Math.max(0, s) * 0.9; aL = -s * 0.6; aR = s * 0.6; eL = -0.3; eR = -0.3; py = Math.abs(c) * 0.04; break;
      case 'hunt': legL = s * 0.7; legR = -s * 0.7; knL = Math.max(0, -s) * 0.9; knR = Math.max(0, s) * 0.9; aL = -s * 0.5; aR = -2.4; eR = -0.2; break;
      case 'sleep': lie = 1; aL = 0.2; aR = -0.2; break;
      case 'lie': lie = 1; aL = 0.4 + Math.sin(t * 2 + r.phase) * 0.3; aR = 0.4 + Math.cos(t * 2.3 + r.phase) * 0.3; legL = Math.sin(t * 2.1) * 0.3; break;
      case 'gather': px = 0.9 + old; aL = -1.5 + Math.sin(t * 3 + r.phase) * 0.5; aR = -1.4 + Math.cos(t * 2.6 + r.phase) * 0.5; eL = -0.5; eR = -0.5; legL = 0.15; legR = -0.15; break;
      case 'hammer': aR = -2.4 + Math.sin(t * 5 + r.phase) * 1.1; aL = -1 + Math.sin(t * 5 + r.phase + 1) * 0.3; eR = -0.8; px = 0.15 + old; break;
      case 'fish': px = 0.2 + old; aR = -1.2 + Math.sin(t * 1.4) * 0.5; aL = -0.5; eR = -0.6; break;
      case 'sit': lowY = h.body.height / 100 * 0.25; legL = -1.45; legR = -1.45; knL = 1.45; knR = 1.45; aL = -0.4; aR = -0.4; eL = -0.5; eR = -0.5; px = 0.12 + old; break;
      case 'talk': aR = -0.7 + Math.sin(t * 3 + r.phase) * 0.5; aL = -0.35 + Math.sin(t * 2.3 + r.phase) * 0.3; eR = -0.9; eL = -0.5; hx = Math.sin(t * 2.5 + r.phase) * 0.12; break;
      case 'play': py = Math.abs(Math.sin(t * 5 + r.phase)) * 0.25; aL = Math.sin(t * 6) * 1.5; aR = -Math.sin(t * 6) * 1.5; legL = Math.sin(t * 6) * 0.5; legR = -Math.sin(t * 6) * 0.5; break;
      case 'care': px = 0.3 + old; aL = -1.0; aR = -1.0; eL = -1.1; eR = -1.1; hx = 0.3; break;
      case 'point': aR = -1.5 + Math.sin(t * 2 + r.phase) * 0.2; eR = -0.1; aL = -0.2; hx = Math.sin(t * 1.4) * 0.1; break;
      case 'think': aR = -1.7; eR = -2.0; aL = -0.2; hx = 0.15; break;
      default: aL = Math.sin(t * 1.5 + r.phase) * 0.05; aR = -aL; px = old;
    }
    const E = h.emotions; if (pose !== 'sleep' && pose !== 'lie') {
      if (E.fear > 0.6) { lowY += 0.08; px += 0.25; aL = -1.2; aR = -1.2; eL = -1.4; eR = -1.4; tz = Math.sin(t * 40) * 0.02; }
      else if (E.sadness > 0.7) { hx = 0.5; px += 0.1; }
      else if (E.anger > 0.55 && (pose === 'talk' || pose === 'idle')) { aL = -0.9; aR = -0.9; eL = -1.6; eR = -1.6; }
      else if (E.joy > 0.8 && pose === 'idle') py += Math.abs(Math.sin(t * 4 + r.phase)) * 0.08;
    }
    const k = Math.min(1, dt * 10 * slow); const lerp = (a: number, b: number) => a + (b - a) * k;
    r.pivot.rotation.x = lerp(r.pivot.rotation.x, px); r.pivot.rotation.z = lerp(r.pivot.rotation.z, tz); r.lie = lerp(r.lie, lie);
    r.legL.rotation.x = lerp(r.legL.rotation.x, legL); r.legR.rotation.x = lerp(r.legR.rotation.x, legR); r.kneeL.rotation.x = lerp(r.kneeL.rotation.x, knL); r.kneeR.rotation.x = lerp(r.kneeR.rotation.x, knR);
    r.armL.rotation.x = lerp(r.armL.rotation.x, aL); r.armR.rotation.x = lerp(r.armR.rotation.x, aR); r.elbL.rotation.x = lerp(r.elbL.rotation.x, eL); r.elbR.rotation.x = lerp(r.elbR.rotation.x, eR); r.head.rotation.x = lerp(r.head.rotation.x, hx);
    r.pivot.position.y = lerp(r.pivot.position.y, py - lowY); r.group.rotation.x = -r.lie * Math.PI / 2 * 0.98; void hz;
  }

  // ---------- per-frame update ----------
  syncState(s: WorldState, selectedId: string | null) {
    const wt = toWorldTime(s.time); const dt = Math.min(0.1, this.clock.getDelta()); const tnow = this.clock.elapsedTime;
    this.fpsAcc += dt; this.fpsN++; if (this.fpsAcc > 0.5) { this.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }
    // cosmetic daylight: one visual day per 150 real seconds (a true 1x day lasts ~1 s and would strobe)
    const phase = ((performance.now() / 1000) / 150) % 1; const elev = Math.sin((phase - 0.25) * Math.PI * 2); const day = Math.max(0, Math.min(1, elev * 2.2 + 0.25)); this.daylight = day; const night = day < 0.18;
    const w = s.weather;
    this.sun.position.copy(this.controls.target).add(new THREE.Vector3(Math.cos((phase - 0.25) * 6.283) * 120, Math.max(8, elev * 140), 60)); this.sun.target.position.copy(this.controls.target);
    this.sun.intensity = Math.max(0.05, 2.4 * day) * (1 - 0.6 * w.cloud * 0.8); this.hemi.intensity = 0.18 + 0.7 * day;
    const sk = new THREE.Color(0.02, 0.03, 0.1).lerp(col(0.25, 0.45, 0.85), day).lerp(col(0.45, 0.5, 0.58), w.cloud * 0.55 * day);
    const hz = new THREE.Color(0.03, 0.04, 0.09).lerp(col(0.72, 0.84, 0.95), day).lerp(col(0.95, 0.55, 0.3), Math.max(0, 1 - Math.abs(elev) * 4) * 0.5 * (day > 0.05 ? 1 : 0)).lerp(col(0.6, 0.63, 0.68), w.cloud * 0.6 * day);
    this.skyMat.uniforms.top.value.copy(sk); this.skyMat.uniforms.bottom.value.copy(hz); (this.scene.fog as THREE.FogExp2).color.copy(hz); (this.scene.fog as THREE.FogExp2).density = 0.0012 + w.fog * 0.006 + w.rain * 0.0012 + (1 - day) * 0.0006;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - day * 3.5) * (1 - w.cloud * 0.7);
    this.sunMesh.position.set(Math.cos((phase - 0.25) * 6.283) * 1500, elev * 1500, 400); this.moonMesh.position.set(-Math.cos((phase - 0.25) * 6.283) * 1500, -elev * 1500, -400);
    const seasonTint = [col(1, 1.03, 0.96), col(1.04, 1, 0.9), col(1.18, 0.92, 0.72), col(1.25, 1.3, 1.38)][wt.seasonIndex]; (this.terrain.material as THREE.MeshStandardMaterial).color.lerp(seasonTint, 0.02);
    const tc = [0x2f6b34, 0x2a7a30, 0xa8641f, 0x3a4a3a][wt.seasonIndex]; (this.trees.crown.material as THREE.MeshStandardMaterial).color.lerp(new THREE.Color(tc), 0.02);
    this.water.position.y = WATER_LEVEL + Math.sin(tnow * 0.8) * 0.04; (this.water.material as THREE.MeshStandardMaterial).map!.offset.set(tnow * 0.004, tnow * 0.006);
    // weather particles follow the camera target
    const ctr = this.controls.target; this.rain.visible = w.rain > 0.15 && w.snow === 0; this.snow.visible = w.snow > 0.15;
    if (this.rain.visible) { const p = this.rain.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i += 2) { let y = p.getY(i) - 60 * dt * (0.6 + w.rain); if (y < 0) y += 70; p.setY(i, y); p.setY(i + 1, y - 1.6); } p.needsUpdate = true; this.rain.position.set(ctr.x, 0, ctr.z); (this.rain.material as THREE.LineBasicMaterial).opacity = 0.15 + 0.4 * w.rain; }
    if (this.snow.visible) { const p = this.snow.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { let y = p.getY(i) - 4 * dt; if (y < 0) y += 60; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(tnow + i) * 0.01); } p.needsUpdate = true; this.snow.position.set(ctr.x, 0, ctr.z); }
    if (w.storm > 0.5 && Math.random() < 0.004) this.flash = 1; this.flash = Math.max(0, this.flash - dt * 4); if (this.flash > 0) this.hemi.intensity += this.flash * 2;
    this.renderer.toneMappingExposure = 0.9 + 0.3 * day;
    // vegetation reflects the ecology (trees/bushes disappear when depleted)
    if (tnow - this.lastVeg > 1.5) { this.lastVeg = tnow; this.updateVegetation(s); }
    this.updateBuildings(s); this.updateAnimals(s, dt, tnow);
    const st0 = s.settlements.s0; const fireOn = !!st0 && settlementKnow(s, 's0', 'fire_making') > 0.3 && st0.stock.wood > 0.3;
    if (st0) { this.fire.position.set(st0.x + 2, heightAt(st0.x + 2, st0.z) + 1.2, st0.z); this.flame.position.copy(this.fire.position).y -= 0.4; }
    this.fire.intensity = fireOn ? (night ? 28 : 6) * (0.85 + 0.15 * Math.sin(tnow * 17) * Math.random()) : 0; this.flame.visible = fireOn; this.flame.scale.setScalar(0.9 + 0.2 * Math.sin(tnow * 14));
    this.updateCharacters(s, dt, tnow, night, selectedId);
    this.updateCamera(s, dt, selectedId);
    this.controls.update(); this.renderer.render(this.scene, this.camera);
    return { daylight: day, night };
  }
  private updateVegetation(s: WorldState) {
    const fracW: Record<string, number> = {}, fracF: Record<string, number> = {}; for (const l of Object.values(s.locations)) { fracW[l.id] = Math.min(1, woodAvailable(l) / Math.max(1, woodCapacity(l)) * 1.15); fracF[l.id] = Math.min(1, foodAvailable(l) / Math.max(1, foodCapacity(l))); }
    const m = new THREE.Matrix4(); const T = this.trees; let changed = false;
    T.data.forEach((d, i) => { const f = fracW[d.loc] ?? 1; const v = f > d.t * 0.95 ? 1 : 0; if (T.vis[i] === v) return; T.vis[i] = v; changed = true; const sc = v ? d.s : 0.0001; m.compose(this.tmp.set(d.x, d.y - 0.2, d.z), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc)); T.crown.setMatrixAt(i, m); T.trunk.setMatrixAt(i, m); });
    if (changed) { T.crown.instanceMatrix.needsUpdate = true; T.trunk.instanceMatrix.needsUpdate = true; }
    const B = this.bushes; changed = false;
    B.data.forEach((d, i) => { const f = fracF[d.loc] ?? 1; const v = f > d.t * 0.9 ? 1 : 0; if (B.vis[i] === v) return; B.vis[i] = v; changed = true; const sc = v ? d.s : 0.0001; m.compose(this.tmp.set(d.x, d.y, d.z), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc)); B.mesh.setMatrixAt(i, m); });
    if (changed) B.mesh.instanceMatrix.needsUpdate = true;
  }
  private makeBuilding(b: Building): THREE.Group {
    const g = new THREE.Group(); const wood = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 1 }), stone = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 1 }), thatch = new THREE.MeshStandardMaterial({ color: 0xb59a52, roughness: 1 });
    const add = (m: THREE.Mesh, y = 0) => { m.position.y += y; m.castShadow = this.quality !== 'low'; m.receiveShadow = true; g.add(m); return m; };
    const S = BUILDINGS[b.type].size;
    switch (b.type) {
      case 'shelter': { const r = new THREE.Mesh(new THREE.BoxGeometry(S, 0.15, S * 0.8), thatch); r.rotation.z = 0.7; add(r, S * 0.35); for (const x of [-S / 2, S / 2]) add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, S * 0.8, 5), wood), S * 0.4).position.x = x; break; }
      case 'hut': add(new THREE.Mesh(new THREE.CylinderGeometry(S * 0.5, S * 0.55, S * 0.5, 10), wood), S * 0.25); add(new THREE.Mesh(new THREE.ConeGeometry(S * 0.7, S * 0.55, 10), thatch), S * 0.78); break;
      case 'house': add(new THREE.Mesh(new THREE.BoxGeometry(S, S * 0.55, S * 0.8), stone), S * 0.28); { const r = new THREE.Mesh(new THREE.ConeGeometry(S * 0.75, S * 0.4, 4), thatch); r.rotation.y = Math.PI / 4; add(r, S * 0.75); } break;
      case 'farm': { const f = new THREE.Mesh(new THREE.BoxGeometry(S, 0.12, S), new THREE.MeshStandardMaterial({ color: 0x5b3e24, roughness: 1 })); add(f, 0.06); for (let i = -2; i <= 2; i++) { const row = new THREE.Mesh(new THREE.BoxGeometry(S * 0.9, 0.35, 0.3), new THREE.MeshStandardMaterial({ color: 0x5f9b3a })); row.name = 'crop'; row.position.set(0, 0.25, i * S * 0.18); g.add(row); } break; }
      case 'wall': add(new THREE.Mesh(new THREE.BoxGeometry(S * 2, 2.5, 0.8), stone), 1.25); break;
      case 'bridge': add(new THREE.Mesh(new THREE.BoxGeometry(S * 2, 0.3, 2), wood), 0.6); break;
      case 'storage': add(new THREE.Mesh(new THREE.BoxGeometry(S * 0.8, S * 0.5, S * 0.8), wood), S * 0.25); add(new THREE.Mesh(new THREE.BoxGeometry(S * 0.95, 0.2, S * 0.95), thatch), S * 0.55); break;
      case 'pen': { const ring = new THREE.Mesh(new THREE.TorusGeometry(S * 0.5, 0.12, 5, 14), wood); ring.rotation.x = Math.PI / 2; add(ring, 0.7); break; }
      default: add(new THREE.Mesh(new THREE.BoxGeometry(S, S * 0.5, S * 0.8), b.type === 'hall' || b.type === 'market' ? wood : stone), S * 0.25); add(new THREE.Mesh(new THREE.ConeGeometry(S * 0.75, S * 0.4, 4), thatch), S * 0.7).rotation.y = Math.PI / 4;
    }
    g.position.set(b.x, heightAt(b.x, b.z), b.z); g.rotation.y = b.rot; this.scene.add(g); return g;
  }
  private updateBuildings(s: WorldState) {
    for (const [id, g] of this.bldg) if (!s.buildings[id]) { this.scene.remove(g); this.bldg.delete(id); }
    for (const b of Object.values(s.buildings)) {
      let g = this.bldg.get(b.id); if (!g) { g = this.makeBuilding(b); this.bldg.set(b.id, g); }
      const prog = b.builtAt === null ? 0.12 + 0.88 * b.progress : 1; g.scale.set(1, Math.max(0.05, prog), 1); g.visible = b.condition > 0.02;
      if (b.farm) g.children.forEach((c) => { if (c.name === 'crop') { const gr = b.farm!.state === 'growing' ? Math.min(1, (s.time - b.farm!.plantedAt) / Math.max(1, b.farm!.readyAt - b.farm!.plantedAt)) : b.farm!.state === 'ready' ? 1 : 0.05; c.scale.y = 0.2 + gr * 2; ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.setRGB(b.farm!.state === 'ready' ? 0.85 : 0.37, b.farm!.state === 'ready' ? 0.75 : 0.6, 0.23); } });
    }
  }
  private updateAnimals(s: WorldState, dt: number, t: number) {
    if (!this.animals.length) {
      const mk = (kind: string, loc: string, hx: number, hz: number) => { const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.5), new THREE.MeshStandardMaterial({ color: kind === 'wolf' ? 0x5a5a5e : kind === 'deer' ? 0x9a6b3c : 0xb9a58a })); body.position.y = 0.9; const hd = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.35), body.material); hd.position.set(0.8, 1.3, 0); g.add(body, hd); for (const lx of [-0.5, 0.5]) for (const lz of [-0.18, 0.18]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 4), body.material); l.position.set(lx, 0.4, lz); g.add(l); } const sc = kind === 'hare' ? 0.35 : kind === 'wolf' ? 0.85 : 1; g.scale.setScalar(sc); g.castShadow = true; this.scene.add(g); this.animals.push({ mesh: g, loc, kind, ph: Math.random() * 6, home: new THREE.Vector2(hx, hz), v: new THREE.Vector2() }); };
      for (const l of this.locs.length ? this.locs : (this.nearestLoc(0, 0), this.locs)) for (const k of ['deer', 'deer', 'deer', 'hare', 'hare', 'wolf']) { if (['loc_lake', 'loc_coast', 'loc_river', 'loc_cave', 'loc_desert'].includes(l.id) && k !== 'hare') continue; mk(k, l.id, l.x + (Math.random() - 0.5) * 40, l.z + (Math.random() - 0.5) * 40); }
    }
    const counts: Record<string, number> = {}; const seen: Record<string, number> = {};
    for (const a of this.animals) { const key = a.loc + a.kind; const loc = s.locations[a.loc]; const pop = loc?.fauna[a.kind] ?? 0; const cap = a.kind === 'hare' ? 3 : 3; const n = Math.min(cap, Math.round(Math.sqrt(pop) * (a.kind === 'hare' ? 0.3 : 0.5))); counts[key] = n; seen[key] = (seen[key] ?? 0) + 1; const show = seen[key] <= n && !!loc && loc.discovered !== undefined; a.mesh.visible = show;
      if (!show) continue; a.ph += dt; const fleeD = this.camera.position.distanceTo(a.mesh.position); const sp = a.kind === 'hare' ? 2.2 : 1.2; a.v.set(Math.sin(a.ph * 0.31 + a.home.x) , Math.cos(a.ph * 0.27 + a.home.y)).multiplyScalar(sp * (fleeD < 14 ? 2.5 : 1) * dt);
      const px = a.mesh.position.x + a.v.x, pz = a.mesh.position.z + a.v.y; const hx = a.home.x - px, hz = a.home.y - pz; const far = Math.hypot(hx, hz) > 28; a.mesh.position.x = far ? px + hx * 0.02 : px; a.mesh.position.z = far ? pz + hz * 0.02 : pz;
      if (a.mesh.position.x === 0 && a.mesh.position.z === 0) a.mesh.position.set(a.home.x, 0, a.home.y);
      a.mesh.position.y = Math.max(WATER_LEVEL + 0.1, heightAt(a.mesh.position.x, a.mesh.position.z)); a.mesh.rotation.y = Math.atan2(-a.v.y, a.v.x); a.mesh.position.y += Math.abs(Math.sin(t * 4 + a.ph)) * 0.02; }
  }
  private updateCharacters(s: WorldState, dt: number, t: number, night: boolean, selectedId: string | null) {
    const alive = Object.values(s.humans).filter((h) => h.status === 'alive' && !h.away);
    const cam = this.controls.target; alive.sort((a, b) => { const ra = this.rigs.get(a.id), rb = this.rigs.get(b.id); const da = ra ? ra.pos.distanceToSquared(cam) : 1e9, db = rb ? rb.pos.distanceToSquared(cam) : 1e9; return da - db; });
    const want = new Set(alive.slice(0, MAX_RIGS).map((h) => h.id)); if (selectedId && s.humans[selectedId]?.status === 'alive') want.add(selectedId);
    for (const [id, r] of this.rigs) if (!want.has(id)) { this.scene.remove(r.group); r.label?.remove(); this.rigs.delete(id); }
    // new speech
    const convs = s.conversations; if (this.convSeen > convs.length) this.convSeen = 0; for (let i = this.convSeen; i < convs.length; i++) { const r = this.rigs.get(convs[i].speakerId); if (r) r.bubbleUntil = performance.now() + 4500; } this.convSeen = convs.length;
    const byId = this.rigs; const w = this.renderer.domElement.clientWidth, hgt = this.renderer.domElement.clientHeight; let vis = 0;
    for (const h of alive) {
      if (!want.has(h.id)) continue; const ageY = (s.time - h.birthTime) / DAYS_PER_YEAR; const key = Math.round(h.body.height / 5) + h.sex + (h.phenotype.skin * 20 | 0);
      let r = this.rigs.get(h.id);
      if (!r || r.key !== key) { const old = r; if (old) { this.scene.remove(old.group); old.label?.remove(); } r = this.buildRig(h, ageY); r.key = key; if (old) { r.pos.copy(old.pos); r.label = undefined; } else { const sp = this.spot(s, h, night, byId); r.pos.copy(sp); r.pos.y = heightAt(sp.x, sp.z); } this.rigs.set(h.id, r); }
      const target = this.spot(s, h, night, byId); r.tgt.copy(target); const dx = target.x - r.pos.x, dz = target.z - r.pos.z; const dist = Math.hypot(dx, dz);
      const speed = (dist > 35 ? 5.2 : ageY < 12 ? 1.6 : ageY > 62 ? 1.4 : 2.5) * (h.emotions.fear > 0.6 ? 1.6 : 1); r.speed = speed; r.moving = dist > 0.8;
      if (dist > 160) { r.pos.x = target.x; r.pos.z = target.z; } else if (r.moving) { const step = Math.min(dist, speed * dt); r.pos.x += dx / dist * step; r.pos.z += dz / dist * step; r.yaw = Math.atan2(dx, dz); }
      else if (h.activity === 'socialize' || h.activity === 'tend_child' || h.activity === 'teach') { const o = h.target ? this.rigs.get(h.target) : undefined; if (o) r.yaw = Math.atan2(o.pos.x - r.pos.x, o.pos.z - r.pos.z); }
      r.pos.y = Math.max(WATER_LEVEL - 0.1, heightAt(r.pos.x, r.pos.z)); r.group.position.copy(r.pos); r.group.rotation.y += (Math.atan2(Math.sin(r.yaw - r.group.rotation.y), Math.cos(r.yaw - r.group.rotation.y))) * Math.min(1, dt * 8);
      const pose = this.poseFor(h, night, r.moving, ageY); this.animate(r, pose, t, h, ageY, dt); vis++;
      // overlay labels (names + speech bubbles) — only near the camera
      const d2 = r.pos.distanceTo(this.camera.position); const showLabel = d2 < 80 || h.id === selectedId; this.tmp.copy(r.pos).y += r.height + 0.35; this.tmp.project(this.camera);
      const on = showLabel && this.tmp.z < 1 && Math.abs(this.tmp.x) < 1.1 && Math.abs(this.tmp.y) < 1.1;
      if (on && !r.label) { const d = document.createElement('div'); d.className = 'g-label'; this.labelRoot.appendChild(d); r.label = d; }
      if (r.label) { if (!on) r.label.style.display = 'none'; else { const talking = performance.now() < r.bubbleUntil && h.lastWords; r.label.style.display = 'block'; r.label.style.transform = `translate(-50%,-100%) translate(${(this.tmp.x * 0.5 + 0.5) * w}px,${(-this.tmp.y * 0.5 + 0.5) * hgt}px)`; const html = `<b class="${h.id === selectedId ? 'sel' : ''}">${h.name}</b>${talking ? `<span>${h.lastWords}</span>` : ''}`; if (r.label.dataset.h !== html) { r.label.innerHTML = html; r.label.dataset.h = html; } } }
    }
    this.visibleCount = vis;
  }
  private updateCamera(s: WorldState, dt: number, selectedId: string | null) {
    const sp = (this.keys.has('shift') ? 90 : 38) * dt; const f = new THREE.Vector3(); this.camera.getWorldDirection(f); f.y = 0; f.normalize(); const rt = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0));
    if (this.keys.has('w')) this.controls.target.addScaledVector(f, sp); if (this.keys.has('s')) this.controls.target.addScaledVector(f, -sp); if (this.keys.has('d')) this.controls.target.addScaledVector(rt, sp); if (this.keys.has('a')) this.controls.target.addScaledVector(rt, -sp);
    let goal: THREE.Vector3 | null = null; const id = this.followId ?? selectedId;
    if (this.mode === 'character' && id) { const r = this.rigs.get(id); if (r) goal = r.pos.clone().setY(r.pos.y + 1); }
    else if (this.mode === 'family' && id) { const fam = s.humans[id]?.familyId ? s.families[s.humans[id].familyId!] : undefined; const pts = (fam?.memberIds ?? []).map((m) => this.rigs.get(m)).filter(Boolean) as Rig[]; if (pts.length) { goal = new THREE.Vector3(); pts.forEach((p) => goal!.add(p.pos)); goal.multiplyScalar(1 / pts.length); } }
    else if (this.mode === 'settlement') { const st = s.settlements[(id && s.humans[id]?.settlementId) || 's0'] ?? s.settlements.s0; if (st) goal = new THREE.Vector3(st.x, heightAt(st.x, st.z), st.z); }
    if (goal) this.controls.target.lerp(goal, Math.min(1, dt * 3));
    if (this.mode === 'top') { const d = Math.max(60, this.camera.position.distanceTo(this.controls.target)); const tp = this.controls.target; this.camera.position.lerp(new THREE.Vector3(tp.x, tp.y + d, tp.z + d * 0.02), Math.min(1, dt * 3)); }
  }
  setMode(m: CamMode, id?: string | null) {
    this.mode = m; if (id !== undefined) this.followId = id;
    if (m === 'region') { this.controls.target.set(-30, 0, -20); this.camera.position.set(-30, 330, 220); }
    if (m === 'free' || m === 'character') { const d = this.camera.position.distanceTo(this.controls.target); if (d > 140) this.camera.position.sub(this.controls.target).setLength(40).add(this.controls.target); }
  }
  focus(x: number, z: number) { this.controls.target.set(x, heightAt(x, z), z); }
  private pick(e: PointerEvent) {
    const rc = this.renderer.domElement.getBoundingClientRect(); const v = new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera); const hits = this.ray.intersectObjects([...this.rigs.values()].map((r) => r.hit), false);
    this.onPick(hits.length ? (hits[0].object.userData.id as string) : null);
  }
  dispose() { this.dispose_.forEach((f) => f()); this.rigs.forEach((r) => r.label?.remove()); this.renderer.dispose(); this.controls.dispose(); }
}
