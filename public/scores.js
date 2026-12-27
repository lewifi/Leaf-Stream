// The top 20, and the three letters you go by. You pick them when you first arrive, or later, and the
// board makes them yours for good at your first finished run. Until then they are only a wish (me.wish).
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const dialog = $('#board'), form = $('#sign'), input = $('#letters'), note = $('#note'), rows = $('#rows'), mineEl = $('#mine');
  const read = k => { try { return JSON.parse(localStorage.getItem('leafcreek.' + k)); } catch { return null; } };
  const write = (k, v) => { try { v === null ? localStorage.removeItem('leafcreek.' + k) : localStorage.setItem('leafcreek.' + k, JSON.stringify(v)); } catch { /* private mode */ } };
  const uuid = () => { const b = crypto.getRandomValues(new Uint8Array(16)); return [...b].map((v, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + v.toString(16).padStart(2, '0')).join(''); };
  let me = read('player') || { key: uuid(), name: null };
  if (!me.name) write('player', me);
  let waiting = read('unsent'), busy = false; // a finished run the board has not heard about yet
  const clock = t => { const d = Math.floor(t * 10); return Math.floor(d / 600) + ':' + String(Math.floor(d / 10) % 60).padStart(2, '0') + '.' + d % 10; };
  const better = (a, b) => !b || a.points > b.points || (a.points === b.points && a.time < b.time);

  const cell = (text, cls) => { const s = document.createElement('span'); s.textContent = text; if (cls) s.className = cls; return s; };
  function row(rank, p, you) {
    const li = document.createElement('li'); if (you) li.className = 'you';
    li.append(cell(rank), cell(p.name, 'who'), cell(p.points.toLocaleString('en-GB')), cell(clock(p.time)));
    return li;
  }
  // The button on the first screen says who there is to beat, so nobody has to go looking for the board.
  function tease({ top, you }) {
    const n = p => p.points.toLocaleString('en-GB'), first = top[0];
    $('#best').textContent = !first ? 'Top 20: nobody yet' : you && you.rank === 1 ? `Top score: you, ${n(you)}` : `Top score: ${first.name} ${n(first)}`;
    $('#target').textContent = $('#best').textContent;
    $('#chase').textContent = !you ? 'Complete all 5 levels to get on the board' : you.rank === 1 ? 'See who is chasing you' : `You are number ${you.rank.toLocaleString('en-GB')} with ${n(you)}`;
    $('#prize').textContent = you && you.rank === 1 ? 'Yours to defend.' : $('#chase').textContent;
  }
  function show(data) {
    tease(data);
    rows.replaceChildren(...data.top.map((p, i) => row(i + 1, p, p.name === me.name)));
    if (!data.top.length) rows.append(cell('Nobody yet. Complete all 5 levels and the top spot is yours.', 'empty'));
    const outside = data.you && data.you.rank > 20;
    mineEl.replaceChildren(...outside ? [row(data.you.rank, data.you, true)] : []);
  }
  async function load() {
    try {
      const r = await fetch('/api/scores' + (me.name ? '?name=' + me.name : ''));
      if (!r.ok) throw 0;
      show(await r.json());
    } catch { if (!rows.children.length) rows.replaceChildren(cell('No signal, so no scores just now.', 'empty')); }
  }
  const troubles = {
    taken: 'Someone already has those letters. Try another three.', rude: 'Not those three. Try another.', name: 'Three letters, A to Z.',
    slow: 'Too many tries. Give it a minute.', bad: 'The board would not take that run.',
  };
  async function send(name) {
    if (busy || !waiting) return false;
    busy = true;
    const run = waiting;
    try {
      const r = await fetch('/api/scores', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: me.key, name: me.name || name || me.wish, points: run.points, time: run.time }) });
      const data = await r.json();
      if (!r.ok) {
        note.textContent = troubles[data.error] || 'That did not go through. Your run is kept.';
        if (data.error === 'bad') { write('unsent', waiting = null); form.hidden = true; }
        if (/taken|rude|name/.test(data.error)) { me = { key: me.key, name: null }; write('player', me); form.hidden = false; input.value = ''; } // the board does not know this phone yet
        return false;
      }
      me = { key: me.key, name: data.you.name }; write('player', me);
      if (waiting === run) write('unsent', waiting = null);
      form.hidden = true;
      note.textContent = `${data.you.name}, you are number ${data.you.rank.toLocaleString('en-GB')}.`;
      show(data);
      return true;
    } catch { note.textContent = 'No signal. Your run is kept, and goes up next time.'; return false; } finally { busy = false; }
  }
  async function open(text) {
    note.textContent = text || (me.name ? `You are ${me.name}.` : me.wish ? `You are ${me.wish}. Complete all 5 levels to get on the board.` : waiting ? 'Your last run is waiting for a name.' : 'Complete all 5 levels to get on the board.');
    form.hidden = !!me.name || !!(waiting && me.wish);
    input.value = me.wish || '';
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    if (waiting && (me.name || me.wish)) { if (!await send()) load(); } else load();
  }
  // Another tab may have signed up already.
  addEventListener('storage', e => { if (e.key === 'leafcreek.player') { const p = read('player'); if (p && p.key) me = p; } });
  for (const el of [input, $('#first')]) el.addEventListener('input', () => { el.value = el.value.toUpperCase().replace(/[^A-Z]/g, ''); });
  // Asks whether three letters are free and remembers them. Says what is wrong, or nothing if all is well.
  async function wish(name) {
    if (name.length !== 3) return troubles.name;
    try {
      const r = await fetch('/api/name?name=' + name, { signal: AbortSignal.timeout(4000) }), { error } = await r.json();
      if (error) return troubles[error] || troubles.name;
    } catch { /* no signal: the board has the last word when a run goes up */ }
    me = { key: me.key, name: null, wish: name }; write('player', me);
    return '';
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (input.value.length !== 3) { note.textContent = troubles.name; return; }
    input.blur();
    if (waiting) send(input.value);
    else wish(input.value).then(wrong => { note.textContent = wrong || `You are ${me.wish}. Complete all 5 levels to get on the board.`; });
  });
  $('#shut').onclick = () => dialog.close();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  $('#scores').onclick = () => open();

  // The welcome, once per phone. Anyone who already has a name sees it too, without the question.
  const hello = $('#hello');
  let asking = false;
  $('#start').addEventListener('submit', async e => {
    e.preventDefault();
    if (asking) return;
    const name = $('#first').value;
    if (!me.name && name) {
      asking = true; $('#play').textContent = 'One moment';
      const wrong = await wish(name);
      asking = false; $('#play').textContent = 'Play';
      if (wrong) { $('#oops').textContent = wrong; return; }
    }
    hello.close();
    if (waiting && me.wish) send(); // a run from before that never got a name
  });
  hello.addEventListener('close', () => write('hello', 1));
  if (!read('hello')) { $('#naming').hidden = !!me.name; $('#first').value = me.wish || ''; hello.showModal(); }

  if (waiting && (me.name || me.wish)) send().then(ok => ok || load()); else load();

  LC.scores = {
    get open() { return dialog.open || hello.open; },
    finish(run) {
      run = { points: run.points, time: Math.round(run.time * 100) / 100 };
      if (better(run, waiting)) write('unsent', waiting = run);
      open(`${run.points.toLocaleString('en-GB')} points in ${clock(run.time)}.`);
    },
  };
})();
