// Run with: node sim.test.js [seed:stage or seed:stage:part ...]   (all independent, so they can run side by side)
// Plays each stage without graphics, with kids of different skill.
const { World, L, N, around } = require('./public/sim.js');
let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok    ' : 'FAIL  ') + msg); if (!ok) failed++; };
const healthy = w => { for (let i = 0; i < N; i++) if (!Number.isFinite(w.h[i] + w.z[i] + w.u[i]) || w.h[i] < -0.01 || w.h[i] > 15) return false; return true; };

// passes: strokes along the path (0 carves nothing). The kid stays about 90 cells ahead of the leaf.
function play(seed, stage, passes, straight = false, kind = 'curled', riders = 0) {
  const w = new World(seed, stage); w.riders = riders;
  const way = straight ? w.centre.map((y, x) => x < 72 || x > 600 ? y : w.centre[72] + (w.centre[618] - w.centre[72]) * (x - 72) / 546) : w.centre; // straight: the lazy line, clearing whatever can be cleared
  if (passes) for (const t of w.things) if (t.kind !== 'rock' && Math.abs(t.y - way[Math.round(t.x)]) < 9 + (t.len || 0) / 2) { t.held = true; w.stampThings(); t.y = 122; w.putDown(t); }
  w.release();
  for (let k = 0; k < 600; k++) w.step(1 / 60); // ten seconds of looking at it first
  const spill = [0, 0]; // how wide it is at x=75, and how far down it has got
  for (let y = 0; y < 144; y++) if (w.h[y * L + 75] > 0.03) spill[0]++;
  for (let x = 60; x < 600; x++) for (let y = 20; y < 124; y++) if (w.h[y * L + x] > 0.03) { spill[1] = x; break; }
  const speed = w.h.reduce((a, h, i) => { const x = i % L; if (x > 62 && x < 90 && h > 0.05) { a[0] += Math.hypot(w.u[i], w.v[i]); a[1]++; } return a; }, [0, 0]);
  w.rush();
  let cut = 12, nudge = 0;
  const speeds = [];
  const front = () => { for (let x = 610; x > 5; x -= 5) if (w.h[Math.round(way[x]) * L + x] > 0.05) return x; return 5; };
  while (w.flowTime < 110) { // the rain is all but over by then
    w.step(1 / 60);
    if (!w.leaf && w.h[Math.round(way[20]) * L + 20] > 0.6) w.dropLeaf(kind, 20, way[20]);
    const goal = Math.min(608, (w.leaf ? w.leaf.x : 20) + 90);
    for (let k = 0; passes && k < 2 && cut < goal; k++, cut += 1.6) {
      const ridge = w.trouble.some(t => (t.kind === 'ridge' || t.kind === 'turf' || t.kind === 'silt') && Math.abs(t.x - cut) < 32);
      for (let n = 0; n < passes * (ridge ? 2 : 1); n++) w.scrape(cut, way[Math.round(cut)]);
    }
    const f = w.leaf;
    if (f) speeds.push(Math.hypot(f.vx, f.vy));
    if (passes && f && f.stuck > 2 && w.flowTime > nudge) {
      nudge = w.flowTime + 1;
      const x = Math.min(L - 5, Math.round(f.x) + 8), dy = (way[x] - f.y) / 8, d = Math.hypot(1, dy);
      w.poke(f.x - 3 / d, f.y - dy / d * 3);
      if (f.stuck > 4 && f.x < 600) for (let k = 3; k < 18; k += 1.6) w.scrape(f.x + k, way[Math.round(f.x + k)]); // still stuck, so dig
    }
    // Drifted off into a pond: splash it back towards the channel.
    if (passes && f && f.state === 'afloat' && w.flowTime > (w.lastSplash || 0) + 2 && Math.hypot(f.vx, f.vy) < 4) {
      const x = Math.min(L - 5, Math.round(f.x) + 10), dy = way[x] - f.y;
      if (Math.abs(dy) > 9 && f.soak < 0.5) { const d = Math.hypot(10, dy); w.splash(f.x - 10 / d * 11, f.y - dy / d * 11, 0.5); w.lastSplash = w.flowTime; }
    }
    if (f && f.state !== 'afloat') break;
  }
  const f = w.leaf;
  speeds.sort((a, b) => a - b);
  return { w, fast: speeds[speeds.length * 0.9 | 0], spill, pace: speed[0] / speed[1], state: f ? f.state : 'no leaf', x: f ? Math.round(f.x) : 0, t: w.flowTime, front: front(), text: `${f ? f.state + ' x=' + Math.round(f.x) : 'no leaf'} after ${w.flowTime.toFixed(0)}s` };
}

// Shoving the leaf with the stick must not replace the water.
{
  const w = new World(7, 1); w.release(); w.rush(); w.dropLeaf('curled', 40, w.centre[40]);
  for (let k = 0; k < 1200; k++) { w.step(1 / 60); w.poke(w.leaf.x - 3, w.leaf.y); }
  check(w.leaf.x < 200, `20s of nothing but shoving gets it to x=${Math.round(w.leaf.x)}`);
}

// Tricks: a tap on the beat scores, a sloppy one starts the chain over, and none can be had twice.
{
  const w = new World(7, 3), near = t => ({ kind: 'wheel', t, mark: w.marks.find(m => !m.done) });
  check(w.marks.map(m => m.kind).join() === 'wheel,grate,wheel,grate,wheel', 'five places to spin off in the gutter');
  w.dropLeaf('curled', 40, w.centre[40]) || (w.leaf = Object.assign({}, { state: 'afloat', x: 40, y: 27, vx: 0, vy: 0 }));
  const one = near(0.05), got = [w.leap(one), w.leap(one), w.leap(near(-0.2)), w.leap(near(0.5)), w.leap(near(0.9))];
  check(got.join() === '3,0,2,1,0', 'graded by timing, once each: ' + got.join());
  check(w.events.filter(e => e.trick).map(e => e.combo).join() === '1,2,0', 'a sloppy one ends the chain');
}

// The storm drain. hands: 0 lets go, 1 steers for the gaps, 2 steers and loops whenever it can.
function ride(seed, riders, hands, slow = 0) {
  const w = new World(seed, 4); w.riders = riders; w.release();
  const got = { dry: 0, loop: 0, crash: 0, aboard: 0 }, seen = [];
  for (let k = 0; k < 90 * 60; k++) {
    w.step(1 / 60);
    if (!w.leaf) { if (w.h[Math.round(w.centre[20]) * L + 20] > 0.6) w.dropLeaf('curled', 20, w.centre[20]); continue; }
    const f = w.leaf;
    for (const e of w.events.splice(0)) { const k = e.trick || (e === 'dried' ? 'aboard' : e); got[k] = (got[k] || 0) + 1; }
    if (f.state !== 'afloat') break;
    if (f.th !== undefined && !f.loop && !f.hurt && f.x > 80 && w.sample(w.h, f.x, f.y) < 0.35) got.dry++;
    const next = w.barriers.find(b => b.x > f.x - 11), off = !next ? 0 : hands === 2 && f.th !== undefined && w.ready() ? Math.sign(next.th) * 40 : around(next.th, f.x)[0];
    seen.push(off); // a real thumb is a beat behind the eye
    w.steer = hands ? seen[Math.max(0, seen.length - 1 - slow)] : null;
  }
  return { w, got, t: w.leaf.age, state: w.leaf.state, x: Math.round(w.leaf.x + w.roll) };
}

const jobs = process.argv.slice(2).map(a => a.split(':').map(Number));
for (const [seed, stage = 1, only = 0] of jobs.length ? jobs : [1, 2, 3, 4, 5].map(s => [7, s])) {
  const fresh = new World(seed, stage), label = `seed ${seed}, ${fresh.theme}`, home = r => r.state === 'drained' || r.state === 'sea';
  const good = stage === 4 || only === 2 ? { t: 0, state: 'drained' } : play(seed, stage, 1);
  if (stage === 4) {
    const tell = r => `${r.state} at ${r.x} in ${r.t.toFixed(0)}s, ${r.got.loop} loops, ${r.got.crash} knocks, ${r.got.aboard} ladybirds, ${(r.got.dry / 60).toFixed(1)}s out of water`;
    if (only !== 2) {
      const idle = ride(seed, 0, 0), good = ride(seed, 0, 1, 24);
      check(idle.state === 'sunk', `${label}, hands off: ${tell(idle)}`);
      check(good.state === 'drained' && !good.got.loop && good.got.dry < 30 && healthy(good.w), `steering, 0.4 seconds behind: ${tell(good)}`);
    }
    if (only !== 1) {
      const heavy = ride(seed, 9, 1, 16), loops = ride(seed, 3, 2, 14);
      check(heavy.state === 'drained' && heavy.t < 40, `${label}, nine ladybirds: ${tell(heavy)}`);
      check(loops.state === 'drained' && loops.got.loop > 2, `looping: ${tell(loops)}`);
      const w = loops.w, f = w.leaf; f.soak = 0.6; w.board({}); w.board({});
      check(f.soak === 0, 'two ladybirds dry out a soaked leaf');
    }
    continue;
  }
  if (only === 2) {
    const line = play(seed, stage, 1, true);
    check(!home(line) || line.t > 60, `${label}, straight down: ${line.text}`);
    continue;
  }
  if (stage !== 4) check(home(good) && healthy(good.w), `${label}, along the route: ${good.text}, rushes at ${good.fast.toFixed(0)} (${fresh.trouble.map(t => t.kind).join(', ')})`);
  if (only === 3) { // the weight of ladybirds
    const heavy = play(seed, stage, 1, false, 'curled', 6);
    check(home(heavy) && heavy.t < good.t, `six ladybirds: ${heavy.text} against ${good.t.toFixed(1)}s, rushes at ${heavy.fast.toFixed(0)}`);
    continue;
  }
  if (only === 1) continue; // seed:stage:1 checks the route alone, :2 the lazy ways alone, :3 the weight of ladybirds
  const lazy = play(seed, stage, 0);
  check(!home(lazy) || (fresh.paved && lazy.t > good.t + 5), `${label}, doing nothing: ${lazy.text}`);
  if (fresh.paved) continue;
  check(lazy.spill[0] > 30 && lazy.pace < 8, `spills wide and slow: ${lazy.spill[0]} across, speed ${lazy.pace.toFixed(1)}`);
  const line = play(seed, stage, 1, true);
  check(!home(line) || line.t > good.t + 5, `${label}, straight down: ${line.text}`);
}
process.exit(failed ? 1 : 0);
