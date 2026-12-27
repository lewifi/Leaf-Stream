// The scoreboard. Everything else on leafstream.ephix.net is a static file and never reaches this.
const RUDE = new Set('ASS CNT COC COK CUM CUN CUK DIC DIK DCK FAG FAP FCK FGT FUC FUK FUX FUQ FVK GOK JAP JIZ KKK KNT KOK KUM KYK KYS NAZ NGA NGR NIG NGG PAK PIS PKI RAP SEX SHT SLT SPC SPK TIT TWT VAG WOG WOP'.split(' '));
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

async function fingerprint(key) { // the database never holds the key itself
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function board(db, mine) {
  const { results } = await db.prepare('SELECT name, points, time FROM players ORDER BY points DESC, time ASC LIMIT 20').all();
  if (!mine) return { top: results };
  const { ahead } = await db.prepare('SELECT COUNT(*) AS ahead FROM players WHERE points > ?1 OR (points = ?1 AND time < ?2)').bind(mine.points, mine.time).first();
  return { top: results, you: { name: mine.name, points: mine.points, time: mine.time, rank: ahead + 1 } };
}

async function post(request, env) {
  const url = new URL(request.url), origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ error: 'elsewhere' }, 403);
  const { success } = await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return json({ error: 'slow' }, 429);
  if (Number(request.headers.get('content-length')) > 1000) return json({ error: 'bad' }, 400);
  let sent;
  try { sent = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const { key, points, time } = sent || {};
  if (typeof key !== 'string' || !/^[0-9a-f-]{36}$/.test(key)) return json({ error: 'bad' }, 400);
  // Only runs that could have happened: points come in hundreds, and nobody gets five stages done in a minute.
  if (!Number.isInteger(points) || points < 0 || points > 60000 || points % 100 || typeof time !== 'number' || !(time >= 60 && time < 360000)) return json({ error: 'bad' }, 400);

  const db = env.DB, print = await fingerprint(key), now = Math.floor(Date.now() / 1000);
  const find = () => db.prepare('SELECT name, points, time FROM players WHERE key = ?').bind(print).first();
  let mine = await find();
  if (!mine) { // first finished run: the letters are theirs from here on
    const name = typeof sent.name === 'string' ? sent.name.toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(name)) return json({ error: 'name' }, 400);
    if (RUDE.has(name)) return json({ error: 'rude' }, 400);
    const { meta } = await db.prepare('INSERT INTO players (name, key, points, time, seen) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(name, print, points, time, now).run();
    mine = await find();
    if (!mine) return json({ error: 'taken' }, 409);
    if (meta.changes) return json(await board(db, mine));
  }
  // The name sent along with a known key is ignored: one phone, one name.
  await db.prepare(`UPDATE players SET runs = runs + 1, seen = ?4,
      time = CASE WHEN ?2 > points THEN ?3 WHEN ?2 = points THEN MIN(time, ?3) ELSE time END,
      points = MAX(points, ?2) WHERE key = ?1`).bind(print, points, time, now).run();
  return json(await board(db, await find()));
}

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/api/scores' && request.method === 'GET') {
      const name = (searchParams.get('name') || '').toUpperCase();
      const mine = /^[A-Z]{3}$/.test(name) ? await env.DB.prepare('SELECT name, points, time FROM players WHERE name = ?').bind(name).first() : null;
      return json(await board(env.DB, mine));
    }
    if (pathname === '/api/name' && request.method === 'GET') { // are these letters free? Nothing is held until a run is finished
      const name = (searchParams.get('name') || '').toUpperCase();
      if (!/^[A-Z]{3}$/.test(name)) return json({ error: 'name' });
      if (RUDE.has(name)) return json({ error: 'rude' });
      return json(await env.DB.prepare('SELECT 1 FROM players WHERE name = ?').bind(name).first() ? { error: 'taken' } : {});
    }
    if (pathname === '/api/scores' && request.method === 'POST') return post(request, env);
    return new Response('Not found', { status: 404 });
  },
};
