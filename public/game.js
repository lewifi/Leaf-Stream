// Leaf Stream: the kid's hands, the camera, the sound, and everything drawn on top of the water.
(function () {
  'use strict';
  const { World, Renderer, Leaf3D, STAGES, SLOPE, REF, L, W, START_X, PIPE, clamp, smooth } = LC;
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const land = $('#land'), top = $('#top'), ctx = top.getContext('2d'), say = $('#say');

  let renderer;
  try { renderer = new Renderer(land); } catch (e) { say.textContent = e.message; throw e; }

  const params = new URLSearchParams(location.search);
  // One journey, five short stages, garden to sea. It picks up at the stage you left, so it fits in a bus ride.
  const saved = () => { try { const s = JSON.parse(localStorage.getItem('leafcreek.journey')); return s && STAGES[s.stage - 1] ? s : null; } catch { return null; } };
  const fresh = () => ({ seed: (Math.random() * 1e6) | 0, stage: 1, bugs: 0, time: 0, points: 0, from: 0 });
  let trip = params.has('seed') || params.has('stage') ? Object.assign(fresh(), { seed: Number(params.get('seed')) || 1, stage: clamp(Number(params.get('stage')) || 1, 1, STAGES.length), skipped: Number(params.get('stage')) > 1 }) : saved() || fresh();
  if (trip.from === undefined) trip.from = trip.time; // when this stage began, on the whole run's clock
  let world = new World(trip.seed, trip.stage);
  let tool = 'stick', leafKind = 'curled';
  const leaf3d = new Leaf3D();
  const run = { bugs: trip.bugs, points: trip.points || 0, tricks: 0, perfect: 0, pace: 1, over: false, moving: 0, time: trip.time, stageTime: 0, carry: null, asked: false };
  const here = () => STAGES[trip.stage - 1];
  function keep() { try { localStorage.setItem('leafcreek.journey', JSON.stringify(trip)); } catch { /* private mode */ } }
  const clock = t => { const d = Math.floor(t * 10); return Math.floor(d / 600) + ':' + String(Math.floor(d / 10) % 60).padStart(2, '0') + '.' + d % 10; };
  // Saved under the old name, leafcreek, so nobody loses their place or their three letters.
  const store = { get: k => { try { return Number(localStorage.getItem('leafcreek.' + k)) || 0; } catch { return 0; } }, set: (k, v) => { try { localStorage.setItem('leafcreek.' + k, v); } catch { /* private mode */ } } };
  const view = { x: 60, y: W / 2, scale: 5, portrait: false, m: [1, 0, 0, 1], inv: [1, 0, 0, 1], lift: 0, w: 1, h: 1, look: 0, lookHold: 0, quality: 1 };
  const mouse = { x: 0, y: 0, wx: 0, wy: 0, inside: false, down: false, mode: null, lx: 0, ly: 0, charge: 0, thing: null, touch: false, id: null, sx: 0, sy: 0, gx: 0, gy: 0 };
  const keys = {};
  world.riders = trip.bugs;
  const drops = [], rings = [], motes = [], pops = [], trail = [];
  const told = {};

  function resize() {
    view.w = innerWidth; view.h = innerHeight;
    view.portrait = view.h > view.w;
    // Big screens see bank to bank. Phones come in closer, so a leaf stays bigger than a fingertip.
    const across = view.portrait ? view.w : view.h;
    view.scale = across / clamp(across / 5.5, world.theme === 'garden' ? 116 : 88, W - 14); // the garden is worth stepping back for
    // How the land lies on the screen: where a step along the stream goes, then a step across it.
    const iso = world.theme === 'gutter';
    view.m = iso ? (view.portrait ? [-0.42, 0.8, 0.84, 0.4] : [0.86, 0.34, -0.6, 0.64]) : view.portrait ? [0, 1, 1, 0] : [1, 0, 0, 1];
    view.lift = iso ? 1.5 : 0;
    const [a, b, c, d] = view.m, det = a * d - b * c;
    view.inv = [d / det, -b / det, -c / det, a / det];
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const gd = Math.min(dpr, Math.sqrt(9e5 / (view.w * view.h))) * view.quality; // the land is soft anyway, so save the pixels
    top.width = Math.round(view.w * dpr); top.height = Math.round(view.h * dpr);
    land.width = Math.round(view.w * gd); land.height = Math.round(view.h * gd);
  }
  addEventListener('resize', resize); resize();

  function toWorld(px, py) {
    const a = (px - view.w / 2) / view.scale, b = (py - view.h / 2) / view.scale, [ia, ib, ic, id] = view.inv;
    const at = z => [view.x + ia * a + ic * (b + z * view.lift), view.y + ib * a + id * (b + z * view.lift)];
    if (view.lift) for (let z = 6; z > -2; z -= 0.4) { const p = at(z); if (height(p[0], p[1]) >= z) return p; }
    return at(0);
  }
  // How high the surface stands above the flat map, and drawing something at that height.
  const height = (x, y) => world.sample(world.z, x, y) + world.sample(world.h, x, y) - SLOPE * (L - x) - REF;
  function on(x, y, draw, up = 0) {
    if (!view.lift) return draw();
    const k = -(height(x, y) + up) * view.lift;
    ctx.save(); ctx.translate(view.inv[2] * k, view.inv[3] * k); draw(); ctx.restore();
  }
  function useWorldSpace() {
    const s = view.scale * top.width / view.w, cx = top.width / 2, cy = top.height / 2;
    const [a, b, c, d] = view.m;
    ctx.setTransform(a * s, b * s, c * s, d * s, cx - (a * view.x + c * view.y) * s, cy - (b * view.x + d * view.y) * s);
  }

  // ---- words, kept few ----
  let sayTimer = 0;
  function tell(text, secs) { say.textContent = text; say.style.opacity = 1; sayTimer = secs || 7; }
  function tellOnce(key, text, secs) { if (!told[key]) { told[key] = 1; tell(text, secs); } }

  function setTool(t) {
    tool = t;
    $$('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  }
  function setLeaf(k) {
    leafKind = k;
    $$('[data-leaf]').forEach(b => b.setAttribute('aria-pressed', b.dataset.leaf === k));
  }
  function showBar() {
    const choosing = !world.leaf && !run.moving && !run.carry;
    $$('[data-leaf]').forEach(b => b.hidden = !choosing);
    $$('[data-tool]').forEach(b => b.hidden = choosing || world.pipe); // nothing to dig in the drain, only water to push
    $('#again').hidden = choosing && !world.flowing;
  }
  function choose() { tell(trip.stage === 1 ? 'The water is spilling everywhere. Set your leaf on the pool, then dig it a way down.' : here().name + '. ' + advice[here().key] + ' Set your leaf on the pool.', 600); }
  const advice = {
    garden: '',
    verge: 'Rock will not budge, so find the gaps.',
    gutter: 'Clear the silt, go round the wheels, and wall off the side drains with mud.',
    tunnel: 'Steer it through the gaps in the rubble.',
    beach: 'Last stretch. Carve it a way to the sea.',
  };
  addEventListener('pagehide', () => { if (!run.over && !run.moving && !(world.leaf && world.leaf.state === 'sea')) { trip.time = run.time; keep(); } });
  function enter() { // the ground as it was before anyone dug
    run.pace = 1;
    world = new World(trip.seed, trip.stage);
    world.riders = trip.bugs;
    trail.length = pops.length = 0;
    if (world.pipe) setTool('stick');
    Object.assign(run, { bugs: trip.bugs, points: trip.points || 0, tricks: 0, perfect: 0, over: false, moving: 0, stageTime: 0, carry: null, asked: false });
    resize();
  }
  function begin(anew) {
    // A new leaf tries this stage again, on fresh mud. A new stream starts over in the garden.
    if (anew) { trip = fresh(); run.time = 0; }
    else if (world.leaf && world.leaf.state === 'sea') { trip = Object.assign(fresh(), { seed: trip.seed }); run.time = 0; }
    keep(); enter();
    world.release();
    mouse.thing = null; mouse.mode = null; mouse.down = false;
    veil.classList.remove('on');
    lookAtStart(); showBar(); choose();
  }
  function lookAtStart() { view.x = 60; view.look = 0; view.y = world.centre[25]; }
  function beat(key, took) { // keep the quickest, and say how it went
    const before = store.get(key), quickest = !before || took < before;
    if (quickest) store.set(key, took.toFixed(2));
    return quickest ? (before ? 'Your fastest yet!' : 'Now beat it') : 'Best ' + clock(before);
  }
  const veil = $('#veil');
  // Time is points: so many for every second inside the target. Leaves lost on the way have used up some of it.
  const TARGET = { garden: 40, verge: 40, gutter: 45, tunnel: 35, beach: 40 }, A_SECOND = 20;
  const quick = () => Math.max(0, Math.floor(TARGET[here().key] - (run.time - trip.from))) * A_SECOND;
  const tricks = () => run.tricks ? `${run.tricks} trick${run.tricks > 1 ? 's' : ''}${run.perfect ? ', ' + run.perfect + ' perfect' : ''}` : '';
  // Down it goes: the same leaf, a little drier, comes out at the next stage.
  function nextStage() {
    const speed = quick(); run.points += speed;
    const old = world.leaf, note = beat('best.' + here().key + (here().key === 'tunnel' ? '.4' : ''), run.stageTime);
    $('#where').textContent = `${here().name} in ${clock(run.stageTime)}\n${note}${tricks() ? '\n' + tricks() : ''}${speed ? '\n+' + speed.toLocaleString('en-GB') + ' for speed' : ''}\n${run.points.toLocaleString('en-GB')} points\n\nNext: ${STAGES[trip.stage].name.toLowerCase()}`;
    run.moving = 1;
    world.leaf = null;
    showBar();
    trip = { seed: trip.seed, stage: trip.stage + 1, bugs: run.bugs, points: run.points, time: run.time, from: run.time, skipped: trip.skipped };
    keep();
    veil.classList.add('on');
    setTimeout(() => {
      if (run.moving !== 1) return;
      if (mouse.thing) { mouse.thing = null; mouse.mode = null; }
      enter(); lookAtStart(); world.release();
      run.carry = { kind: old.kind, soak: old.soak * 0.4 }; // comes out onto the pool
      run.moving = 0;
      showBar();
      tell(advice[here().key], 8);
      veil.classList.remove('on');
    }, 2300);
  }
  function atSea(f) {
    const speed = quick(); run.points += speed;
    run.over = true; plop(0.2); buzz([20, 60, 20, 60, 40]); ring(f.x, f.y, 14);
    beat('best.' + here().key + (here().key === 'tunnel' ? '.4' : ''), run.stageTime);
    const note = trip.skipped ? '' : beat('best.sea', run.time), top = store.get('best.points');
    if (!trip.skipped && run.points > top) store.set('best.points', run.points);
    const tally = `${run.points.toLocaleString('en-GB')} points${trip.skipped || !top ? '' : run.points > top ? ', your most yet' : ', best ' + top.toLocaleString('en-GB')}.`;
    tell(`Out to sea! Garden to ocean in ${clock(run.time)}${run.bugs ? ', with ' + count(run.bugs) : ''}. ${note ? note + '. ' : ''}${speed ? '+' + speed.toLocaleString('en-GB') + ' for speed. ' : ''}${tally}`.replace('!.', '!'), 600);
    if (!trip.skipped) { const done = { points: run.points, time: run.time }; setTimeout(() => LC.scores.finish(done), 1600); }
    trip = Object.assign({}, trip, { done: true });
    try { localStorage.removeItem('leafcreek.journey'); } catch { /* private mode */ }
  }
  $$('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  $$('[data-leaf]').forEach(b => b.onclick = () => setLeaf(b.dataset.leaf));
  $('#again').onclick = () => begin(false);
  $('#fresh').onclick = () => begin(true);

  // ---- sound ----
  let audio = null, muted = store.get('muted') === 1, tune = null;
  // The tune comes down after the first touch, so it never holds up the game. Phones only let it start under a finger,
  // so if it arrives too late for this touch, the next one starts it.
  function music() {
    if (muted || !audio) return;
    if (tune) { if (tune.el && tune.el.paused) tune.el.play().catch(() => {}); return; }
    tune = {};
    fetch('music.m4a').then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => {
      const el = tune.el = new Audio(URL.createObjectURL(b)), g = audio.ac.createGain();
      el.loop = true; g.gain.value = 0; g.gain.setTargetAtTime(0.32, audio.ac.currentTime + 0.1, 0.8);
      audio.ac.createMediaElementSource(el).connect(g).connect(audio.master);
      if (!muted && !document.hidden) el.play().catch(() => {});
    }).catch(() => { tune = null; }); // no signal: try again at the next touch
  }
  function setMuted(m) {
    muted = m; store.set('muted', m ? 1 : 0); $('#sound').setAttribute('aria-pressed', !m);
    if (m) { if (tune && tune.el) tune.el.pause(); } else startAudio();
  }
  $('#sound').setAttribute('aria-pressed', !muted);
  $('#sound').onclick = () => setMuted(!muted);
  function startAudio() {
    if (muted) return; // leave whatever else the phone is playing alone
    makeAudio(); music();
  }
  function makeAudio() {
    if (audio) { if (audio.ac.state === 'suspended') audio.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC(), buf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const master = ac.createGain(); master.connect(ac.destination);
    const band = (type, freq, q) => {
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
      s.connect(f).connect(g).connect(master); s.start(0, Math.random() * 2);
      return { f, g };
    };
    audio = { ac, buf, master, low: band('lowpass', 420, 0.4), trickle: band('bandpass', 1500, 1.4), scrape: band('bandpass', 900, 0.8), rain: band('highpass', 2400, 0.3), patter: band('bandpass', 5200, 0.7) };
  }
  function plop(power) {
    if (!audio) return;
    const { ac, buf, master } = audio, t = ac.currentTime;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = 'lowpass';
    f.frequency.setValueAtTime(2600 + power * 2500, t); f.frequency.exponentialRampToValueAtTime(260, t + 0.35 + power * 0.3);
    g.gain.setValueAtTime(0.12 + power * 0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4 + power * 0.4);
    s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 2, 1);
    const o = ac.createOscillator(), og = ac.createGain();
    o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.11);
    og.gain.setValueAtTime(0.13, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(og).connect(master); o.start(t); o.stop(t + 0.16);
  }
  function thunder(far) { // a long way off: a low roll that swells, mutters and dies away
    if (!audio || muted) return;
    const { ac, buf, master } = audio, t = ac.currentTime + far, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; s.loop = true; s.playbackRate.value = 0.5; f.type = 'lowpass'; f.frequency.setValueAtTime(210, t); f.frequency.exponentialRampToValueAtTime(70, t + 5);
    g.gain.setValueAtTime(0.0001, t);
    for (const [at, loud] of [[0.25, 0.5], [0.9, 0.22], [1.5, 0.42], [2.6, 0.16], [3.2, 0.24], [5.6, 0.0001]]) g.gain.exponentialRampToValueAtTime(loud, t + at);
    s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 2); s.stop(t + 5.8);
  }
  function mixSound(dt) {
    if (!audio) return;
    const at = world.leaf || { x: view.x, y: world.centre[clamp(Math.round(view.x), 0, L - 1)] };
    const flow = Math.hypot(world.sample(world.u, at.x, at.y), world.sample(world.v, at.x, at.y));
    const wet = smooth(0.05, 0.6, world.sample(world.h, at.x, at.y)), t = audio.ac.currentTime;
    audio.master.gain.setTargetAtTime(muted ? 0 : 0.8, t, 0.1);
    audio.low.g.gain.setTargetAtTime(0.03 + wet * 0.10 * clamp(flow / 16, 0.2, 1.8), t, 0.3);
    audio.trickle.g.gain.setTargetAtTime(0.008 + wet * 0.03 * clamp(flow / 14, 0.2, 2), t, 0.2);
    audio.trickle.f.frequency.setTargetAtTime(1100 + 500 * Math.sin(world.time * 2.3) * Math.sin(world.time * 0.9) + flow * 25, t, 0.15);
    audio.scrape.g.gain.setTargetAtTime(clamp(scraping, 0, 1) * 0.09, t, 0.03);
    audio.rain.g.gain.setTargetAtTime(view.rain * 0.022, t, 0.5);
    audio.patter.g.gain.setTargetAtTime(view.rain * (0.014 + 0.007 * Math.sin(world.time * 1.7) * Math.sin(world.time * 0.6)), t, 0.2);
    scraping *= Math.exp(-14 * dt);
  }
  let scraping = 0;

  // ---- hands ----
  function place(e) {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true; mouse.touch = e.pointerType === 'touch';
    [mouse.wx, mouse.wy] = toWorld(mouse.x, mouse.y);
  }
  const buzz = ms => { if (mouse.touch && navigator.vibrate) navigator.vibrate(ms); };
  top.addEventListener('contextmenu', e => e.preventDefault());
  function wave(x, y, p) {
    const got = world.splash(x, y, p);
    if (got > 0.05) { spray(x, y, p * got * 0.8); ring(x, y, 7 + p * 9); plop(p * got); buzz(10 + p * 25); }
  }
  function trickNear() { // a tap near the leaf when there is something to leap
    const cue = world.pipe ? null : world.cue(), f = world.leaf;
    return cue && world.grade(cue.t) && Math.hypot(mouse.wx - f.x, mouse.wy - f.y) < 45 ? cue : null;
  }
  top.addEventListener('pointerdown', e => {
    // In the drain one thumb steers on the pad and any tap on the picture splashes. A mouse splashes with the right button.
    if (world.pipe && world.leaf && world.leaf.state === 'afloat' && !run.moving) {
      const onPad = padEl.hidden || (view.portrait ? e.clientY > view.h - 150 : e.clientX < 130);
      if (e.pointerType === 'touch' ? !onPad : e.button === 2) { e.preventDefault(); startAudio(); wave(...toWorld(e.clientX, e.clientY), 0.6); return; }
      if (mouse.down) return;
    }
    if (mouse.down && mouse.touch && e.pointerType === 'touch' && mouse.mode !== 'carry') { // a second finger: look around
      mouse.mode = 'pan'; mouse.sx = mouse.x; mouse.sy = mouse.y;
      return;
    }
    if (mouse.down || run.moving) return;
    e.preventDefault(); startAudio(); place(e);
    top.setPointerCapture(e.pointerId);
    mouse.id = e.pointerId; mouse.down = true; mouse.mode = mouse.cue = null;
    mouse.lx = mouse.wx; mouse.ly = mouse.wy; mouse.sx = mouse.px = mouse.x; mouse.sy = mouse.py = mouse.y;
    if (!world.leaf && !run.carry && world.flowing && e.button !== 2) {
      // On the water, set it down right there. Near enough, and it goes where the ghost leaf is.
      const spot = launch();
      if (world.dropLeaf(leafKind, mouse.wx, mouse.wy) || (spot && Math.hypot(mouse.wx - spot.x, mouse.wy - spot.y) < 22 && world.dropLeaf(leafKind, spot.x, spot.y))) {
        showBar(); ring(world.leaf.x, world.leaf.y, 9); plop(0); buzz(12);
        if (world.pipe) tell(mouse.touch ? 'Slide your thumb on the pad to steer. Follow the arrows through the rubble.' : 'Hold and drag to steer. Follow the arrows through the rubble.', 7);
        else if (!world.rushing) tell('Now dig. The clock starts with your first scrape.', 60);
        mouse.mode = world.pipe ? 'steer' : 'placed'; // a tap sets it down; dragging on starts the digging
        return;
      }
    }
    if (world.pipe) { mouse.mode = 'steer'; return; }
    if (e.button === 2) { mouse.mode = 'splash'; mouse.charge = 0; return; }
    mouse.thing = world.grab(mouse.wx, mouse.wy, mouse.touch && !world.pipe ? 3.6 : 1.8);
    if (mouse.thing) {
      mouse.mode = 'carry'; buzz(8); dig();
      mouse.gx = mouse.thing.x - mouse.wx; mouse.gy = mouse.thing.y - mouse.wy;
    } else if ((mouse.cue = trickNear())) {
      mouse.mode = 'splash'; mouse.charge = 0; // judged from when the finger went down
    } else if (tool === 'stick' && world.sample(world.h, mouse.wx, mouse.wy) > 0.06) {
      mouse.mode = 'splash'; mouse.charge = 0; // tap to splash; moving off turns it into a scrape
    } else { mouse.mode = tool; work(mouse.wx, mouse.wy); }
  });
  top.addEventListener('pointermove', e => {
    if (mouse.down && e.pointerId !== mouse.id) return;
    place(e);
    if (mouse.down && mouse.mode === 'pan') {
      const moved = ((mouse.x - mouse.sx) * view.m[0] + (mouse.y - mouse.sy) * view.m[1]) / view.scale;
      mouse.sx = mouse.x; mouse.sy = mouse.y;
      view.look -= moved; view.x -= moved; view.lookHold = 1.5;
      return;
    }
    if (mouse.down && (mouse.mode === 'placed' || (mouse.mode === 'splash' && !(e.buttons & 2) && mouse.charge < 0.3))
      && Math.hypot(mouse.x - mouse.sx, mouse.y - mouse.sy) > (mouse.touch ? 11 : 6)) mouse.mode = mouse.mode === 'placed' ? 'stick' : tool;
  });
  top.addEventListener('pointerleave', () => { if (!mouse.down) mouse.inside = false; });
  function letGo(e, cancelled) {
    if (!mouse.down || e.pointerId !== mouse.id) return;
    if (!cancelled) place(e);
    mouse.down = false;
    if (mouse.mode === 'carry') {
      const t = mouse.thing; mouse.thing = null;
      if (world.putDown(t)) { spray(t.x, t.y, 0.15); plop(0.1); }
    } else if (mouse.mode === 'splash' && !cancelled && !(mouse.cue && mouse.charge < 0.5 && world.leap(mouse.cue))) {
      wave(mouse.wx, mouse.wy, clamp(mouse.charge, 0.45, 1)); // a tap is a good wave, a hold is a big one
    }
    mouse.mode = null;
    if (mouse.touch) mouse.inside = false;
  }
  top.addEventListener('pointerup', e => letGo(e, false));
  top.addEventListener('pointercancel', e => letGo(e, true));
  document.addEventListener('visibilitychange', () => {
    if (audio) document.hidden ? audio.ac.suspend() : muted || audio.ac.resume();
    if (tune && tune.el) document.hidden ? tune.el.pause() : muted || tune.el.play().catch(() => {});
  });
  top.addEventListener('wheel', e => { view.look += (e.deltaY + e.deltaX) * 0.12; view.lookHold = 2; }, { passive: true });

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || LC.scores.open) return; // typing a name is not playing
    const k = e.key.toLowerCase(); keys[k] = true;
    if (e.repeat) return;
    if (world.leaf) { if (k === '1') setTool('stick'); if (k === '2') setTool('mud'); }
    else { if (k === '1') setLeaf('curled'); if (k === '2') setLeaf('maple'); }
    if (k === 'r') begin(false);
    if (k === 'n') begin(true);
    if (k === 'm') { setMuted(!muted); tell(muted ? 'Sound off' : 'Sound on', 1.5); }
  });
  addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  function dig() { // the first touch of the mud lets the stream loose and starts the clock
    if (world.rushing) return;
    world.rush(); plop(0.4); buzz(20);
    if (!world.pipe) tell('Here it comes. Keep the path clear ahead of the leaf.', 5);
  }
  function work(x, y) {
    if (mouse.mode === 'stick' || mouse.mode === 'mud') dig();
    if (mouse.mode === 'stick') scraping += world.scrape(x, y) * 0.4;
    if (mouse.mode === 'mud') { world.pile(x, y); scraping += 0.15; }
  }
  function launch() { // where the leaf can go in, once there is water to float it
    const x = 40, y = world.centre[x];
    return !world.leaf && !run.carry && !run.moving && world.flowing && world.sample(world.h, x, y) > 0.5 ? { x, y } : null;
  }
  // Steering in the drain. A thumb uses the pad; a mouse points straight at the water, since it hides nothing.
  const padEl = $('#pad'), knob = $('#knob'), coarse = matchMedia('(pointer: coarse)');
  let slid = 0;
  function pad() {
    const playing = !!run.moving || !!run.carry || (!!world.leaf && !run.over);
    if ($('#scores').hidden !== playing) $('#scores').hidden = playing;
    const f = world.leaf, shown = !!(world.pipe && f && f.state === 'afloat' && !run.over && (coarse.matches || mouse.touch));
    if (padEl.hidden === shown) { padEl.hidden = !shown; $('#bar').hidden = shown; }
    if (!shown) return null;
    const long = view.portrait ? view.w : view.h, reach = Math.min(long * 0.32, 150), held = mouse.down && mouse.mode === 'steer';
    const aim = held ? clamp(((view.portrait ? mouse.x : mouse.y) - long / 2) / reach, -1, 1) : 0;
    slid = held ? aim : slid * 0.8;
    padEl.classList.toggle('side', !view.portrait); padEl.classList.toggle('held', held); padEl.classList.toggle('hot', f.th !== undefined && world.ready());
    knob.style.transform = `translate${view.portrait ? 'X' : 'Y'}(${slid * reach}px)`;
    return aim * 42;
  }
  function hands(dt) {
    const aim = pad();
    [mouse.wx, mouse.wy] = toWorld(mouse.x, mouse.y); // the camera may have moved underneath
    world.steer = null;
    if (!mouse.down) return;
    if (mouse.mode === 'splash') mouse.charge = Math.min(1, mouse.charge + dt / 0.75);
    else if (mouse.mode === 'carry') { mouse.thing.x = mouse.wx + mouse.gx; mouse.thing.y = mouse.wy + mouse.gy; }
    else if (mouse.mode === 'steer') { const f = world.leaf; if (f) world.steer = aim !== null ? aim : (mouse.wy - world.centre[clamp(Math.round(f.x), 0, L - 1)]) * 1.15; }
    else if (mouse.mode && mouse.mode !== 'pan') {
      const dx = mouse.wx - mouse.lx, dy = mouse.wy - mouse.ly, d = Math.hypot(dx, dy), gap = 1.6;
      const n = Math.min(60, Math.floor(d / gap));
      for (let k = 1; k <= n; k++) work(mouse.lx + dx * k / n, mouse.ly + dy * k / n);
      if (n) { mouse.lx = mouse.wx; mouse.ly = mouse.wy; }
      else if (mouse.mode === 'mud' && Math.random() < dt * 9) work(mouse.wx, mouse.wy);
    }
  }

  // ---- the rain ----
  // Only for the eyes and ears: it never touches the water or the leaf. Steady over the garden, a downpour by the drain, clearing at the sea.
  const RAIN = { garden: 0.6, verge: 0.75, gutter: 0.95, tunnel: 1, beach: 0.45 }, falling = [];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let toThunder = 9, flash = 0;
  view.rain = RAIN[here().key] || 0.6;
  function weather(dt) {
    const key = here().key, gust = 0.86 + 0.14 * Math.sin(world.time * 0.5) * Math.sin(world.time * 0.23 + 1);
    let want = (RAIN[key] || 0.6) * gust * (1 - smooth(world.ebbStart() - 6, world.ebbStart() + 5, world.flowTime));
    if (key === 'beach') want *= 1 - smooth(8, 26, world.flowTime); // the sun comes out for the last stretch
    view.rain += (want - view.rain) * (1 - Math.exp(-0.9 * dt));
    if (view.rain < 0.005) view.rain = 0;
    flash *= Math.exp(-5 * dt);
    if (view.rain > 0.8 && !run.moving && (toThunder -= dt) < 0) { // one soft flash, never a flicker
      toThunder = 22 + Math.random() * 22; if (!calm.matches) flash = 1; thunder(1.2 + Math.random() * 1.6);
    }
    const land = (px, py) => falling.push({ x: view.x + (view.inv[0] * px + view.inv[2] * py) / view.scale, y: view.y + (view.inv[1] * px + view.inv[3] * py) / view.scale, t: -0.15 * (0.8 + Math.random() * 0.4), a: Math.random() * 3 });
    let n = view.rain * Math.min(1.6, view.w * view.h / 330000) * 330 * dt; n = Math.floor(n + Math.random());
    while (n-- > 0 && falling.length < 220) land((Math.random() - 0.5) * view.w * 1.1, (Math.random() - 0.5) * view.h * 1.1);
    const f = world.leaf; // and now and then one bounces off the leaf
    if (f && f.state === 'afloat' && Math.random() < view.rain * 2.5 * dt) falling.push({ x: f.x + (Math.random() - 0.5) * 5, y: f.y + (Math.random() - 0.5) * 4, t: -0.15, a: Math.random() * 3 });
    for (let i = falling.length; i--;) if ((falling[i].t += dt) > 0.2) falling.splice(i, 1);
  }
  function drawRain() {
    if (!falling.length && flash < 0.02) return;
    const wind = world.wind(), k = 1 / view.scale, lean = 0.16 + clamp((wind.x * view.m[0] + wind.y * view.m[2]) * 0.5, -0.5, 0.5);
    const ux = (view.inv[0] * -lean - view.inv[2]) * k, uy = (view.inv[1] * -lean - view.inv[3]) * k; // one pixel back up the way it fell
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const d of falling) if (d.t < 0) { const far = -d.t * 900; ctx.moveTo(d.x + ux * far, d.y + uy * far); ctx.lineTo(d.x + ux * (far + 24), d.y + uy * (far + 24)); }
    ctx.lineWidth = 1.1 * k; ctx.strokeStyle = 'rgba(214, 228, 236, .42)'; ctx.stroke();
    ctx.beginPath();
    for (const d of falling) if (d.t >= 0) for (let j = 0; j < 3; j++) { // three little beads thrown up where it lands
      const a = d.a + j * 2.1, out = (1.5 + d.t * 34) * k, up = 60 * d.t * (0.2 - d.t) * 14 * k * 0.4, x = d.x + Math.cos(a) * out + ux * up * view.scale, y = d.y + Math.sin(a) * out + uy * up * view.scale;
      ctx.moveTo(x + 1.1 * k, y); ctx.arc(x, y, 1.1 * k * (1 - d.t * 2.5), 0, 7);
    }
    ctx.fillStyle = 'rgba(232, 242, 246, .6)'; ctx.fill();
    if (flash > 0.02) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(226, 236, 255, ${flash * 0.2})`; ctx.fillRect(0, 0, top.width, top.height); ctx.restore(); }
  }

  // ---- little moving bits ----
  function spray(x, y, p) {
    for (let k = 0; k < 14 + p * 70; k++) {
      const a = Math.random() * 6.28, s = (6 + Math.random() * 26) * (0.35 + p);
      drops.push({ x, y, z: 0, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (14 + Math.random() * 34) * (0.35 + p), r: 0.2 + Math.random() * 0.45 });
    }
  }
  function ring(x, y, size) { rings.push({ x, y, size, t: 0 }); }
  function bits(dt) {
    for (let i = drops.length; i--;) {
      const d = drops[i];
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vz -= 110 * dt;
      if (d.z < 0) drops.splice(i, 1);
    }
    for (let i = rings.length; i--;) if ((rings[i].t += dt * 1.7) > 1) rings.splice(i, 1);
    for (let i = pops.length; i--;) if ((pops[i].t += dt / 1.4) > 1) pops.splice(i, 1);
    const f = world.leaf;
    if (world.pipe && f && f.state === 'afloat' && f.th !== undefined) trail.push({ x: f.x, y: f.y, up: f.up, t: 0 });
    for (const p of trail) p.t += dt;
    while (trail.length && trail[0].t > 0.95) trail.shift();
    const wind = world.wind(), g = world.pipe ? 0 : Math.hypot(wind.x, wind.y);
    if (g > 0.1 && view.rain < 0.1 && Math.random() < g * 14 * dt) {
      const span = view.w / view.scale;
      motes.push({ x: view.x + (Math.random() - 0.5) * (view.portrait ? view.h / view.scale : span), y: Math.random() * W, t: 0 });
    }
    for (let i = motes.length; i--;) {
      const m = motes[i]; m.t += dt; m.x += wind.x * 75 * dt; m.y += wind.y * 75 * dt;
      if (m.t > 1.3) motes.splice(i, 1);
    }
  }

  // ---- drawing on top ----
  function leafPath(kind, r) {
    ctx.beginPath();
      const pts = [[1.12, 0], [0.72, 0.13], [0.78, 0.3], [0.42, 0.24], [0.52, 0.86], [0.27, 0.66], [0.14, 0.8], [0, 0.38], [-0.4, 0.78], [-0.42, 0.52], [-0.66, 0.5], [-0.42, 0.2], [-0.62, 0]];
      pts.concat(pts.slice(1, -1).reverse().map(([x, y]) => [x, -y])).forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x * r, y * r));
    ctx.closePath();
  }
  function drawLeaf(x, y, a, kind, soak, sink, lift, tx = 0, ty = 0) {
    if (kind === 'curled' && leaf3d.ready) {
      const img = leaf3d.draw(a, tx, ty, clamp(soak, 0, 1), sink), size = 13.2 * (1 - sink * 0.35) * (1 + lift * 0.03);
      ctx.save();
      ctx.globalAlpha *= 1 - sink * 0.9;
      ctx.save(); ctx.translate(x + 0.9 + lift, y + 1.2 + lift); ctx.rotate(a); ctx.scale(1, 0.5);
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 5.8);
      g.addColorStop(0, 'rgba(12, 12, 8, .6)'); g.addColorStop(0.6, 'rgba(12, 12, 8, .4)'); g.addColorStop(1, 'rgba(12, 12, 8, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 5.8, 0, 7); ctx.fill(); ctx.restore();
      ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
      ctx.restore();
      return;
    }
    const r = kind === 'curled' ? 4.3 : 4.8;
    const s = 1 - sink * 0.35;
    ctx.save();
    ctx.globalAlpha *= 1 - sink * 0.85;
    ctx.save(); // shadow
    ctx.translate(x + 0.7 + lift, y + 0.9 + lift); ctx.rotate(a); ctx.scale(s, s);
    leafPath(kind, r); ctx.fillStyle = 'rgba(15, 12, 8, .38)'; ctx.fill();
    ctx.restore();
    ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    const dark = 1 - clamp(soak, 0, 1) * 0.5;
    const c = (R, G, B, k) => `rgb(${R * dark * (k || 1) | 0}, ${G * dark * (k || 1) | 0}, ${B * dark * (k || 1) | 0})`;
    const base = kind === 'curled' ? [120, 150, 52] : [226, 74, 38];
    const g = ctx.createLinearGradient(0, -r * 0.7, 0, r * 0.7);
    g.addColorStop(0, c(...base, 1.16)); g.addColorStop(0.48, c(...base, 0.92)); g.addColorStop(0.52, c(...base, 1.06)); g.addColorStop(1, c(...base, 0.72));
    leafPath(kind, r); ctx.fillStyle = g; ctx.fill();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = 0.22; ctx.strokeStyle = c(...base, 0.55); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 1.3, r * 0.06); ctx.lineTo(r * 0.95, 0);
    const veins = [[-0.42, 0.44, 0.68], [-0.42, -0.36, 0.62]];
    for (const [sx, ex, ey] of veins) for (const m of [1, -1]) { ctx.moveTo(sx * r, 0); ctx.lineTo(ex * r, ey * r * m); }
    ctx.lineWidth = 0.26; ctx.strokeStyle = c(255, 214, 140, 0.95); ctx.stroke();
    ctx.restore();
  }
  function drawBug(x, y, a, s) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    ctx.beginPath(); ctx.ellipse(0.3, 0.45, 1.5, 1.25, 0, 0, 7); ctx.fillStyle = 'rgba(12, 10, 6, .45)'; ctx.fill();
    ctx.beginPath(); ctx.arc(1.1, 0, 0.75, 0, 7); ctx.fillStyle = '#17120f'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, 1.4, 1.2, 0, 0, 7); ctx.fillStyle = '#d3261b'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(-0.1, -0.45, 0.8, 0.4, 0, 0, 7); ctx.fillStyle = 'rgba(255, 190, 160, .4)'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(-1.4, 0); ctx.lineWidth = 0.16; ctx.strokeStyle = '#17120f'; ctx.stroke();
    ctx.fillStyle = '#17120f';
    for (const [dx, dy] of [[0.45, 0.5], [0.45, -0.5], [-0.5, 0.55], [-0.5, -0.55]]) { ctx.beginPath(); ctx.arc(dx, dy, 0.25, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  function drawBugs(f) {
    const t = world.time;
    for (const b of world.bugs) if (b.state === 'waiting') on(b.x, b.y, () => {
      const pulse = (t * 0.6 + b.a) % 1;
      ctx.beginPath(); ctx.arc(b.x, b.y, 2.4 + pulse * 3, 0, 7); ctx.lineWidth = 0.35; ctx.strokeStyle = `rgba(255, 226, 170, ${0.6 * (1 - pulse)})`; ctx.stroke();
      const big = 1 + (b.up || 0) / PIPE * 0.35;
      if (b.up > PIPE) { ctx.beginPath(); ctx.ellipse(b.x + 5, b.y + 7, 2.2, 1.8, 0, 0, 7); ctx.fillStyle = 'rgba(10, 12, 12, .3)'; ctx.fill(); } // hanging overhead
      drawBug(b.x, b.y, b.a + Math.sin(t * 1.3 + b.a) * 0.4, big);
    });
    if (!f || f.state === 'sunk' || (f.state === 'drained' && f.sink > 0.3)) return;
    on(f.x, f.y, () => {
    for (let i = 0; i < Math.min(run.bugs, 5); i++) {
      const along = (i - Math.min(run.bugs - 1, 4) / 2) * 1.9;
      const big = 1 + (f.up || 0) / PIPE * 0.35;
      drawBug(f.x + Math.cos(f.a) * along * big, f.y + Math.sin(f.a) * along * big, f.a + i * 2.1 + Math.sin(t + i) * 0.3, 0.62 * big);
    }
    });
  }
  function drawSoak(f) { // a ring that fills as the leaf gets waterlogged
    if (f.state !== 'afloat' || f.soak < 0.06) return;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(f.x, f.y, 8, 0, 6.2832); ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(20, 24, 26, .4)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(f.x, f.y, 8, -Math.PI / 2, -Math.PI / 2 + 6.2832 * Math.min(1, f.soak));
    ctx.lineWidth = 0.9; ctx.strokeStyle = f.soak > 0.6 ? '#ff8a5c' : '#a8dcf0'; ctx.stroke();
  }
  // Draws standing up, facing the eye, whichever way the land is turned. Up is up.
  function standing(x, y, draw) {
    const k = view.scale * top.width / view.w, [a, b, c, d] = view.m, dx = x - view.x, dy = y - view.y;
    ctx.save();
    ctx.setTransform(k, 0, 0, k, top.width / 2 + (a * dx + c * dy) * k, top.height / 2 + (b * dx + d * dy - (world.sample(world.z, x, y) - SLOPE * (L - x) - REF) * view.lift) * k);
    draw(); ctx.restore();
  }
  function drawTyre(t) { // a parked car's wheel, hard against the kerb
    const [a, b, c, d] = view.m, r = t.r, half = 5;
    const top3 = view.lift ? [0, -1] : null;
    if (!top3) { // from above, just the tread
      ctx.fillStyle = 'rgba(8, 8, 8, .45)'; ctx.fillRect(t.x - r + 1.4, t.y - 6 + 1.8, r * 2, 13);
      ctx.fillStyle = '#1b1c1e'; ctx.beginPath(); ctx.roundRect(t.x - r, t.y - 6, r * 2, 13, 2.5); ctx.fill();
      return;
    }
    on(t.x, t.y, () => { ctx.fillStyle = 'rgba(6, 7, 8, .5)'; ctx.beginPath(); ctx.ellipse(t.x + 1, t.y + 1, r * 0.9, 7, 0, 0, 7); ctx.fill(); });
    standing(t.x, t.y, () => {
      const disc = (off, rad, fill) => {
        ctx.save(); ctx.transform(a, b, 0, -1, c * off, d * off - r + 1.2);
        ctx.beginPath(); ctx.arc(0, 0, rad, 0, 7); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
      };
      for (let k = -half; k < half; k += 0.5) disc(k, r - (k % 2 === 0 ? 0.35 : 0), k < half - 1.5 ? '#1a1b1d' : '#26282a');
      disc(half, r - 0.4, '#2c2e31'); disc(half, r * 0.66, '#16171a'); disc(half + 0.1, r * 0.6, '#9ea3a6');
      ctx.save(); ctx.transform(a, b, 0, -1, c * (half + 0.2), d * (half + 0.2) - r + 1.2);
      for (let k = 0; k < 5; k++) { ctx.rotate(1.2566); ctx.beginPath(); ctx.ellipse(r * 0.36, 0, r * 0.15, r * 0.11, 0, 0, 7); ctx.fillStyle = '#2b2d30'; ctx.fill(); }
      ctx.beginPath(); ctx.arc(0, 0, r * 0.12, 0, 7); ctx.fillStyle = '#d5d8d9'; ctx.fill();
      ctx.restore();
    });
  }
  function drawRock(t) { // big, angular and going nowhere
    if (t.look === 'tyre') return drawTyre(t);
    const c = world.theme === 'beach' ? [94, 86, 80] : world.theme === 'tunnel' ? [84, 90, 90] : [102, 100, 97];
    facets(t, t.x, t.y, t.r, 1, c, 0);
  }
  // No two stones alike: each has its own number of corners, its own stretch, and its own rock.
  const ROCKS = [[112, 109, 104], [96, 99, 106], [128, 112, 92], [120, 92, 78], [84, 82, 82], [142, 136, 124], [104, 108, 92]];
  function facets(t, x0, y0, R, squash, c, lift) {
    if (!t.shape) {
      const any = k => { const v = Math.sin((t.seed || t.a * 17 + t.tone * 91) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
      const n = 6 + Math.floor(any(1) * 6), long = 1 + any(2) * (t.kind === 'rock' ? 0.22 : 0.45), turn = any(3) * 3.14, ca = Math.cos(turn), sa = Math.sin(turn);
      t.shape = [];
      for (let k = 0; k < n; k++) {
        const an = (k + (any(k + 10) - 0.5) * 0.6) / n * 6.283, out = 0.86 + any(k + 30) * 0.26, u = Math.cos(an) * out * Math.sqrt(long), v = Math.sin(an) * out / Math.sqrt(long);
        t.shape.push([u * ca - v * sa, u * sa + v * ca]);
      }
      t.flat = 0.34 + any(4) * 0.3; t.tip = [(any(5) - 0.5) * 0.3 - 0.12, (any(6) - 0.5) * 0.3 - 0.14];
      t.rock = ROCKS[Math.floor(any(7) * ROCKS.length)]; t.seam = any(8);
    }
    c = c || t.rock;
    const at = (p, k, ox = 0, oy = 0) => [x0 + (p[0] * k + ox) * R, y0 + (p[1] * k + oy) * R * squash];
    const path = (k, ox, oy) => { ctx.beginPath(); t.shape.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...at(p, k, ox, oy))); ctx.closePath(); };
    const tone = 0.8 + t.tone * 0.34, rgb = k => `rgb(${c.map(v => Math.min(255, v * k * tone) | 0).join(', ')})`;
    ctx.lineJoin = 'round';
    path(1.07, (0.13 * R + 0.2 + lift) / R, (0.18 * R + 0.3 + lift) / R); ctx.fillStyle = 'rgba(10, 9, 7, .48)'; ctx.fill();
    path(1.03, 0, 0); ctx.fillStyle = rgb(0.55); ctx.fill();
    // Each face catches the light by which way it points.
    const n = t.shape.length;
    for (let i = 0; i < n; i++) {
      const p = t.shape[i], q = t.shape[(i + 1) % n];
      ctx.beginPath(); ctx.moveTo(...at(p, 1)); ctx.lineTo(...at(q, 1)); ctx.lineTo(...at(q, t.flat, ...t.tip)); ctx.lineTo(...at(p, t.flat, ...t.tip)); ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = rgb(1.02 - ((p[0] + q[0]) * 0.62 + (p[1] + q[1]) * 0.78) * 0.21); ctx.lineWidth = 0.12; ctx.fill(); ctx.stroke();
    }
    path(t.flat, ...t.tip); ctx.fillStyle = rgb(1.34); ctx.fill();
    if (t.seam > 0.62) { // some carry a pale seam
      const p = t.shape[0], q = t.shape[n >> 1];
      ctx.beginPath(); ctx.moveTo(...at(p, 0.93)); ctx.lineTo(...at([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], 0.6, ...t.tip)); ctx.lineTo(...at(q, 0.93));
      ctx.lineWidth = Math.max(0.18, R * 0.07); ctx.strokeStyle = 'rgba(232, 226, 210, .5)'; ctx.stroke();
    }
    // It has just rained on them.
    ctx.beginPath(); ctx.moveTo(...at([-0.5, -0.18], t.flat, ...t.tip)); ctx.lineTo(...at([0.15, -0.5], t.flat, ...t.tip));
    ctx.lineCap = 'round'; ctx.lineWidth = R * 0.07; ctx.strokeStyle = 'rgba(255, 255, 250, .6)'; ctx.stroke();
  }
  // What grows in the beds. Each kind is painted once and stamped wherever it is needed.
  const sprites = [];
  function plant(look) {
    if (sprites[look]) return sprites[look];
    const cv = sprites[look] = document.createElement('canvas'), S = 160; cv.width = cv.height = S;
    const g = cv.getContext('2d'), any = k => { const v = Math.sin(look * 41.3 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    g.translate(S / 2, S / 2);
    const under = g.createRadialGradient(0, 0, 20, 0, 0, 78); under.addColorStop(0, 'rgba(8, 10, 4, .6)'); under.addColorStop(1, 'rgba(8, 10, 4, 0)');
    g.fillStyle = under; g.fillRect(-80, -80, 160, 160);
    const kind = look % 5, green = [[64, 104, 44], [92, 122, 52], [50, 92, 66], [84, 110, 40], [70, 112, 78]][kind], bloom = ['#f2d64b', '#f0ecf6', '#e0567f', '#8f70d8', '#f08a3c', '#d8362f', '#7fb4ea'][(look * 3 + 1) % 7];
    const leaf = (a, from, long, wide, k) => {
      g.save(); g.rotate(a); g.beginPath(); g.moveTo(from, 0); g.quadraticCurveTo(from + long * 0.45, -wide, from + long, 0); g.quadraticCurveTo(from + long * 0.45, wide, from, 0);
      g.fillStyle = `rgb(${green.map(v => Math.min(255, v * k) | 0).join(', ')})`; g.fill();
      g.beginPath(); g.moveTo(from, 0); g.lineTo(from + long * 0.92, 0); g.lineWidth = 1; g.strokeStyle = 'rgba(225, 235, 190, .28)'; g.stroke(); g.restore();
    };
    const rows = kind === 1 ? 5 : 4; // from the dark skirts up to the bright crown
    for (let row = 0; row < rows; row++) {
      const n = kind === 1 ? 17 : 11 - row, reach = 74 * (1 - row / (rows + 0.6));
      for (let i = 0; i < n; i++) leaf((i + any(row * 20 + i) * 0.7) / n * 6.283 + row * 0.4, 3, reach * (0.82 + any(row * 31 + i) * 0.24), kind === 1 ? 4 : kind === 2 ? 17 : 11, 0.5 + row * 0.24 + any(i + row) * 0.18);
    }
    if (kind !== 1 && look !== 7) for (let i = 0; i < 5 + kind * 2 + look % 4; i++) {
      const a = any(i + 60) * 6.283, d = Math.sqrt(any(i + 90)) * 50, x = Math.cos(a) * d, y = Math.sin(a) * d, z = 6 + any(i + 120) * 4;
      g.fillStyle = 'rgba(10, 16, 6, .35)'; g.beginPath(); g.arc(x + 2.5, y + 3.5, z, 0, 7); g.fill();
      g.fillStyle = bloom; for (let p = 0; p < 5; p++) { g.beginPath(); g.ellipse(x + Math.cos(p * 1.2566 + a) * z * 0.6, y + Math.sin(p * 1.2566 + a) * z * 0.6, z * 0.52, z * 0.4, p * 1.2566 + a, 0, 7); g.fill(); }
      g.fillStyle = look % 2 ? '#7a4a1c' : '#fff3c0'; g.beginPath(); g.arc(x, y, z * 0.28, 0, 7); g.fill();
    }
    return cv;
  }
  function drawPlants() {
    const wind = world.wind(), reach = Math.max(view.w, view.h) / view.scale / 2 + 12;
    for (const p of world.plants) {
      if (Math.abs(p.x - view.x) > reach) continue;
      const sway = 0.03 * Math.sin(world.time * 1.4 + p.a * 5) + 0.05 * (wind.x + wind.y) * Math.sin(world.time * 6 + p.a * 9), s = p.r * 2.5;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a + sway); ctx.drawImage(plant(p.look), -s / 2, -s / 2, s, s); ctx.restore();
    }
  }
  function drawThing(t) {
    if (t.kind === 'rock') return drawRock(t);
    if (view.lift && t.kind === 'pebble') { // seen from the side, a stone stands up
      on(t.x, t.y, () => { ctx.beginPath(); ctx.arc(t.x + 0.4, t.y + 0.5, t.r * 1.1, 0, 7); ctx.fillStyle = 'rgba(12, 11, 9, .45)'; ctx.fill(); });
      return standing(t.x, t.y, () => {
        facets(t, 0, -t.r * 0.45 - (t.held ? 3 : 0), t.r, 0.8, null, -0.3);
      });
    }
    const lift = t.held ? 2.6 : 0;
    ctx.save();
    if (t.kind === 'pebble') {
      facets(t, t.x, t.y, t.r * 1.06, 1, null, lift);
    } else {
      const l = t.len / 2, stroke = (w, c, ox, oy) => {
        ctx.save(); ctx.translate(t.x + ox, t.y + oy); ctx.rotate(t.a);
        ctx.lineCap = 'round'; ctx.lineWidth = w; ctx.strokeStyle = c;
        ctx.beginPath(); ctx.moveTo(-l, 0); ctx.quadraticCurveTo(-l * 0.2, 1.1, l * 0.25, 0); ctx.lineTo(l, -0.5);
        ctx.moveTo(l * 0.3, 0); ctx.lineTo(l * 0.62, 2.7);
        ctx.stroke(); ctx.restore();
      };
      stroke(1.9, 'rgba(15, 12, 8, .4)', 0.7 + lift, 0.9 + lift);
      stroke(1.8, '#4b3421', 0, 0); stroke(0.6, '#96714a', -0.2, -0.35);
    }
    ctx.restore();
  }
  function drawCursor() {
    if (!mouse.inside && !mouse.down) return;
    const x = mouse.wx, y = mouse.wy;
    if (run.moving) return;
    if (!world.leaf && !run.carry && world.flowing && !mouse.down && mouse.wx < START_X && world.sample(world.h, x, y) > 0.3) { if (mouse.touch) return; drawLeaf(x, y, 0.4 + Math.sin(performance.now() / 500) * 0.08, leafKind, 0, 0, 1.6); return; }
    if (mouse.mode === 'carry') return;
    ctx.lineCap = 'round';
    if (mouse.mode === 'splash') {
      const c = mouse.charge, grow = mouse.touch ? 1.25 : 1;
      ctx.beginPath(); ctx.arc(x, y, (7 + c * 9) * grow, 0, 7); ctx.lineWidth = 0.3 + c * 0.5; ctx.strokeStyle = `rgba(255, 250, 235, ${0.45 + c * 0.4})`; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 1.5 + c * 3.5, 0, 7); ctx.fillStyle = `rgba(255, 250, 235, ${0.35 + c * 0.4})`; ctx.fill();
    } else if (tool === 'mud') {
      ctx.beginPath(); ctx.arc(x, y, 4.2, 0, 7); ctx.fillStyle = 'rgba(92, 62, 36, .6)'; ctx.fill();
      ctx.lineWidth = 0.35; ctx.strokeStyle = 'rgba(255, 240, 210, .6)'; ctx.stroke();
    } else if (world.pipe) {
      if (mouse.touch) return;
      ctx.beginPath(); ctx.arc(x, y, mouse.down ? 6 : 4, 0, 7); ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(255, 250, 235, .65)'; ctx.stroke();
    } else if (!mouse.touch) {
      const s = view.portrait ? [30, 20] : [20, 30];
      for (const [w, c, o] of [[2.4, 'rgba(15, 12, 8, .3)', 1.4], [2.1, '#5a3f28', 0], [0.7, '#b08a5c', -0.35]]) {
        ctx.beginPath(); ctx.moveTo(x + o, y + o); ctx.lineTo(x + s[0] * 0.5 + o, y + s[1] * 0.46 + o); ctx.lineTo(x + s[0] + o, y + s[1] + o);
        ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke();
      }
    }
  }
  function drawTop() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, top.width, top.height);
    useWorldSpace();
    const f = world.leaf;
    if (f && f.state === 'sunk') drawLeaf(f.x, f.y, f.a, f.kind, f.soak, f.sink, 0, f.tx, f.ty);
    for (const g of world.gullies) if (world.sample(world.z, g.x, g.y) - world.sample(world.floor, g.x, g.y) < 0.6) {
      ctx.fillStyle = '#34373a'; ctx.beginPath(); ctx.roundRect(g.x - 6.5, g.y - 4, 13, 8, 0.8); ctx.fill();
      ctx.fillStyle = '#07090a'; for (let k = -5; k <= 4; k += 2.2) ctx.fillRect(g.x + k, g.y - 3, 1.3, 6);
      const pour = smooth(0.05, 0.5, world.sample(world.h, g.x, g.y + 6)); // the stream spills over the bars and in
      for (let k = -6; pour > 0 && k < 6; k += 0.8) {
        const long = (4.6 + 2.6 * Math.sin(k * 2.3 + world.time * 5) * Math.sin(k * 1.1 - world.time * 3.1)) * pour;
        const fade = ctx.createLinearGradient(0, g.y + 4.5, 0, g.y + 4.5 - long);
        fade.addColorStop(0, 'rgba(112, 142, 146, .75)'); fade.addColorStop(1, 'rgba(170, 200, 204, 0)');
        ctx.fillStyle = fade; ctx.fillRect(g.x + k, g.y + 4.5 - long, 0.85, long);
      }
    }
    drawPlants();
    if (world.pipe) { drawLips(f); drawWay(f); }
    for (const w of world.waves) { // the crest, bowed the way it is running
      const a = Math.atan2(w.dy, w.dx), fade = 1 - w.t / w.life, wide = 7 + 5 * w.t;
      ctx.lineCap = 'round';
      for (const [back, thick, alpha] of [[0, 1.5, 0.85], [2.6, 1, 0.45], [5, 0.7, 0.25]]) {
        ctx.beginPath(); ctx.arc(w.x - Math.cos(a) * (wide + back), w.y - Math.sin(a) * (wide + back), wide, a - 0.75, a + 0.75);
        ctx.lineWidth = thick * (0.4 + 0.6 * fade); ctx.strokeStyle = `rgba(240, 250, 250, ${alpha * fade})`; ctx.stroke();
      }
    }
    drawBreakers();
    for (const r of rings) {
      ctx.beginPath(); ctx.arc(r.x, r.y, 1 + r.size * Math.sqrt(r.t), 0, 7);
      ctx.lineWidth = 0.7 * (1 - r.t) + 0.05; ctx.strokeStyle = `rgba(255, 252, 240, ${0.6 * (1 - r.t)})`; ctx.stroke();
    }
    const near = (x, y) => x * view.m[1] + y * view.m[3], line = f ? near(f.x, f.y) : 0;
    const thing = t => t.kind === 'twig' ? on(t.x, t.y, () => drawThing(t)) : drawThing(t);
    const things = world.things.filter(t => !t.held && Math.abs(t.x - view.x) < 260);
    if (view.lift) things.sort((p, q) => near(p.x, p.y) - near(q.x, q.y));
    const hides = t => view.lift && f && t.kind === 'rock' && near(t.x, t.y) > line; // stands between the eye and the leaf
    for (const t of things) if (!hides(t)) thing(t);
    if (view.rain > 0.02) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(24, 36, 52, ${view.rain * 0.16})`; ctx.fillRect(0, 0, top.width, top.height); ctx.restore(); } // under the cloud; the leaf stays bright
    if (world.pipe) drawTrail();
    if (f && f.state !== 'sunk' && (f.up !== undefined || f.state === 'drained')) on(f.x, f.y, () => drawPipeLeaf(f));
    else if (f && f.state !== 'sunk') on(f.x, f.y, () => { drawFloating(f); drawSoak(f); });
    if (f && f.state === 'afloat' && !run.moving) on(f.x, f.y, () => drawCue(f));
    drawBugs(f);
    for (const t of things) if (hides(t)) thing(t);
    const spot = launch();
    if (spot) on(spot.x, spot.y, () => {
      const t = performance.now() / 1000, pulse = (t * 0.9) % 1;
      ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t * 5);
      drawLeaf(spot.x, spot.y, 0.3 + Math.sin(t * 1.7) * 0.15, leafKind, 0, 0, 1);
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(spot.x, spot.y, 7 + pulse * 7, 0, 7); ctx.lineWidth = 0.6; ctx.strokeStyle = `rgba(255, 246, 220, ${0.8 * (1 - pulse)})`; ctx.stroke();
    });
    for (const t of world.things) if (t.held) drawThing(t);
    for (const d of drops) {
      ctx.beginPath(); ctx.arc(d.x, d.y - d.z * 0.35, d.r * (1 + d.z * 0.05), 0, 7); ctx.fillStyle = 'rgba(238, 246, 246, .85)'; ctx.fill();
    }
    const wind = world.wind();
    for (const m of motes) {
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - wind.x * 9, m.y - wind.y * 9);
      ctx.lineWidth = 0.25; ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(255, 255, 245, ${0.4 * Math.sin(Math.PI * Math.min(1, m.t / 1.3))})`; ctx.stroke();
    }
    drawRain();
    pops.forEach((p, n) => standing(f ? f.x : p.x, f ? (world.pipe ? world.centre[clamp(f.x | 0, 0, L - 1)] : f.y) : p.y, () => {
      const grow = Math.min(1, p.t * 7), y = 17 + (pops.length - 1 - n) * 8;
      ctx.globalAlpha = Math.min(1, (1 - p.t) * 3); ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      ctx.font = `700 ${p.size * (0.6 + 0.4 * grow)}px "Trebuchet MS", "Segoe UI", sans-serif`;
      ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(24, 20, 14, .8)'; ctx.strokeText(p.text, 0, y); ctx.fillStyle = p.colour; ctx.fillText(p.text, 0, y);
      ctx.globalAlpha = 1;
    }));
    on(mouse.wx, mouse.wy, drawCursor);
  }
  // The sheet of water the leaf drags up the wall with it, and over the top.
  function drawTrail() {
    ctx.lineCap = 'round';
    for (const [wide, light, off] of [[13, '96, 134, 140', 0], [7, '168, 200, 204', 0], [3.4, '214, 232, 232', 0.5], [0.9, '255, 255, 250', -1]]) for (let i = 2; i < trail.length; i += 2) {
      const p = trail[i], q = trail[i - 2], age = 1 - p.t / 0.95, high = smooth(1.5, 7, p.up);
      if (high <= 0 || Math.hypot(p.x - q.x, p.y - q.y) > 25) continue;
      ctx.beginPath(); ctx.moveTo(q.x + off, q.y); ctx.lineTo(p.x + off, p.y);
      ctx.lineWidth = wide * (0.25 + 0.75 * age) * (1 + p.up / PIPE * 0.35); ctx.strokeStyle = `rgba(${light}, ${(off < 0 ? 0.75 * (0.5 + 0.5 * Math.sin(i * 1.9 + world.time * 9)) : 0.2) * age * high})`; ctx.stroke();
    }
  }
  function drawFloating(f) { // on the water, or turning over above it
    const p = f.hop > 0 ? 1 - f.hop : 0, up = Math.sin(Math.PI * p) * 6, over = p * Math.PI * 2 * (f.spins || 1);
    ctx.save(); ctx.translate(f.x, f.y);
    if (p) { const big = 1 + up * 0.06, flat = f.kind === 'curled' ? 1 : 0.15 + 0.85 * Math.abs(Math.cos(over)); ctx.scale(big, big * flat); }
    drawLeaf(0, 0, f.a, f.kind, f.soak, 0, up, f.tx + (f.kind === 'curled' ? over : 0), f.ty);
    ctx.restore();
  }
  // Closes on the leaf as the moment comes, and turns gold when it is right.
  function drawCue(f) {
    const cue = world.cue();
    if (!cue || cue.t > 1.2 || cue.t < -0.32 || f.loop) return;
    const good = world.grade(cue.t), r = 8.5 + Math.max(0, cue.t) * 21, colour = good === 3 ? '255, 210, 94' : good === 2 ? '185, 240, 160' : '255, 250, 235', a = Math.min(1, (1.2 - cue.t) * 3);
    for (const [size, wide, c, alpha] of [[8.5, 0.5, colour, 0.55], [r, 2.2, '20, 22, 18', 0.35], [r, good === 3 ? 1.9 : 1.1, colour, 0.95]]) {
      ctx.beginPath(); ctx.arc(f.x, f.y, size, 0, 7); ctx.lineWidth = wide; ctx.strokeStyle = `rgba(${c}, ${alpha * a})`; ctx.stroke();
    }
  }
  // Breakers run up the sand from the sea: a ragged line of foam with a thin sheet of water behind it.
  function drawBreakers() {
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const b of world.breakers) {
      const f = world.leaf, a = Math.min(1, b.age * 1.6) * (f ? smooth(-68, -20, b.x - f.x) : 1), t = world.time;
      const edge = (y, back) => b.x + back + 2.6 * Math.sin(y * 0.11 + t * 1.3) + 1.3 * Math.sin(y * 0.29 - t * 2.1) + ((y - 72) / 26) ** 2;
      const line = back => { for (let y = -9; y <= 153; y += 3) ctx[y > -9 ? 'lineTo' : 'moveTo'](edge(y, back * (1 + 0.3 * Math.sin(y * 0.2 + back))), y); };
      const g = ctx.createLinearGradient(b.x, 0, b.x + 34, 0);
      g.addColorStop(0, `rgba(190, 222, 222, ${0.42 * a})`); g.addColorStop(1, 'rgba(150, 196, 200, 0)');
      ctx.beginPath(); line(0); ctx.lineTo(b.x + 40, 153); ctx.lineTo(b.x + 40, -9); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      for (const [back, wide, alpha] of [[1.2, 3.4, 0.35], [0, 1.7, 0.95], [6, 0.9, 0.5], [12, 0.7, 0.3]]) { ctx.beginPath(); line(back); ctx.lineWidth = wide; ctx.strokeStyle = `rgba(246, 252, 250, ${alpha * a})`; ctx.stroke(); }
    }
  }
  function drawPipeLeaf(f) { // up the walls of the drain, or on edge between the bars of a grate
    const down = f.state === 'drained', edge = down ? smooth(0.3, 1.4, f.ty) : 0;
    const big = 1 + (f.up || 0) / PIPE * 0.35, thin = (1 - 0.55 * (1 - Math.abs(Math.cos(f.th || 0))) * smooth(0, 6, f.up || 0)) * (1 - edge * (f.kind === 'curled' ? 0.45 : 0.82));
    ctx.save(); ctx.translate(f.x, f.y); ctx.scale(big, big * thin);
    if (f.hurt > 0 && Math.sin(f.hurt * 40) > 0.2) ctx.globalAlpha = 0.45;
    drawLeaf(0, 0, f.a, f.kind, f.soak, down ? smooth(0.5, 1, f.sink) : 0, f.up > PIPE ? f.up * 0.09 : 0, f.tx, f.ty);
    ctx.restore(); if (!f.loop) drawSoak(f);
  }
  // Arrows on the water through the next two gaps.
  function drawWay(f) {
    if (!f || f.state !== 'afloat' || world.lap) return; // only while you learn it. After the first stretch you read the water yourself
    ctx.lineCap = ctx.lineJoin = 'round';
    world.barriers.filter(b => b.x > f.x - 2).slice(0, 2).forEach((b, i) => {
      for (let k = 0; k < 3; k++) {
        const x = b.x - 15 + k * 7, y = world.centre[clamp(Math.round(x), 0, L - 1)] + LC.around(b.th, x)[0];
        const a = (i ? 0.4 : 0.85) * (0.55 + 0.45 * Math.sin(world.time * 6 - k * 1.1));
        ctx.beginPath(); ctx.moveTo(x - 2.2, y - 4); ctx.lineTo(x + 1.6, y); ctx.lineTo(x - 2.2, y + 4);
        ctx.lineWidth = 2.6; ctx.strokeStyle = `rgba(20, 24, 20, ${a * 0.5})`; ctx.stroke();
        ctx.lineWidth = 1.4; ctx.strokeStyle = `rgba(214, 255, 170, ${a})`; ctx.stroke();
      }
    });
  }

  // The lips glow either side of the leaf when it has the speed for a loop.
  function drawLips(f) {
    if (!f || f.state !== 'afloat' || f.th === undefined) return;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) for (const [wide, alpha] of [[3.4, 0.22], [1.1, 0.95]]) {
      ctx.beginPath();
      for (let k = -16; k <= 30; k += 2) { const x = clamp(Math.round(f.x) + k, 0, L - 1), y = world.centre[x] + side * 36; ctx[k > -16 ? 'lineTo' : 'moveTo'](x, y); }
      ctx.lineWidth = wide; ctx.strokeStyle = world.ready() ? `rgba(255, 205, 80, ${alpha * (0.75 + 0.25 * Math.sin(world.time * 9))})` : `rgba(20, 24, 24, ${alpha * 0.35})`; ctx.stroke();
    }
  }

  // ---- the loop ----
  const endings = {
    sunk: 'Too wet to float. The leaf went under',
    stranded: 'The stream dried up and left it there',
  };
  const count = n => n === 1 ? '1 ladybird' : n + ' ladybirds';
  function award(f, points, text, colour, size = 6) {
    run.points += points; pops.push({ x: f.x, y: f.y, t: 0, text: text + ' +' + points, colour, size });
  }
  const NAMES = { loop: 'Loop', wheel: 'Spin', grate: 'Hop', wave: 'Jump' };
  function happened(e, f) {
    if (e.trick) { // worth more the better it was timed, and more again for each good one in a row
      const chain = Math.max(1, e.combo);
      run.tricks++; if (e.grade === 3) run.perfect++;
      buzz([15, 30, 25]); plop(0.35); ring(f.x, f.y, 8 + e.grade * 4); spray(f.x, f.y, 0.15 + e.grade * 0.15);
      award(f, e.grade * 100 * chain, (e.grade === 3 ? 'Perfect' : e.grade === 2 ? 'Great' : NAMES[e.trick]) + (chain > 1 ? ' x' + chain : ''), ['', '#fff1cf', '#b9f0a0', '#ffd25e'][e.grade], 5.5 + e.grade * 0.7 + Math.min(chain, 5) * 0.3);
    } else if (e.wrap) { // the drain came round: everything on screen slides back with it
      view.x -= e.wrap; for (const list of [trail, drops, rings, pops, motes, falling]) for (const p of list) p.x -= e.wrap;
    } else if (e.off) { if (e.off > 1) ring(f.x, f.y, 6 + e.off * 5); plop(0.2); spray(f.x, f.y, 0.4); buzz(12); }
    else if (e === 'missed') tellOnce('missed' + run.tricks, 'Tap by the leaf just as the ring closes on it. Each good one in a row is worth more.', 6);
    else if (e === 'slap') { plop(0.6); spray(f.x, f.y, 0.6); ring(f.x, f.y, 12); buzz(40); view.shake = 0.7; tellOnce('slap', 'Caught by the wave. Tap by the leaf as the ring closes to jump the next one.', 5); }
    else if (e === 'crash') { plop(0.6); spray(f.x, f.y, 0.7); ring(f.x, f.y, 12); buzz(60); view.shake = 1; tellOnce('crash', 'Every knock soaks the leaf. Too many and it sinks.', 4); }
    else if (e === 'aboard' || e === 'dried') {
      run.bugs++; award(f, 100, e === 'dried' ? 'Dried off' : 'Ladybird', e === 'dried' ? '#b9f0a0' : '#ffb3a0', 5); plop(0); buzz(15); ring(f.x, f.y, 10);
      tellOnce('bug', 'A ladybird climbs aboard. It dries the leaf out, and its weight makes it run faster.', 4);
    } else if (e === 'drained') { plop(0.25); ring(f.x, f.y, 8); setTimeout(() => { if (world.leaf === f) nextStage(); }, 1150); }
    else if (e === 'sea') atSea(f);
    else {
      run.over = true;
      if (e === 'sunk') { plop(0.25); ring(f.x, f.y, 8); buzz([20, 60, 40]); }
      tell(`${endings[e]}, ${Math.round(clamp((f.x + (world.roll || 0) - START_X) / (world.pipe ? 12.2 : 6.2), 0, 99))}% of the way. New leaf to try this stretch again.`, 600);
    }
  }
  let shown = '';
  function score() {
    const goal = store.get('best.' + here().key + (here().key === 'tunnel' ? '.4' : '')), sep = '  \u00b7  ';
    const text = [here().name, clock(run.stageTime), goal ? 'best ' + clock(goal) : ''].filter(Boolean).join(sep) + '\n'
      + [trip.stage + ' of ' + STAGES.length, run.bugs ? count(run.bugs) : '', run.points ? run.points.toLocaleString('en-GB') + ' points' : '', !run.over && !run.moving && quick() ? 'speed +' + quick().toLocaleString('en-GB') : ''].filter(Boolean).join(sep);
    if (text !== shown) $('#score').textContent = shown = text;
  }
  function coach(f) {
    if (f.state !== 'afloat') return;
    if (world.pipe) { if (f.th !== undefined && f.x > 200 && !f.hurt && world.ready()) tellOnce('loop', mouse.touch ? 'Slide right to a gold end just as the ring closes. The later you leap, the more it scores.' : 'Steer over a gold edge just as the ring closes. The later you leap, the more it scores.', 7); else if (f.x > 290) tellOnce('surge', mouse.touch ? 'Tap the water behind the leaf for a burst of speed.' : 'Right click behind the leaf for a burst of speed.', 5); return; }
    const cue = world.cue();
    if (cue && cue.t < 1.8) tellOnce(cue.kind, cue.kind === 'wave' ? 'Here comes a breaker. Tap by the leaf as the ring closes to jump it.' : cue.kind === 'wheel' ? 'Tap by the leaf just as the ring closes to spin off the wheel.' : 'Same again to hop the side drain.', 5);
    if (f.stuck > 2.5) tellOnce('stuck' + trip.stage, 'Stuck? Tap just behind it for a wave, or push it with your finger.', 7);
    else if (world.rushing && f.age > 7 && f.x > 60 && f.stuck < 1) tellOnce('splash', 'Tap the water behind the leaf to send a wave. Too close soaks it.', 7);
    else if (f.age > 28) tellOnce('bugs', 'Ladybirds want a lift. Carve the path past them.', 6);
    else if (f.age > 42) tellOnce('deep', 'One clean stroke runs fastest. Dig too deep and the water drags.', 7);
    if (f.soak > 0.6) tellOnce('soak', 'It is waterlogged and riding low. Let it dry out a bit.', 5);
    if (world.flowTime > world.ebbStart() + 5) tellOnce('dry' + trip.stage, 'The rain has stopped. The stream is going down.', 6);
  }

  function update(dt) {
    hands(dt);
    world.step(dt);
    if (!run.asked && launch()) { run.asked = true; if (world.rushing) tell('Tap the ghost leaf to set yours down.', 60); }
    if (run.carry) for (let x = 12; x < 24; x++) if (world.sample(world.h, x, world.centre[x]) > 0.6 && world.dropLeaf(run.carry.kind, x, world.centre[x], run.carry.soak)) { run.carry = null; showBar(); break; }
    bits(dt); weather(dt);
    const f = world.leaf;
    if (f && f.x > 85) dig(); // concrete lets the water run by itself, so the clock starts once the leaf is off
    if (world.rushing && !run.over && !run.moving && (!f || f.state === 'afloat')) { run.time += dt / run.pace; run.stageTime += dt / run.pace; } // real seconds, however fast the water is going
    while (world.events.length) happened(world.events.shift(), f);
    score();
    if (f) coach(f);
    const pan = ((keys.arrowright || keys.d || keys.arrowdown || keys.s) ? 1 : 0) - ((keys.arrowleft || keys.a || keys.arrowup || keys.w) ? 1 : 0);
    if (pan) { view.look += pan * 130 * dt; view.lookHold = 2; }
    // Hold still while the hands are busy, unless the leaf is getting away.
    if ((view.lookHold -= dt) < 0 && !mouse.down) view.look *= Math.exp(-1.6 * dt);
    const half = Math.min(view.w / Math.abs(view.m[0] || 1e-9), view.h / Math.abs(view.m[1] || 1e-9)) / view.scale / 2;
    const ahead = half * (!view.portrait ? 0.5 : world.pipe ? 0.4 : 0.34); // upright, the leaf rides clear below the words
    const base = f ? f.x + ahead + (world.pipe ? f.vx / 2.6 : 0) : 60; // plenty of room ahead to carve
    view.look = clamp(view.look, -base, L - base);
    const lo = Math.min(half + 5, view.portrait ? 38 + ahead : L / 2, L / 2), hi = Math.max((world.goal ? L + (view.portrait ? 24 : 0) : 709) - half - 1, L / 2); // not past the end of the sea
    const goal = clamp(base + view.look, lo, hi);
    const away = f ? Math.abs(f.x - view.x) > half * 0.78 : false;
    view.x += (goal - view.x) * (1 - Math.exp(-(mouse.down && mouse.mode && !away && !pan && !world.pipe ? 0.9 : 2.6) * dt));
    view.x = clamp(view.x, lo, hi);
    const side = (view.portrait ? view.w : view.h) / view.scale / 2, wy = f && !world.pipe ? f.y : world.centre[clamp(Math.round(view.x), 0, L - 1)];
    const wide = view.lift ? 60 : Math.max(0, W / 2 - side); // how far the view may slide across
    view.y += (clamp(wy, W / 2 - wide, W / 2 + wide) - view.y) * (1 - Math.exp(-(mouse.down && mouse.mode ? 0.3 : 2) * dt));
    if (sayTimer > 0 && (sayTimer -= dt) <= 0) say.style.opacity = 0;
  }

  let last = performance.now(), owed = 0, slow = 0, seen = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    // If this device struggles, draw the land a little softer rather than stutter.
    const gap = now - last;
    if (gap < 200 && !run.moving) { slow += gap; if (++seen === 90) { if (slow / seen > 21 && view.quality > 0.55) { view.quality *= 0.82; resize(); } slow = seen = 0; } }
    // It starts at a stroll. Once you dig, everything speeds up, and each stage is more frantic than the last.
    run.pace += ((!world.rushing ? 1 : world.pipe ? 1.2 : 1.2 + 0.08 * trip.stage) - run.pace) * 0.03;
    owed = Math.min(owed + (now - last) / 1000 * run.pace, 0.055 * run.pace); last = now; // keeps full speed down to about 20 frames a second
    const n = Math.floor(owed / LC.DT);
    if (n > 0) { owed -= n * LC.DT; update(n * LC.DT); mixSound(n * LC.DT); }
    view.shake = (view.shake || 0) * 0.86; const jolt = view.shake > 0.05 ? view.shake * 2.2 * Math.sin(now * 0.09) : 0;
    view.y += jolt; renderer.draw(world, view); drawTop(); view.y -= jolt;
  }
  resize(); world.release(); lookAtStart(); showBar(); choose(); score();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js'); // plays without signal
  requestAnimationFrame(frame);

  LC.debug = { get tune() { return tune; }, get audio() { return audio; }, get world() { return world; }, view, run, leaf3d, update, draw: () => { renderer.draw(world, view); drawTop(); } };
})();
