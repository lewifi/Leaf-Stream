// The top 20, and the three letters you go by. You pick them once, after your first finished run, and they stay.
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
    $('#chase').textContent = !you ? 'Complete all 5 levels to get on the board' : you.rank === 1 ? 'See who is chasing you' : `You are number ${you.rank.toLocaleString('en-GB')} with ${n(you)}`;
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
      const r = await fetch('/api/scores', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: me.key, name: me.name || name, points: run.points, time: run.time }) });
      const data = await r.json();
      if (!r.ok) {
        note.textContent = troubles[data.error] || 'That did not go through. Your run is kept.';
        if (data.error === 'bad') { write('unsent', waiting = null); form.hidden = true; }
        if (/taken|rude|name/.test(data.error)) { me = { key: me.key, name: null }; write('player', me); form.hidden = false; } // the board does not know this phone yet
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
    note.textContent = text || (me.name ? `You are ${me.name}.` : waiting ? 'Your last run is waiting for a name.' : 'Complete all 5 levels to get on the board.');
    form.hidden = !!me.name || !waiting;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    if (waiting && me.name) { if (!await send()) load(); } else load();
  }
  // Another tab may have signed up already.
  addEventListener('storage', e => { if (e.key === 'leafcreek.player') { const p = read('player'); if (p && p.key) me = p; } });
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (input.value.length !== 3) { note.textContent = troubles.name; return; }
    input.blur(); send(input.value);
  });
  $('#shut').onclick = () => dialog.close();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  $('#scores').onclick = () => open();
  if (waiting && me.name) send().then(ok => ok || load()); else load();

  LC.scores = {
    get open() { return dialog.open; },
    finish(run) {
      run = { points: run.points, time: Math.round(run.time * 100) / 100 };
      if (better(run, waiting)) write('unsent', waiting = run);
      open(`${run.points.toLocaleString('en-GB')} points in ${clock(run.time)}.`);
    },
  };
})();
