// Leaf Stream: the world. Water, mud, stones, twigs and the leaf. No drawing in here.
// Units: 1 cell = 1 unit, for lengths and heights alike. x runs downstream, y runs across.
(function (root) {
  'use strict';

  const L = 720, W = 144, N = L * W;
  const SLOPE = 0.02;
  const G = 340;             // low enough for one step a frame, high enough that ordinary flow stays below its own wave speed
  const DT = 1 / 60;
  const N2_MUD = 1.75e-4;    // Manning roughness, squared
  const N2_SLICK = 0.3e-4;   // a freshly scraped channel: this is where the speed comes from
  const N2_STONE = 0.4e-4;
  const N2_PIPE = 0.5e-4;     // any smoother and the flow breaks up into slugs
  const SLUDGE = 18;         // how much rougher an over-dug bed is
  const FLOOR = 28, LIP = 8; // the storm drain, \__/: flat for this far each side and under water right across, then up at 45 degrees to the lip
  const PIPE = 34;           // how far the leaf travels round it for each radian it swings
  const EDGE = 27 / PIPE;    // as far across as the water will float a leaf
  const LAP = 201, LAPS = 3; // the drain is a treadmill: it slides back this far at a time, and comes round this many times
  const SHORE = 640;         // on the beach, everything past here is sea
  const STAGES = [
    { key: 'garden', name: 'The garden' },
    { key: 'verge', name: 'The rocky verge' },
    { key: 'gutter', name: 'The gutter' },
    { key: 'tunnel', name: 'The storm drain' },
    { key: 'beach', name: 'The beach' },
  ];
  const PERFECT = 0.14, GREAT = 0.32, CLOSE = 0.6; // tricks: how many seconds either side of the moment
  const START_X = 70;        // leaves can be dropped upstream of here

  const LEAVES = {
    curled: { name: 'Curled leaf', width: 0.6, draft: 0.22, sail: 1.0, soakRate: 0.75, r: 3.6 },
    maple: { name: 'Flat maple', width: 0.85, draft: 0.38, sail: 0.15, soakRate: 1.0, r: 4.3 },
  };

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const bump = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

  // Friction grows as depth to the power -7/3. Looked up, because it is needed millions of times a second.
  const DRAG = new Float64Array(8192);
  for (let i = 0; i < 8192; i++) DRAG[i] = Math.pow(Math.max(i, 1) / 512, -7 / 3);

  // The garden is a yard with a planted bed down each side. Below nought is inside a bed, and its timber edge is the outer 3.
  function bedEdge(x, y) {
    const box = (x1, y0, y1) => { const dx = Math.max(-40 - x, x - x1) + 9, dy = Math.max(y0 - y, y - y1) + 9; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - 9; };
    return Math.min(box(488, -40, 36), box(572, 108, 190));
  }

  // The leaf's way round the drain is one loop: across the floor, up a wall, over the top and back.
  // th runs from 0 in the middle to pi overhead.
  function around(th) { // how far across, and how high
    th = Math.atan2(Math.sin(th), Math.cos(th));
    const a = Math.abs(th), side = th < 0 ? -1 : 1, wall = FLOOR / PIPE;
    if (a < wall) return [th * PIPE, 0];
    if (a < 1.3) { const up = (a - wall) / (1.3 - wall) * LIP; return [side * (FLOOR + up), up]; }
    const p = (a - 1.3) / (Math.PI - 1.3) * Math.PI / 2;
    return [side * ((FLOOR + LIP) * Math.cos(p) + 9 * Math.sin(2 * p)), LIP + 56 * Math.sin(p)];
  }
  const wallHeight = d => clamp(d - FLOOR, 0, LIP);
  const onWall = (off, x) => { let lo = 0, hi = 1.3; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (around(m, x)[0] < Math.abs(off)) lo = m; else hi = m; } return Math.sign(off) * lo; };
  const lean = (th, x) => { const p = around(th + 0.02, x), q = around(th - 0.02, x); return [(p[0] - q[0]) / 0.04, (p[1] - q[1]) / 0.04]; };

  class World {
    constructor(seed, stage = 1) {
      this.stage = stage;
      this.theme = STAGES[stage - 1].key;
      this.paved = this.theme === 'gutter' || this.theme === 'tunnel';
      this.goal = this.theme === 'beach' ? null : { x: 700, y: { gutter: 27, tunnel: 72 }[this.theme] || 30, r: 9 };
      for (const k of ['z', 'z0', 'o', 'b', 'floor', 'h', 'qx', 'qy', 'u', 'v', 'mud', 'wet', 'grass', 'stone', 'n2', 'H', 'sc'])
        this[k] = new Float32Array(N);
      this.active = new Int32Array(N); this.count = 0;
      this.mark = new Uint8Array(N);
      this.seed = seed;
      this.rand = rng(seed * 7 + stage * 1013);
      this.time = 0;
      this.steer = null;
      this.waves = [];
      this.riders = 0; // ladybirds aboard, all the way from the garden
      this.pipe = this.theme === 'tunnel';
      this.leaf = null;
      this.events = [];
      this.buildLand();
      // Places in the gutter to spin off: each wheel, and each side drain. On the beach the breakers come to you.
      this.marks = this.theme !== 'gutter' ? [] : [...this.things.filter(t => t.look === 'tyre').map(t => ({ kind: 'wheel', x: t.x })), ...this.gullies.map(g => ({ kind: 'grate', x: g.x }))].sort((a, b) => a.x - b.x);
      this.breakers = []; this.toBreaker = 0.6;
      this.resetWater();
    }

    buildLand() {
      const r = this.rand;
      const lat = new Float32Array(128 * 128);
      for (let i = 0; i < lat.length; i++) lat[i] = r() * 2 - 1;
      const noise = (x, y) => {
        const xi = Math.floor(x), yi = Math.floor(y);
        let fx = x - xi, fy = y - yi;
        fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        const g = (a, b) => lat[(a & 127) + (b & 127) * 128];
        return (g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx) * (1 - fy)
             + (g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx) * fy;
      };
      const T = this.theme, dirt = !this.paved, goalY = this.goal ? this.goal.y : 72;
      const pick = (lo, hi) => lo + r() * (hi - lo);

      // First a route that is known to work, winding from gap to gap. Then rock everywhere it is not.
      let side = r() < 0.5 ? -1 : 1;
      const gatesAt = { garden: [245, 440], verge: [150, 235, 320, 410, 495], gutter: [190, 345, 500], tunnel: [], beach: [175, 290, 405, 520] }[T];
      const reach = { garden: [13, 20], verge: [17, 27], gutter: [15, 19], tunnel: [10, 17], beach: [16, 27] }[T];
      this.gates = gatesAt.map(x => {
        side = -side;
        const off = pick(...reach);
        if (T === 'gutter') return { x, y: 27 + off };
        const line = 72 + (goalY - 72) * (x - 72) / 546, y = clamp(line + side * off, T === 'garden' ? 50 : 40, T === 'garden' ? 94 : 110);
        if (Math.abs(y - line) > 13) return { x, y };
        side = -side;
        return { x, y: line + side * Math.max(off, 16) };
      });
      const start = T === 'gutter' ? 27 : 72;
      const knots = [[0, start], [72, start]];
      for (const g of this.gates) {
        if (T === 'gutter') knots.push([g.x - 42, 27], [g.x - 7, g.y], [g.x + 7, g.y], [g.x + 42, 27]);
        else knots.push([g.x - 9, g.y], [g.x + 9, g.y]);
      }
      knots.push([618, goalY], [L, goalY]);
      this.centre = new Float32Array(L);
      for (let x = 0, k = 0; x < L; x++) {
        while (k < knots.length - 2 && x >= knots[k + 1][0]) k++;
        const [x0, y0] = knots[k], [x1, y1] = knots[k + 1];
        this.centre[x] = y0 + (y1 - y0) * smooth(x0, x1, x);
      }
      if (this.pipe) this.centre.fill(72); // storm drains run dead straight
      const cy = x => this.centre[clamp(Math.round(x), 0, L - 1)];

      this.things = [];
      const pebble = (x, y, rad) => this.things.push({ kind: 'pebble', x, y, r: rad, a: r() * 6.28, tone: r(), squash: 0.75 + r() * 0.25 });
      const twig = (x, y, len, a) => this.things.push({ kind: 'twig', x, y, r: 0.95, len, a, tone: r() });
      const rock = (x, y, rad, look) => this.things.push({ kind: 'rock', look, x, y, r: rad, a: r() * 6.28, tone: r(), seed: r() * 100 });

      // Rock and hard ground cannot be shifted or dug. Every barrier has a way through, and now and then a second one.
      const slabs = [];
      this.gates.forEach((g, n) => {
        if (T === 'gutter') { rock(g.x, 24, 9.5, 'tyre'); return; }
        const half = T === 'garden' ? 36 : 47, hard = dirt && (n + (this.seed & 1)) % 2 === 1;
        if (hard) slabs.push(g);
        for (let y = 72 - half; y < 72 + half;) {
          const rad = hard ? pick(4, 6.5) : pick(6.5, 10);
          y += rad * 0.95;
          const away = Math.abs(y - g.y);
          if (away > 11 + rad && !(away > 30 && r() < 0.12)) rock(g.x + pick(-4, 4), y, rad, 'stone');
          y += rad * (hard ? 2.6 : 0.95);
        }
      });

      this.barriers = []; this.roll = 0; this.lap = 0;
      if (this.pipe) { this.barriers.push({ x: 75, th: 0 }); this.fillDrain(); }

      // In between, things that can be dealt with.
      const menu = { garden: ['twigs', 'pebbles', 'ridge'], verge: ['turf', 'twigs', 'ridge', 'pebbles'], gutter: ['silt', 'silt', 'silt', 'twigs'], tunnel: [], beach: ['ridge', 'pebbles', 'hollow'] }[T].slice();
      if (T !== 'garden') for (let i = menu.length; i-- > 1;) { const j = r() * (i + 1) | 0; [menu[i], menu[j]] = [menu[j], menu[i]]; }
      const spotsAt = { garden: [150, 345, 535], verge: [192, 278, 365, 452], gutter: [115, 267, 422, 575], tunnel: [], beach: [232, 348, 462] }[T];
      this.trouble = spotsAt.map((x, i) => ({ kind: menu[i], x, side: r() < 0.5 ? -1 : 1 }));
      this.gullies = T === 'gutter' ? [{ x: 235, y: 21 }, { x: 465, y: 21 }] : [];

      for (let y = 0; y < W; y++) for (let x = 0; x < L; x++) {
        const i = y * L + x, c = this.centre[x], d = Math.abs(y - c), fall = SLOPE * (L - x) + 3.4;
        const kerb = (dirt ? T !== 'beach' : T === 'gutter') && y < 16;
        const pool = 2.0 * Math.exp(-Math.pow(d / 21, 4)) * smooth(56, 42, x);
        const rough = noise(x * 0.09, y * 0.09) * 0.32 + noise(x * 0.27, y * 0.27) * 0.12;
        let z = fall, floor = -99, grass = 0, stone = 0;
        if (dirt) {
          // Nearly flat from side to side, so water spreads. Only the pool at the top is ready made.
          const road = T === 'beach' ? 0 : smooth(598, 606, x + noise(x * 0.2, y * 0.2) * 5);
          const chute = T === 'beach' ? 0 : smooth(575, 612, x);
          z -= 0.2 * Math.exp(-Math.pow(d / 26, 2)) + pool;
          if (chute) { // a concrete apron: wherever the trench comes out, it is caught and led across to the grate
            const off = y - goalY, wide = off > 0 ? 9 + 71 * smooth(676, 596, x) : 11, inside = smooth(wide + 3, wide - 3, Math.abs(off));
            z += chute * (inside * (Math.max(off, 0) * 0.028 - 2.9) + (1 - inside) * 2);
          }
          for (const t of this.trouble) {
            const dx = x - t.x;
            if (t.kind === 'hollow') z -= 2.6 * Math.exp(-Math.pow(Math.hypot(dx / 19, (y - this.centre[t.x] - t.side * 9) / 14), 4));
            if (t.kind === 'ridge') z += 1.6 * bump(x, t.x + noise(y * 0.05, 3.3) * 6, 9);
            if (t.kind === 'turf') grass = Math.max(grass, smooth(30, 22, Math.abs(dx) + noise(x * 0.1, y * 0.1) * 6));
          }
          z += rough * (1 - road * 0.9);
          z += 5 * smooth(44, 74, Math.abs(y - 72)) * (1 - road * 0.5) * (T === 'beach' ? smooth(690, 600, x) : 1);
          for (const g of slabs) {
            const hard = smooth(13, 10.5, Math.abs(x - g.x) + noise(x * 0.12, y * 0.12) * 5) * smooth(9.5, 12, Math.abs(y - g.y) + noise(x * 0.15, y * 0.15 + 9) * 2);
            z += hard * 1.1; stone = Math.max(stone, hard);
          }
          if (T !== 'beach') grass = (1 - road) * Math.max(grass, smooth(-0.25, 0.3, noise(x * 0.06 + 40, y * 0.06) + (Math.abs(y - 72) - (T === 'garden' ? 33 : 48)) / (T === 'garden' ? 8 : 14)));
          else grass = 0;
          stone = Math.max(stone, road);
          grass *= 1 - stone;
          floor = z - 4.5;
          if (T === 'beach') z -= 3.4 * smooth(SHORE - 45, SHORE + 25, x + noise(y * 0.06, 2.2) * 12);
        } else {
          // Concrete and tarmac, with a groove the water already knows. The mud lying in it is another matter.
          stone = 1;
          z += rough * 0.06 - pool;
          if (T === 'gutter') z += Math.max(0, y - 34) * 0.045 - 1.5 * Math.exp(-Math.pow(d / 8.5, 4)) * smooth(40, 60, x);
          else z += wallHeight(d, x);
          floor = z;
          for (const t of this.trouble) if (t.kind === 'silt') {
            const lump = smooth(27, 17, Math.abs(x - t.x) + noise(x * 0.09, y * 0.09) * 7) * (T === 'gutter' ? smooth(58, 44, y + noise(x * 0.1, 5) * 6) : smooth(36, 33, Math.abs(y - 72)));
            const top = fall + (T === 'gutter' ? Math.max(0, y - 34) * 0.045 : 0) + 0.75 + rough;
            if (lump > 0.02 && top - z > 0) { z += (top - z) * lump; if (z - floor > 0.12) stone = 0; }
          }
        }
        z += (T === 'beach' ? 14 : 6) * smooth(712, 716, x) + 5 * smooth(4, 0, x);
        if (kerb) { z = fall + 3.8; stone = 1; floor = z; }
        if (T === 'garden') {
          const d = bedEdge(x, y);
          if (d < 0) { z = Math.max(z, fall + (d > -3 ? 3.1 : 2.6 + rough)); stone = 1; grass = 0; floor = z; }
        }
        if (this.goal) {
          const dd = Math.hypot(x - this.goal.x, y - this.goal.y);
          if (dd < this.goal.r) z -= 4 * smooth(this.goal.r, this.goal.r - 3, dd);
        }
        this.grass[i] = grass; this.stone[i] = stone;
        this.z[i] = this.z0[i] = z; this.floor[i] = floor;
        this.n2[i] = this.pipe ? N2_PIPE : this.paved ? (stone ? N2_STONE : N2_MUD) : stone > 0.3 && x < 590 ? N2_MUD * 3 : N2_MUD + (N2_STONE - N2_MUD) * stone;
      }
      this.drainCells = []; this.gullyCells = []; this.seaCells = [];
      this.seaLevel = SLOPE * (L - SHORE) + 1.7;
      for (let y = 0; y < W; y++) for (let x = 0; x < L; x++) {
        const i = y * L + x;
        if (this.goal && Math.hypot(x - this.goal.x, y - this.goal.y) < this.goal.r - 1) this.drainCells.push(i);
        if (this.gullies.some(g => Math.abs(x - g.x) < 5 && Math.abs(y - g.y) < 3)) this.gullyCells.push(i);
        if (!this.goal && x > SHORE + 8 && this.z[i] < this.seaLevel) this.seaCells.push(i);
      }

      // Sticks that float down the storm drain, slower than the leaf, and get in its way.
      if (T === 'tunnel') for (let k = 0; k < 3; k++) {
        const x = 170 + k * 130 + r() * 24;
        this.things.push({ kind: 'twig', floats: true, x, y: cy(x) + pick(-6, 6), r: 0.95, len: 11 + r() * 5, a: 1.57 + (r() - 0.5) * 1.4, tone: r(), vx: 0, vy: 0, spin: 0 });
      }

      const clear = (x, y, gap) => (T !== 'garden' || bedEdge(x, y) > gap + 1) && this.things.every(t => t.kind !== 'rock' || Math.hypot(t.x - x, t.y - y) > t.r + gap);
      for (const t of this.trouble) {
        if (t.kind === 'twigs') for (let k = 0; k < 5; k++)
          twig(t.x - 14 + r() * 28, cy(t.x) + (this.paved ? pick(-3, 14) : (k - 2) * 11 + r() * 6), 15 + r() * 9, 1.57 + (r() - 0.5) * 1.5);
        if (t.kind === 'pebbles') for (let k = 0; k < 17; k++) {
          const x = t.x - 20 + r() * 40, y = cy(t.x) + (r() * 2 - 1) * (34);
          if (clear(x, y, 3)) pebble(x, y, 1.4 + r() ** 2 * 3.8);
        }
      }
      for (let k = 0; k < (this.pipe ? 0 : this.paved ? 5 : 10); k++) {
        const x = 80 + r() * 480, y = cy(x) + (T === 'gutter' ? 1 : r() < 0.5 ? -1 : 1) * (15 + r() * 18);
        if (clear(x, y, 3) && Math.abs(y - 72) < 60) pebble(x, y, 1.2 + r() ** 2 * 4);
      }
      this.plants = [];
      // Tall shrubs at the back, a thick middle, and small things spilling over the timber. Drawn in that order reversed, so the front sits on top.
      if (T === 'garden') for (const [n, near, far, small, big, apart] of [[150, 14, 36, 6, 9.5, 0.55], [190, 6, 24, 4, 6.5, 0.5], [170, 1, 7, 2.4, 4.2, 0.55]]) {
        const row = [];
        for (let k = 0; k < n * 8 && row.length < n; k++) {
          const x = r() * 590 - 8, deep = pick(near, far), y = r() < 0.5 ? 36 - deep : 108 + deep, size = pick(small, big);
          if (bedEdge(x, y) < -Math.min(near, 5) && row.every(p => Math.hypot(p.x - x, p.y - y) > (p.r + size) * apart)) row.push({ x, y, r: size, a: r() * 6.28, look: r() * 15 | 0 });
        }
        this.plants.push(...row);
      }
      // Ladybirds wait beside the way through. Carve past them and the leaf picks them up.
      const spots = [[95, 130], [200, 225], [300, 330], [425, 480], [545, 575]];
      for (let i = spots.length; i-- > 1;) { const j = r() * (i + 1) | 0; [spots[i], spots[j]] = [spots[j], spots[i]]; }
      this.bugs = spots.slice(0, 3).map(([lo, hi]) => {
        let x, y, tries = 0;
        do {
          x = pick(lo, hi);
          y = cy(x) + (T === 'gutter' ? 1 : r() < 0.5 ? -1 : 1) * (this.paved ? pick(7, 11) : pick(9, 20));
        } while (++tries < 30 && !(clear(x, y, 4) && y > 22 && Math.abs(y - 72) < 52));
        return { x, y, a: r() * 6.28, state: 'waiting' };
      });
      if (this.pipe) { this.bugs = []; for (const b of this.barriers.filter(b => b.x === this.barriers[2].x || b.x === this.barriers[5].x)) this.hideBug(b); }
      this.stampThings();
    }

    // Rubble right across the drain with one sure way through, never down the middle.
    fillDrain() {
      const r = this.rand, pick = (lo, hi) => lo + r() * (hi - lo);
      for (let last = this.barriers[this.barriers.length - 1]; last.x < 560;) {
        const x = last.x + [72, 64, 58, 54][this.lap], room = [11.8, 10.6, 9.8, 9.2][this.lap];
        let gap;
        do gap = (r() < 0.5 ? -1 : 1) * pick(12, 23); while (Math.abs(gap - last.th * PIPE) < 14);
        for (let at = -32; at < 29;) {
          const rad = pick(3.8, 6), mid = at + rad;
          const middle = Math.abs(mid) < 7;
          if (Math.abs(mid - gap) > room + rad && (middle || r() < 0.65 + 0.1 * this.lap)) {
            const th = mid / PIPE;
            this.things.push({ kind: 'rock', look: 'stone', x: x + pick(-3, 3), y: 72 + mid, th, r: rad, a: r() * 6.28, tone: r(), seed: r() * 100 });
          }
          at += rad * 2;
        }
        this.barriers.push(last = { x, th: gap / PIPE });
      }
    }
    hideBug(b) { const [off, up] = around(b.th, b.x); this.bugs.push({ x: b.x, th: b.th, up, y: this.centre[Math.round(b.x)] + off, a: this.rand() * 6.28, state: 'waiting' }); }

    // Round again: everything ahead slides back one lap, unseen, and fresh rubble is laid beyond the bend.
    comeRound() {
      this.lap++; this.roll += LAP;
      for (const list of ['things', 'bugs', 'barriers']) { this[list] = this[list].filter(t => t.x > 372 && t.state !== 'aboard'); for (const t of this[list]) t.x -= LAP; }
      for (const a of [this.h, this.qx, this.qy, this.u, this.v]) for (let y = 0; y < W; y++) a.copyWithin(y * L + 171, y * L + 372, y * L + 620);
      const had = this.barriers.length;
      this.fillDrain();
      if (this.lap % 2) this.hideBug(this.barriers[had]);
      this.stampThings();
      for (const w of this.waves) w.x -= LAP;
      this.leaf.x -= LAP; this.events.push({ wrap: LAP });
    }

    // The pool stands brimming and the mud below is dry until release().
    resetWater() {
      this.h.fill(0); this.qx.fill(0); this.qy.fill(0); this.mud.fill(0);
      this.leaf = null;
      this.flowing = this.rushing = false;
      this.flowTime = 0;
      this.wet.fill(0);
      // Fill it to just above the average height of its lip, so it spills along the whole width.
      let sum = 0, n = 0;
      const mid = Math.round(this.centre[58]);
      for (let y = Math.max(18, mid - 20); y <= mid + 20; y++) { sum += this.b[y * L + 58]; n++; }
      const level = this.pipe ? this.b[mid * L + 58] + 1.9 : sum / n + 0.3;
      for (const i of this.seaCells) this.h[i] = Math.max(0, this.seaLevel - this.b[i]);
      this.running = []; // the drain runs before the leaf gets there, and side pipes all along keep it topped up
      if (this.pipe) for (let x = 58; x < L - 30; x++) for (let y = 30; y < 114; y++) {
        const i = y * L + x, d = 1.6 - (this.z[i] - this.b0(x));
        if (d <= 0) continue;
        this.h[i] = Math.min(d, 1.9); this.qx[i] = 20 * this.h[i] ** 1.667;
        this.running.push([i, this.h[i], this.qx[i]]);
      }
      for (let x = 3; x < 60; x++) for (let y = Math.max(17, Math.floor(this.centre[x] - 34)); y < this.centre[x] + 34; y++) {
        const i = y * L + x;
        if (this.b[i] < level) this.h[i] = level - this.b[i];
      }
    }

    b0(x) { return this.z[Math.round(this.centre[x]) * L + x]; } // the bottom of the bowl

    release() { this.flowing = true; } // over the lip: a wide, slow spill that soaks away before it gets far
    rush() { this.rushing = true; }    // someone has started digging

    ebbStart() { return 85; }

    inflow() { // Comes on with a rush, holds, then slowly gives out.
      if (!this.flowing) return 0;
      if (this.pipe) return 820 + 25 * this.riders; // every street in town drains into this
      if (!this.rushing) return 190;
      const t = this.flowTime;
      return (190 + 330 * smooth(0, 3, t)) * (1 - smooth(this.ebbStart(), this.ebbStart() + 60, t));
    }

    stampThings() {
      const o = this.o; o.fill(0);
      for (const t of this.things) {
        if (t.held || t.floats) continue;
        const reach = Math.ceil(t.r + (t.len || 0) / 2 + 1);
        const ca = Math.cos(t.a), sa = Math.sin(t.a);
        for (let y = Math.max(0, Math.floor(t.y - reach)); y <= Math.min(W - 1, t.y + reach); y++)
          for (let x = Math.max(0, Math.floor(t.x - reach)); x <= Math.min(L - 1, t.x + reach); x++) {
            let d, top;
            if (t.kind === 'rock') {
              d = Math.hypot(x - t.x, y - t.y);
              top = d < t.r ? 4 * smooth(t.r, t.r * 0.7, d) + 0.6 : 0;
            } else if (t.kind === 'pebble') {
              d = Math.hypot(x - t.x, y - t.y);
              top = Math.sqrt(Math.max(0, t.r * t.r - d * d)) * 1.2;
            } else {
              const s = clamp((x - t.x) * ca + (y - t.y) * sa, -t.len / 2, t.len / 2);
              d = Math.hypot(x - t.x - ca * s, y - t.y - sa * s);
              top = d < 1.3 ? 1.5 : 0;
            }
            const i = y * L + x;
            if (top > o[i]) o[i] = top;
          }
      }
      for (let i = 0; i < N; i++) this.b[i] = this.z[i] + o[i];
    }

    // List the wet cells plus a two-cell margin, so dry land costs nothing.
    // The outermost two cells are never listed, so neighbours always exist.
    findWet() {
      const { h, mark, active, qx, qy } = this;
      mark.fill(0);
      for (let y = 2; y < W - 2; y++) for (let x = 2, i = y * L + 2; x < L - 2; x++, i++) {
        if (h[i] <= 5e-4) continue;
        mark[i] = mark[i - 1] = mark[i + 1] = mark[i - 2] = mark[i + 2] = 1;
        mark[i - L] = mark[i + L] = mark[i - 2 * L] = mark[i + 2 * L] = 1;
        mark[i - L - 1] = mark[i - L + 1] = mark[i + L - 1] = mark[i + L + 1] = 1;
      }
      let n = 0;
      for (let i = 0; i < N; i++) {
        if (mark[i] && i >= L && i < N - L) active[n++] = i;
        else if (qx[i] !== 0 || qy[i] !== 0) qx[i] = qy[i] = 0;
      }
      this.count = n;
    }

    // Flow across the faces between each cell and its neighbour st further on.
    flux(q, st) {
      const { b, h, n2, active, count } = this;
      const gdt = G * DT, free = this.rushing && !this.pipe, thin = free ? 900 : 1, carry = 0.5;
      const pull = free ? 0.8 + 0.3 * (this.boost() - 1) : 0; // a clean-cut channel runs away downhill, a little more with every ladybird. Much more and it bursts its banks // a clean-cut channel runs away downhill, more so with every ladybird // a thin sheet runs freely over anything smooth, so the front does not creep like jelly
      for (let a = 0; a < count; a++) {
        const i = active[a], j = i + st, hi = h[i], hj = h[j];
        if (hi < 1e-3 && hj < 1e-3) { q[i] = 0; continue; }
        const bi = b[i], bj = b[j], si = bi + hi, sj = bj + hj;
        const hf = (si > sj ? si : sj) - (bi > bj ? bi : bj);
        if (hf < 2e-3) { q[i] = 0; continue; }
        let q0 = 0.84 * q[i] + 0.08 * (q[i - st] + q[j]);
        if (free && n2[i] < 1e-4) { // running out over dry ground, the front keeps the pace of the water behind it
          if (hj < 0.25 && q[i - st] > q0) q0 += (q[i - st] - q0) * carry;
          else if (hi < 0.25 && q[j] < q0) q0 += (q[j] - q0) * carry;
        }
        const f = (q0 - gdt * hf * (sj - si) * (n2[i] < 1e-4 ? 1 + pull * Math.min(1, 1.2 / hf) : 1)) / (1 + gdt * n2[i] * Math.abs(q[i]) * DRAG[Math.max(n2[i] < 1e-4 ? thin : 1, Math.min(8191, hf * 512 + 0.5)) | 0]);
        const cap = hf * 2 * Math.sqrt(G * hf);
        q[i] = f > cap ? cap : f < -cap ? -cap : f;
      }
    }

    waterStep() {
      const { b, h, qx, qy, H, sc, mud, active, count } = this;
      const src = this.inflow() * DT;
      const c0 = Math.round(this.centre[6]);
      for (let k = -5; k <= 5; k++) for (let x = 5; x < 8; x++) h[(c0 + k) * L + x] += src / 33;

      this.flux(qx, 1);
      this.flux(qy, L);
      // No cell may give away more water than it holds.
      for (let a = 0; a < count; a++) {
        const i = active[a], x = i % L;
        if (h[i] <= 0) { sc[i] = 0; continue; }
        let out = 0;
        if (qx[i] > 0) out += qx[i];
        if (qy[i] > 0) out += qy[i];
        if (x > 0 && qx[i - 1] < 0) out -= qx[i - 1];
        if (i >= L && qy[i - L] < 0) out -= qy[i - L];
        out *= DT;
        sc[i] = out > h[i] ? h[i] / out : 1;
        H[i] = mud[i] / Math.max(h[i], 0.02); // borrowed: mud concentration
      }
      for (let a = 0; a < count; a++) {
        const i = active[a];
        for (let dir = 0; dir < 2; dir++) {
          const q = dir ? qy : qx, f = q[i];
          if (f === 0) continue;
          const j = i + (dir ? L : 1), from = f > 0 ? i : j;
          q[i] = f * sc[from];
          const d = q[i] * DT, m = d * Math.min(1, H[from]);
          h[i] -= d; h[j] += d;
          mud[i] -= m; mud[j] += m;
        }
      }
      for (const [i, d, q] of this.running) if (this.o[i] === 0) { h[i] += (d - h[i]) * 0.03; qx[i] += (q - qx[i]) * 0.03; }
      for (const i of this.drainCells) { h[i] *= 0.7; mud[i] = 0; }
      for (const i of this.gullyCells) h[i] *= 0.965; // side gullies steal water. Wall them off with mud.
      if (this.seaCells.length) {
        const t = this.time;
        for (const i of this.seaCells) {
          const swell = 0.22 * Math.sin((i % L) * 0.16 + t * 1.5) + 0.1 * Math.sin((i % L) * 0.31 + t * 2.3 + ((i / L) | 0) * 0.07);
          h[i] += (Math.max(0, this.seaLevel + swell - b[i]) - h[i]) * 0.2;
          qx[i] *= 0.9; qy[i] *= 0.9;
        }
      }
    }

    // Once per frame: speeds, soaking in, erosion and settling.
    groundStep(dt) {
      const { z, z0, b, o, h, qx, qy, u, v, mud, wet, stone, grass, active, count } = this;
      for (let a = 0; a < count; a++) {
        const i = active[a];
        if (i < L || i >= N - L) continue;
        if (h[i] < 0.004) {
          if (h[i] < 0) h[i] = 0;
          u[i] = v[i] = 0;
          if (mud[i] !== 0) { z[i] += Math.max(0, mud[i]); b[i] = z[i] + o[i]; mud[i] = 0; }
          continue;
        }
        wet[i] = 1;
        h[i] = Math.max(0, h[i] - 0.012 * dt);
        const inv = 0.5 / Math.max(h[i], 0.2);
        u[i] = (qx[i - 1] + qx[i]) * inv;
        v[i] = (qy[i - L] + qy[i]) * inv;
        const sp = Math.sqrt(u[i] * u[i] + v[i] * v[i]);
        const soft = (1 - stone[i]) * (1 - 0.75 * grass[i]);
        let dz = 0;
        if (sp > 50 && o[i] === 0 && z[i] > z0[i] - 3) dz = -Math.min(0.02, 0.02 * (sp - 50) * dt * soft);
        if (sp < 12 && mud[i] > 0) dz += mud[i] * 0.35 * dt * (1 - sp / 12);
        if (dz !== 0) { z[i] += dz; mud[i] -= dz; b[i] = z[i] + o[i]; }
        if (mud[i] < 0) mud[i] = 0;
      }
    }

    slump() { // Steep mud slides until it can stand.
      const { z, b, o, stone } = this;
      for (let y = 1; y < W - 1; y++) for (let x = 1, i = y * L + 1; x < L - 1; x++, i++) {
        for (let dir = 0; dir < 2; dir++) {
          const j = i + (dir ? L : 1), d = z[i] - z[j];
          if ((d > 1.1 || d < -1.1) && stone[i] < 0.5 && stone[j] < 0.5) {
            const m = (d - Math.sign(d) * 1.1) * 0.2;
            z[i] -= m; z[j] += m; b[i] = z[i] + o[i]; b[j] = z[j] + o[j];
          }
        }
      }
    }

    step(dt) { // dt is a whole number of DT steps
      const steps = Math.max(1, Math.round(dt / DT));
      this.findWet();
      for (let k = 0; k < steps; k++) this.waterStep();
      this.groundStep(dt);
      this.frame = (this.frame || 0) + 1;
      if (this.frame % 4 === 0) this.slump();
      this.time += dt;
      if (this.rushing) this.flowTime += dt;
      if (this.waves.length) this.waveStep(dt);
      if (this.theme === 'tunnel') this.driftStep(dt);
      if (this.leaf && this.leaf.state === 'afloat' && !this.pipe && this.rushing) this.trickStep(dt);
      if (this.leaf) this.pipe && this.leaf.state === 'afloat' ? this.pipeStep(dt) : this.leafStep(dt);
    }

    sample(a, x, y) {
      x = clamp(x, 0, L - 1.001); y = clamp(y, 0, W - 1.001);
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * L + xi;
      return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + L] * (1 - fx) + a[i + L + 1] * fx) * fy;
    }

    // ---- things the kid can do ----

    brush(x, y, rad, fn) {
      for (let j = Math.max(1, Math.floor(y - rad)); j <= Math.min(W - 2, y + rad); j++)
        for (let i = Math.max(1, Math.floor(x - rad)); i <= Math.min(L - 2, x + rad); i++) {
          const d = Math.hypot(i - x, j - y);
          if (d < rad) fn(j * L + i, d);
        }
    }

    scrape(x, y) {
      const { z, z0, b, o, stone, grass, mud, h, n2, floor } = this;
      let dug = 0, rim = 0;
      this.brush(x, y, 5, (i, d) => {
        const soft = (1 - stone[i]) * (1 - 0.6 * grass[i]);
        const cut = Math.min(0.55 * (1 - (d / 5) ** 2) * soft, Math.max(0, z[i] - floor[i]));
        z[i] -= cut; b[i] = z[i] + o[i]; dug += cut;
        // Dig deep and you churn up sludge that drags on the water. A light touch runs fastest.
        n2[i] = (N2_MUD + (N2_SLICK - N2_MUD) * smooth(0.3, 1.2, z0[i] - z[i])) * (1 + SLUDGE * smooth(2.0, 3.6, z0[i] - z[i]));
        if (cut > 0.05) grass[i] *= 0.85;
        if (this.paved && stone[i] < 0.5 && z[i] - floor[i] < 0.08) { stone[i] = 1; n2[i] = N2_STONE; return; } // down to the concrete
        if (h[i] > 0.05) mud[i] += cut * 0.12;
      });
      this.brush(x, y, 8.2, (i, d) => { if (d > 5 && stone[i] < 0.5) rim += 1; });
      if (rim) this.brush(x, y, 8.2, (i, d) => {
        if (d > 5 && stone[i] < 0.5) { z[i] += dug * 0.7 / rim; b[i] = z[i] + o[i]; }
      });
      this.poke(x, y);
      return dug;
    }

    poke(x, y) {
      const f = this.leaf;
      if (!f || f.state !== 'afloat') return;
      const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy) || 0.01;
      const held = f.stuck > 0.6; // aground, a finger lifts it clear. Afloat, it is only a nudge: the water has to do the carrying
      if (d < f.type.r + (held ? 4 : 1) && this.time > (f.nudged || 0) + 0.4) {
        f.nudged = this.time;
        if (held) f.loose = 0.7;
        const shove = held ? 20 : 8;
        f.vx += dx / d * shove; f.vy += dy / d * shove;
        f.spin += (this.rand() - 0.5) * 1.5;
      }
    }

    fixedAt(i) { return !this.paved && this.stone[i] > 0.5; } // mud will not stick to bare rock

    pile(x, y) {
      const { z, z0, b, o, stone, mud, h, n2 } = this;
      this.brush(x, y, 4.2, (i, d) => {
        const add = Math.min((this.fixedAt(i) ? 0 : 0.3) * (1 - (d / 4.2) ** 2), Math.max(0, z0[i] + 5 - z[i]));
        z[i] += add; b[i] = z[i] + o[i];
        if (add > 0.05 && y > 16) { stone[i] *= 0.8; if (stone[i] < 0.5) n2[i] = N2_MUD; }
        if (h[i] > 0.05) mud[i] += add * 0.1;
      });
    }

    // ---- tricks, all of them a matter of timing ----
    // The next moment to act, and how many seconds away it is. In the drain: leap just before the rubble.
    cue() {
      const f = this.leaf;
      if (!f || f.state !== 'afloat' || f.hop > 0) return null;
      if (this.pipe) {
        if (f.th === undefined || !this.ready()) return null;
        const row = this.barriers.find(b => b.x > 80 && b.x - 10 > f.x);
        return row ? { kind: 'loop', t: (row.x - 10 - f.x) / f.vx - PERFECT } : null;
      }
      let best = null;
      for (const m of [...this.marks, ...this.breakers]) if (!m.done) {
        const t = this.away(m);
        if (t > -CLOSE && (!best || t < best.t)) best = { kind: m.kind, t, mark: m };
      }
      return best;
    }
    away(m) { const f = this.leaf; return (m.x - f.x) / (m.kind === 'wave' ? Math.max(f.vx, 0) + 22 : Math.max(f.vx, 14)); }
    grade(t) { t = Math.abs(t); return t < PERFECT ? 3 : t < GREAT ? 2 : t < CLOSE ? 1 : 0; }
    leap(cue) { // off the water, over and round, and away faster
      const f = this.leaf, grade = cue && cue.mark && !cue.mark.done && f && f.state === 'afloat' ? this.grade(cue.t) : 0;
      if (!grade) return 0;
      cue.mark.done = true;
      f.hop = 1; f.spins = grade === 3 ? 2 : 1; f.combo = grade > 1 ? (f.combo || 0) + 1 : 0;
      f.vx += 6 + 4 * grade; f.loose = 0.7;
      this.events.push({ trick: cue.kind, grade, combo: f.combo });
      return grade;
    }
    trickStep(dt) {
      const f = this.leaf;
      f.hop = Math.max(0, (f.hop || 0) - dt / 0.8);
      for (const m of this.marks) if (!m.done && this.away(m) < -CLOSE) { m.done = true; f.combo = 0; this.events.push('missed'); }
      if (this.theme !== 'beach') return;
      for (const b of this.breakers) {
        b.x -= 22 * dt; b.age += dt;
        if (!b.done && this.away(b) < -CLOSE) { // caught by it: a slap, a wetting, and a lift off whatever it was stuck on
          b.done = true; f.combo = 0; f.vx *= 0.4; f.soak += 0.09; f.loose = 0.3; this.events.push('slap');
        }
      }
      this.breakers = this.breakers.filter(b => b.x > f.x - 70 && b.x > 40);
      if (f.x > 85 && f.x < 570 && this.breakers.every(b => b.done) && (this.toBreaker -= dt) < 0) {
        this.breakers.push({ kind: 'wave', x: Math.min(f.x + 135, SHORE + 20), age: 0 }); this.toBreaker = 0.6;
      }
    }

    // power 0..1. Shoves the water, shoves the leaf, soaks the leaf.
    // Splash behind the leaf and a wave runs on from there, carrying it along.
    waveStep(dt) {
      const { h, qx, qy } = this, f = this.leaf;
      this.waves = this.waves.filter(w => (w.t += dt) < w.life);
      for (const w of this.waves) {
        const speed = 34 * (1 - 0.35 * w.t / w.life), fade = 1 - w.t / w.life;
        w.x += w.dx * speed * dt; w.y += w.dy * speed * dt;
        const wide = 7 + 5 * w.t;
        this.brush(w.x, w.y, wide, i => { // the water in the crest is dragged up to its pace
          const d = Math.min(h[i], 2.5); if (d < 0.05) return;
          const lag = speed * w.power - (qx[i] * w.dx + qy[i] * w.dy) / h[i];
          if (lag > 0) { qx[i] += w.dx * d * lag * 0.16; qy[i] += w.dy * d * lag * 0.16; }
        });
        if (f && f.state === 'afloat' && !w.spent) {
          const along = (f.x - w.x) * w.dx + (f.y - w.y) * w.dy, over = Math.abs((f.x - w.x) * w.dy - (f.y - w.y) * w.dx);
          if (along < 7 && along > -9 && over < wide) {
            const lag = speed * w.power * 0.95 - (f.vx * w.dx + f.vy * w.dy);
            if (lag > 0) { f.vx += w.dx * lag * 7 * dt; f.vy += w.dy * lag * 7 * dt; }
            f.loose = Math.max(f.loose || 0, 0.15 * fade + 0.05); // and it floats the leaf over the shallows
          }
        }
      }
    }
    splash(x, y, power) {
      const { h, qx, qy } = this;
      if (this.pipe) return this.surge(x, y);
      const depth = this.sample(h, x, y);
      const wetness = smooth(0.04, 0.28, depth); // even a thin sheet of water can be kicked along
      const rad = 7 + power * 9;
      if (wetness > 0) this.brush(x, y, rad, (i, d) => {
        const ix = i % L, iy = (i / L) | 0;
        const k = Math.sin(Math.PI * d / rad) * (14 + 34 * power) * Math.min(h[i], 2) * wetness / Math.max(d, 1);
        qx[i] += (ix - x) * k; qy[i] += (iy - y) * k;
      });
      for (const t of this.things) if (t.floats && !t.held) {
        const dx = t.x - x, dy = t.y - y, d = Math.hypot(dx, dy) || 0.01, near = 1 - smooth(3, rad + 4, d);
        t.vx += dx / d * near * 22 * (0.4 + power) * wetness; t.vy += dy / d * near * 22 * (0.4 + power) * wetness;
      }
      const f = this.leaf;
      if (f && f.state === 'afloat' && wetness > 0.2 && this.waves.length < 3) {
        // Mostly the way it was aimed, and always somewhat downstream.
        let dx = f.x - x, dy = f.y - y; const d = Math.hypot(dx, dy);
        if (d < 34 && d > 0.5 && dx > -4) {
          dx = dx / d + 0.35; dy /= d; const n = Math.hypot(dx, dy);
          this.waves.push({ x, y, dx: dx / n, dy: dy / n, power: 0.65 + 0.45 * power, t: 0, life: 1 + 0.5 * power });
        }
      }
      if (f && f.state === 'afloat' && wetness > 0) {
        const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy) || 0.01;
        const near = 1 - smooth(f.type.r * 0.5, rad + 5, d);
        const kick = near * (16 + 34 * power) * wetness;
        f.vx += dx / d * kick;
        f.vy += dy / d * kick;
        f.tvx += dx / d * near * (1 + power) * 2.5; f.tvy += dy / d * near * (1 + power) * 2.5;
        f.spin += (this.rand() - 0.5) * near * 5;
        // Too close is a soaking. The sweet spot is a hand's width behind.
        const direct = 1 - smooth(f.type.r, f.type.r + 6, d);
        f.soak += (near * 0.1 + direct * 0.3) * (0.35 + power) * f.type.soakRate * wetness;
      }
      return wetness;
    }

    // In the drain a splash behind the leaf is a burst of speed. In front, it only slows it down.
    surge(x, y) {
      const f = this.leaf;
      if (!f || f.state !== 'afloat' || f.th === undefined || this.time < (f.surged || 0) + 0.7) return 0;
      const d = Math.hypot(f.x - x, f.y - y);
      f.surged = this.time;
      if (x > f.x + 3) { if (d < 25) f.vx *= 0.8; return 1; }
      if (d < 50) {
        f.surge = 1.1; f.soak += d < f.type.r + 5 ? 0.16 : 0.05;
        this.waves.push({ x: Math.max(x, f.x - 14), y: f.y, dx: 1, dy: 0, power: 1, t: 0, life: 0.9 });
      }
      return 1;
    }

    grab(x, y, reach = 1.8) {
      let best = null, bd = reach;
      for (const t of this.things) {
        if (t.kind === 'rock') continue;
        let d;
        if (t.kind === 'pebble') d = Math.hypot(x - t.x, y - t.y) - t.r;
        else {
          const ca = Math.cos(t.a), sa = Math.sin(t.a);
          const s = clamp((x - t.x) * ca + (y - t.y) * sa, -t.len / 2, t.len / 2);
          d = Math.hypot(x - t.x - ca * s, y - t.y - sa * s) - t.r;
        }
        if (d < bd) { bd = d; best = t; }
      }
      if (best) { best.held = true; this.stampThings(); }
      return best;
    }

    putDown(t) {
      t.x = clamp(t.x, 2, L - 3); t.y = clamp(t.y, 2, W - 3);
      t.held = false;
      this.stampThings();
      if (t.kind === 'pebble' && this.sample(this.h, t.x, t.y) > 0.3) {
        this.splash(t.x, t.y, 0.1);
        return true;
      }
      return false;
    }

    // ---- the leaf ----

    dropLeaf(kind, x, y, soak = 0) {
      if (x > START_X || this.sample(this.h, x, y) < 0.3) return false;
      this.leaf = {
        kind, type: LEAVES[kind], x, y, vx: 0, vy: 0, a: this.rand() * 6.28, spin: 0, startX: x,
        tx: 0, ty: 0, tvx: 0, tvy: 0,
        soak, age: 0, state: 'afloat', stuck: 0, dry: 0, sink: 0, contact: 0,
      };
      return true;
    }

    wind() {
      const t = this.time;
      const gust = Math.max(0, Math.sin(t * 0.37) + Math.sin(t * 0.91 + 2) * 0.6 - 0.75);
      return { x: Math.cos(t * 0.11 + this.seed) * gust, y: Math.sin(t * 0.17 + this.seed) * gust };
    }

    driftStep(dt) {
      const { h, u, v } = this;
      for (const t of this.things) {
        if (!t.floats || t.held) continue;
        const wet = smooth(0.15, 0.6, this.sample(h, t.x, t.y)), ex = Math.cos(t.a) * t.len * 0.4, ey = Math.sin(t.a) * t.len * 0.4;
        const u1 = this.sample(u, t.x + ex, t.y + ey), v1 = this.sample(v, t.x + ex, t.y + ey), u2 = this.sample(u, t.x - ex, t.y - ey), v2 = this.sample(v, t.x - ex, t.y - ey);
        const k = 1 - Math.exp(-3 * dt);
        t.vx += ((u1 + u2) * 0.2 * wet - t.vx) * k; t.vy += ((v1 + v2) * 0.2 * wet - t.vy) * k; // well short of the water's own speed
        t.spin += ((ex * (v1 - v2) - ey * (u1 - u2)) / (t.len * t.len) * 0.8 * wet - t.spin) * k;
        t.a += t.spin * dt;
        const nx = t.x + t.vx * dt, ny = t.y + t.vy * dt;
        const blocked = this.things.some(o => o.kind === 'rock' && Math.hypot(o.x - nx, o.y - ny) < o.r + 3);
        if (!blocked) { t.x = nx; t.y = ny; } else { t.vx *= 0.5; t.vy *= 0.5; t.y += Math.sign(this.centre[t.x | 0] - t.y) * 2 * wet * dt; t.a += 0.5 * wet * dt; }
        if (this.goal && Math.hypot(t.x - this.goal.x, t.y - this.goal.y) < this.goal.r) t.gone = true;
      }
      if (this.things.some(t => t.gone)) this.things = this.things.filter(t => !t.gone);
    }

    // Every ladybird adds its weight, and weight runs downhill.
    boost() { return 1 + 1.1 * (1 - Math.exp(-this.riders / 6)); }

    // In the drain the leaf goes where the finger goes. steer: how far across to aim, or null to let it settle on the floor.
    // th is how far round it is: 0 on the floor, 1.3 at the lip, half a turn overhead.
    top() { return (29 + 3.5 * this.lap) * (1 + (this.boost() - 1) * 0.65); }
    ready() { const f = this.leaf; return !f.loop && !f.hurt && f.vx > this.top() * 0.85; }
    pipeStep(dt) {
      const f = this.leaf, { h, centre } = this;
      this.raced = (this.raced || 0) + this.top() * dt; // the water always runs at least as fast as what it carries
      const mid = x => { const i = clamp(x, 0, L - 2), k = i | 0; return centre[k] + (centre[k + 1] - centre[k]) * (i - k); };
      if (f.th === undefined) Object.assign(f, { th: onWall(f.y - mid(f.x), f.x), om: 0, up: 0, loop: 0, hurt: 0, combo: 0, hits: 0 });
      f.age += dt; f.hurt = Math.max(0, f.hurt - dt); f.surge = Math.max(0, (f.surge || 0) - dt);
      if (f.loop) { // over the top and down the other side
        f.om = f.loop * 5.6; f.th += f.om * dt;
        if (Math.abs(f.th) >= Math.PI * 2) {
          f.th = 0; f.om = f.loop * 1.5; f.loop = 0; f.vx *= 0.75; f.combo = f.grade > 1 ? f.combo + 1 : 0; // only good ones build a chain
          this.events.push({ trick: 'loop', grade: f.grade, combo: f.combo });
        }
      } else {
        const held = this.steer !== null && this.steer !== undefined, aim = held ? onWall(this.steer, f.x) : 0;
        f.om += held ? ((aim - f.th) * 90 - f.om * 17) * dt : (-f.th * 9 - f.om * 5) * dt;
        f.th += f.om * dt;
        if (Math.abs(f.th) > EDGE) { f.th = Math.sign(f.th) * EDGE; f.om = 0; } // no water, no leaf
        const top = this.top();
        f.vx += (top * (f.surge ? 1.5 : 1) * (1 - 0.12 * Math.abs(f.th)) - f.vx) * (1 - Math.exp(-(f.surge ? 4 : f.vx < top * 0.6 ? 1.6 : 0.5) * dt));
        if (held && Math.abs(this.steer) > 37 && Math.abs(f.th) > EDGE - 0.08 && f.th * this.steer > 0 && this.ready()) {
          const cue = this.cue();
          f.grade = Math.max(1, cue ? this.grade(cue.t) : 1); f.loop = Math.sign(f.th);
          this.events.push({ off: f.grade });
        }
      }
      f.x += f.vx * dt;
      if (f.x > 440 && this.lap < LAPS) this.comeRound();
      // Rubble. A knock soaks the leaf and costs its speed; then it is let through, so it never jams.
      if (!f.loop && !f.hurt) for (const t of this.things) {
        if (Math.abs(t.x - f.x) > 20) continue;
        let nx = t.x, ny = t.th === undefined ? onWall(t.y - mid(t.x), t.x) * PIPE : t.th * PIPE;
        const at = f.th * PIPE;
        if (t.kind === 'twig') {
          const ca = Math.cos(t.a), sa = Math.sin(t.a), s = clamp((f.x - nx) * ca + (at - ny) * sa, -t.len / 2, t.len / 2);
          nx += ca * s; ny += sa * s;
        }
        if (Math.hypot(f.x - nx, at - ny) > f.type.r * 0.72 + t.r) continue;
        const stick = t.kind === 'twig';
        f.vx *= stick ? 0.6 : 0.35; f.om += (at >= ny ? 1 : -1) * 2.5; f.hurt = 1.1; f.combo = 0; f.hits++;
        f.soak += (stick ? 0.09 : 0.23) * (f.type.soakRate > 0.9 ? 1.1 : 1);
        this.events.push('crash'); break;
      }
      const [off, high] = around(f.th, f.x);
      f.y = mid(f.x) + off; f.up = high;
      const go = Math.atan2(f.om * lean(f.th, f.x)[0], Math.max(f.vx, 4)) - f.a;
      f.a += Math.atan2(Math.sin(go), Math.cos(go)) * (1 - Math.exp(-9 * dt)) + (f.hurt > 0.4 ? 9 * dt : 0);
      f.x = clamp(f.x, 3, L - 4);
      f.vy = f.om * lean(f.th, f.x)[0]; f.tx = 0.1 * Math.sin(this.time * 4.1);
      f.ty = 0.55 * Math.sign(f.th) * Math.sign(Math.PI - Math.abs(f.th)) * smooth(0, 4, f.up);
      f.deep = this.sample(h, f.x, f.y); f.contact = f.stuck = 0;
      const steering = this.steer !== null && this.steer !== undefined; // nothing good comes of letting go
      if (steering) for (const bug of this.bugs) if (bug.state === 'waiting' && Math.abs(bug.x - f.x) < f.type.r + 4 && Math.hypot(bug.y - f.y, bug.up - f.up) < f.type.r + 6) this.board(bug);
      if (steering) f.soak = Math.max(0, f.soak - 0.012 * dt);
      if (f.x > this.goal.x - this.goal.r) f.state = 'drained';
      else if (f.soak >= 1) f.state = 'sunk';
      if (f.state !== 'afloat') this.events.push(f.state);
    }

    // A ladybird adds its weight and dries the leaf out by a third or so.
    board(bug) { const f = this.leaf; bug.state = 'aboard'; this.riders++; this.events.push(f.soak > 0.08 ? 'dried' : 'aboard'); f.soak = Math.max(0, f.soak - 0.35); }

    leafStep(dt) {
      const f = this.leaf, { h, u, v, b } = this;
      f.age += dt;
      if (f.state === 'sea') { f.x = Math.min(L - 8, f.x + 5 * dt); f.a += 0.15 * dt; f.tx = 0.15 * Math.sin(this.time * 1.5); f.ty = 0.12 * Math.sin(this.time * 1.1); return; }
      if (f.state !== 'afloat') {
        f.sink = Math.min(1, f.sink + dt * (f.state === 'drained' ? 0.95 : 0.6));
        if (f.state === 'drained') {
          // It swings into line with the bars, rolls up on its edge, then tips and slips down through a slot.
          const k = 1 - Math.exp(-9 * dt), line = Math.round(f.a / Math.PI) * Math.PI;
          f.x += (this.goal.x - 1 - f.x) * k * 0.7; f.y += (this.goal.y - f.y) * k; f.a += (line - f.a) * k;
          f.ty += (1.45 - f.ty) * k; f.tx += ((f.sink > 0.45 ? 0.9 : 0) - f.tx) * k;
          if (f.up) { f.up *= 1 - k; f.th *= 1 - k; }
        }
        return;
      }
      const R = f.type.r, draft = f.type.draft * (1 + 1.8 * clamp(f.soak, 0, 1));
      let ux = 0, uy = 0, torque = 0, contact = 0, gx = 0, gy = 0, deep = 0, lineX = 0, lineY = 0;
      for (let k = 0; k < 7; k++) {
        // Leaves are longer than they are wide, so one can turn and slip through a gap.
        const an = k * Math.PI / 3, rr = k === 6 ? 0 : R * 0.85;
        const along = Math.cos(an) * rr, over = Math.sin(an) * rr * f.type.width;
        const ox = Math.cos(f.a) * along - Math.sin(f.a) * over, oy = Math.sin(f.a) * along + Math.cos(f.a) * over;
        const px = f.x + ox, py = f.y + oy;
        const d = this.sample(h, px, py), su = this.sample(u, px, py), sv = this.sample(v, px, py);
        ux += su / 7; uy += sv / 7; deep += d / 7;
        lineX += ox * Math.min(d, 2.5); lineY += oy * Math.min(d, 2.5);
        torque += (ox * (sv - f.vy) - oy * (su - f.vx)) / (R * R) / 6;
        const c = 1 - smooth(draft * 0.5, draft * 1.3, d);
        contact += c / 7;
        if (c > 0) { // ground pushes back towards deeper water
          gx -= c * (this.sample(b, px + 1, py) - this.sample(b, px - 1, py)) / 14;
          gy -= c * (this.sample(b, px, py + 1) - this.sample(b, px, py - 1)) / 14;
        }
      }
      f.contact = contact; f.deep = deep;
      if (f.loose > 0) { f.loose -= dt; contact *= 0.15; } // just been lifted off
      // Weight tells in a proper current, not in the eddies of a pool. It also ploughs through shallows and keeps to the deep line.
      const heavy = this.boost(), weight = 1 + (heavy - 1) * smooth(6, 16, Math.hypot(ux, uy));
      ux *= weight; uy *= weight;
      const wind = this.wind(), grip = 1 - Math.exp(-5 * (1 - contact * 0.7) * dt);
      f.vx += (ux - f.vx) * grip + (wind.x * 16 * f.type.sail * (1 - f.soak) + gx * 55) * dt;
      f.vy += (uy - f.vy) * grip + (wind.y * 16 * f.type.sail * (1 - f.soak) + gy * 55) * dt;
      f.vx += (lineX * 6 * heavy + (heavy - 1) * 9 * (1 - contact)) * dt; f.vy += lineY * 6 * heavy * dt; // holds to the deep line rather than riding up the banks
      const drag = Math.exp(-13 * contact * contact / (heavy * heavy) * dt);
      f.vx *= drag; f.vy *= drag;
      if (contact > 0.55 && Math.hypot(f.vx, f.vy) < 1.2) f.vx = f.vy = 0;
      // Leaning is a spring: the water shoves the hull, the leaf rocks and rights itself.
      const e = 3, sx = this.sample(h, f.x + e, f.y) + this.sample(b, f.x + e, f.y) - this.sample(h, f.x - e, f.y) - this.sample(b, f.x - e, f.y);
      const sy = this.sample(h, f.x, f.y + e) + this.sample(b, f.x, f.y + e) - this.sample(h, f.x, f.y - e) - this.sample(b, f.x, f.y - e);
      const bob = 0.5 * Math.min(1, Math.hypot(ux, uy) / 12) * (1 - contact);
      const goalX = clamp(sx / (2 * e) + (ux - f.vx) * 0.03 + bob * 0.2 * Math.sin(this.time * 4.1), -0.7, 0.7);
      const goalY = clamp(sy / (2 * e) + (uy - f.vy) * 0.03 + bob * 0.2 * Math.sin(this.time * 3.3 + 1), -0.7, 0.7);
      f.tvx += ((goalX - f.tx) * 60 - f.tvx * 5) * dt; f.tvy += ((goalY - f.ty) * 60 - f.tvy * 5) * dt;
      f.tx = clamp(f.tx + f.tvx * dt, -0.8, 0.8); f.ty = clamp(f.ty + f.tvy * dt, -0.8, 0.8);
      // Caught on something, it swings to point along the current.
      if (contact > 0.1) f.spin += contact * Math.min(1, Math.hypot(ux, uy) / 3) * Math.sin(2 * (Math.atan2(uy, ux) - f.a)) * 14 * dt;
      f.spin += (torque * 1.6 - f.spin * (0.9 + contact * 5)) * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.a += f.spin * dt;

      for (const t of this.things) {
        if (t.held) continue;
        let nx = t.x, ny = t.y;
        if (t.kind === 'twig') {
          const ca = Math.cos(t.a), sa = Math.sin(t.a);
          const s = clamp((f.x - t.x) * ca + (f.y - t.y) * sa, -t.len / 2, t.len / 2);
          nx += ca * s; ny += sa * s;
        } else if (t.kind === 'pebble' && this.sample(h, t.x, t.y) > 0.9) continue; // well under water
        const dx = f.x - nx, dy = f.y - ny, d = Math.hypot(dx, dy) || 0.01, over = R * 0.8 + t.r - d;
        if (over > 0) {
          f.x += dx / d * over; f.y += dy / d * over;
          if (t.floats) { t.vx -= dx / d * over * 1.5; t.vy -= dy / d * over * 1.5; }
          const vn = (f.vx * dx + f.vy * dy) / d;
          if (vn < 0) {
            f.vx -= dx / d * vn * 1.15; f.vy -= dy / d * vn * 1.15;
            f.spin += (f.vx * dy - f.vy * dx) / d * 0.06;
          }
        }
      }
      f.x = clamp(f.x, 3, L - 4); f.y = clamp(f.y, 3, W - 4);

      for (const bug of this.bugs) if (bug.state === 'waiting' && Math.hypot(bug.x - f.x, bug.y - f.y) < R + 4.2) {
        this.board(bug);
      }

      f.soak = Math.max(0, f.soak - 0.012 * dt);
      const moving = Math.hypot(f.vx, f.vy) > 1.5;
      f.stuck = moving ? 0 : f.stuck + dt;
      const flow = this.inflow();
      f.dry = this.flowTime > this.ebbStart() && ((flow < 1 && !moving) || (flow < 30 && deep < 0.15)) ? f.dry + dt : 0;
      if (this.goal ? Math.hypot(f.x - this.goal.x, f.y - this.goal.y) < this.goal.r : f.x > SHORE + 10) f.state = this.goal ? 'drained' : 'sea';
      else if (f.soak >= 1) f.state = 'sunk';
      else if (f.dry > 4) f.state = 'stranded';
      if (f.state !== 'afloat') this.events.push(f.state);
    }
  }

  const api = { World, STAGES, L, W, N, DT, START_X, PIPE, around, bedEdge, LEAVES, SLOPE, clamp, smooth };
  if (typeof module !== 'undefined') module.exports = api; else root.LC = api;
})(typeof window !== 'undefined' ? window : globalThis);
