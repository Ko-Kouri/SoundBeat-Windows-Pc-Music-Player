
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeImage, net, session } = require('electron');

/* Use Chromium's network stack: it follows the Windows proxy / VPN settings and its own DNS, unlike Node's fetch */
globalThis.fetch = (u, o) => net.fetch(u, o);
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const { pathToFileURL, fileURLToPath } = require('url');
const mm = require('music-metadata');

const EXT = /\.(mp3|flac|wav|m4a|ogg|aac)$/i;
const UD = () => app.getPath('userData');
const sha = s => crypto.createHash('sha1').update(s).digest('hex');

const rj = f => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    return null;
  }
};

const wj = (f, o) => {
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(o));
  } catch (e) {}
};

function scan(d, out = []) {
  let es = [];

  try {
    es = fs.readdirSync(d, { withFileTypes: true });
  } catch (e) {}

  for (const e of es) {
    const p = path.join(d, e.name);

    if (e.isDirectory()) {
      scan(p, out);
    } else if (EXT.test(e.name)) {
      out.push(p);
    }
  }

  return out;
}

const clean = s =>
  String(s || '')
    .replace(/[\(\[].*?[\)\]]/g, ' ')
    .replace(/official|lyrics?|video|audio|\bhd\b|\bhq\b/gi, ' ')
    .replace(/_+/g, ' ')
    .replace(/^\d+\s*[-.]?\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

async function j(u) {
  try {
    const r = await fetch(u, {
      headers: { 'User-Agent': 'SoundBeat/1.0' },
      signal: AbortSignal.timeout(15000)
    });

    return r.ok ? await r.json() : null;
  } catch (e) {
    return null;
  }
}

/* ---------- File dialogs ---------- */

ipcMain.handle('open', async () => {
  const r = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{
      name: 'Audio',
      extensions: ['mp3', 'flac', 'wav', 'm4a', 'ogg', 'aac']
    }]
  });

  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('folder', async () => {
  const r = await dialog.showOpenDialog({
    properties: ['openDirectory']
  });

  return r.canceled ? [] : scan(r.filePaths[0]);
});

ipcMain.handle('exist', (_, ps) =>
  Array.isArray(ps) ? ps.filter(p => fs.existsSync(p)) : []
);

/* ---------- Metadata ---------- */

let MC = null;
let mT;

const MF = () => path.join(UD(), 'meta.json');
const mc = () => MC || (MC = rj(MF()) || {});

const mSave = () => {
  clearTimeout(mT);
  mT = setTimeout(() => wj(MF(), MC), 1500);
};

function folderCover(p) {
  const d = path.dirname(p);

  for (const n of ['cover', 'folder', 'front', 'album', 'albumart']) {
    for (const e of ['jpg', 'jpeg', 'png', 'webp']) {
      const f = path.join(d, n + '.' + e);

      if (fs.existsSync(f)) {
        return pathToFileURL(f).href;
      }
    }
  }

  return null;
}

ipcMain.handle('meta', async (_, p) => {
  let st;

  try {
    st = fs.statSync(p);
  } catch (e) {
    return {};
  }

  const C = mc();
  const c0 = C[p];

  if (c0 && c0.mt === st.mtimeMs) {
    return c0;
  }

  try {
    const m = await mm.parseFile(p);
    const c = m.common;
    const pic = c.picture && c.picture[0];

    let cover = null;

    if (pic) {
      const ext = ((pic.format || 'image/jpeg').split('/')[1] || 'jpg')
        .replace('jpeg', 'jpg');

      const f = path.join(
        UD(),
        'covers',
        crypto.createHash('sha1').update(pic.data).digest('hex') + '.' + ext
      );

      if (!fs.existsSync(f)) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(pic.data));
      }

      cover = pathToFileURL(f).href;
    } else {
      cover = folderCover(p);
    }

    const r = {
      mt: st.mtimeMs,
      title: c.title,
      artist: c.artist,
      album: c.album,
      albumArtist: c.albumartist,
      year: c.year,
      no: c.track && c.track.no,
      disc: c.disk && c.disk.no,
      genre: (c.genre || [])[0],
      duration: m.format.duration,
      cover
    };

    C[p] = r;
    mSave();

    return r;
  } catch (e) {
    const r = {
      mt: st.mtimeMs,
      cover: folderCover(p)
    };

    C[p] = r;
    mSave();

    return r;
  }
});

/* ---------- Lyrics ---------- */

const LD = () => path.join(UD(), 'lyrics');
const nk = (ar, t) =>
  'at:' + clean(ar).toLowerCase() + '|' + clean(t).toLowerCase();

const lf = k => path.join(LD(), sha(k) + '.json');

const lget = (p, ar, t) =>
  rj(lf(p)) || (ar && t ? rj(lf(nk(ar, t))) : null);

function lset(p, ar, t, o) {
  wj(lf(p), o);
  wj(lf(nk(ar, t)), o);
}

async function lrcOnline(artist, title, dur) {
  const B = 'https://lrclib.net/api/';
  const q = o => new URLSearchParams(o).toString();

  const t = clean(title);
  const ar = artist === 'Unknown' ? '' : clean(artist);

  const d = ar && await j(
    B + 'get?' + q({
      artist_name: ar,
      track_name: t,
      ...(dur ? { duration: Math.round(dur) } : {})
    })
  );

  if (d && (d.syncedLyrics || d.plainLyrics)) {
    return {
      synced: d.syncedLyrics,
      plain: d.plainLyrics
    };
  }

  for (const u of [
    ar && 'search?' + q({ track_name: t, artist_name: ar }),
    'search?' + q({ q: (ar + ' ' + t).trim() }),
    'search?' + q({ q: t })
  ]) {
    if (!u) continue;

    const l = await j(B + u);

    if (Array.isArray(l)) {
      const s = l.find(x => x.syncedLyrics) ||
                l.find(x => x.plainLyrics);

      if (s) {
        return {
          synced: s.syncedLyrics,
          plain: s.plainLyrics
        };
      }
    }
  }

  return null;
}

const UA = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
};

const ent = s =>
  s.replace(/&amp;/g, '&')
   .replace(/&lt;/g, '<')
   .replace(/&gt;/g, '>')
   .replace(/&quot;/g, '"')
   .replace(/&#x27;|&#39;|&apos;/g, "'")
   .replace(/&nbsp;/g, ' ')
   .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
   .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d));

/* ---------- Genius (structure-aware) ---------- */
const gTok = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 1);
const gOvl = (a, b) => { if (!a.length) return 0; const B = new Set(b); return a.filter(x => B.has(x)).length / a.length; };

/* simplified title: drops feat./prod./"- Single"/brackets so the search matches Genius naming */
const gSimple = s => clean(s)
  .replace(/\s[-–—]\s.*$/, ' ')
  .replace(/\b(feat|ft|featuring|prod|produced)\b\.?.*$/i, ' ')
  .replace(/\s+/g, ' ').trim();

/* [innerStart, innerEnd, endAfterClose] of the balanced <div> that starts at index `start` */
function divSpan(h, start) {
  const re = /<div\b|<\/div>/g;
  re.lastIndex = start;
  let d = 0, m, a = -1;
  while ((m = re.exec(h))) {
    if (m[0] === '</div>') { if (--d === 0) return [a, m.index, m.index + 6]; }
    else { if (d === 0) a = h.indexOf('>', m.index) + 1; d++; }
  }
  return [a, h.length, h.length];
}

function geniusText(h) {
  const starts = [...h.matchAll(/<div\b[^>]*data-lyrics-container="true"[^>]*>/g)].map(x => x.index);
  const parts = [];

  for (const s of starts) {
    const [a, b] = divSpan(h, s);
    let inner = h.slice(a, b), g;

    while ((g = /<div\b[^>]*data-exclude-from-selection="true"[^>]*>/.exec(inner))) {
      inner = inner.slice(0, g.index) + inner.slice(divSpan(inner, g.index)[2]);
    }
    parts.push(inner);
  }

  if (!parts.length) return null;

  let lines = ent(parts.join('\n\n').replace(/<\/div>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).split('\n').map(x => x.replace(/\s+$/, ''));

  /* header / footer text that Genius puts around the lyrics */
  while (lines.length && (!lines[0].trim() || /^\d+\s+contributors?/i.test(lines[0].trim()) || /^translations?$/i.test(lines[0].trim()) || (/\blyrics$/i.test(lines[0].trim()) && lines[0].length < 90))) lines.shift();
  while (lines.length && (!lines[lines.length - 1].trim() || /^(\d*\s*)?embed$/i.test(lines[lines.length - 1].trim()) || /^you might also like/i.test(lines[lines.length - 1].trim()))) lines.pop();

  const txt = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return txt.length > 20 ? txt : null;
}

async function geniusSearch(q) {
  for (const u of ['https://genius.com/api/search/song?per_page=10&q=', 'https://genius.com/api/search/multi?per_page=10&q=']) {
    try {
      const r = await fetch(u + encodeURIComponent(q), { headers: { ...UA, Accept: 'application/json', 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const d = await r.json();
      const hits = ((d.response && d.response.sections) || []).flatMap(s => s.hits || [])
        .filter(h => !h.type || h.type === 'song').map(h => h.result).filter(x => x && x.url);
      if (hits.length) return hits;
    } catch (e) {}
  }
  return [];
}

async function genius(artist, title) {
  try {
    const ar = artist === 'Unknown' ? '' : clean(artist);
    const t1 = clean(title), t2 = gSimple(title);
    const qs = [...new Set([(ar + ' ' + t2).trim(), (ar + ' ' + t1).trim(), t2, t1].filter(Boolean))].slice(0, 3);
    const wt = gTok(t2 || t1), wa = gTok(ar);
    const seen = new Set();
    let cand = [];

    for (const q of qs) {
      for (const h of await geniusSearch(q)) {
        if (seen.has(h.url)) continue;
        seen.add(h.url);
        const art = h.primary_artist ? h.primary_artist.name : '';
        const full = gTok(h.full_title || h.title || '');
        let score = 2 * gOvl(wt, full) + (wa.length ? gOvl(wa, gTok(art + ' ' + (h.full_title || ''))) : 0);
        if (/genius|translation|romanization|tradu/i.test(art)) score -= 1.5;      /* skip translation pages */
        if (h.lyrics_state && h.lyrics_state !== 'complete') score -= 1;
        cand.push({ url: h.url, score });
      }
      if (cand.some(c => c.score >= 2)) break;                                      /* good match found, stop searching */
    }

    cand = cand.filter(c => c.score >= 1).sort((a, b) => b.score - a.score).slice(0, 3);

    for (const c of cand) {
      try {
        const r = await fetch(c.url, { headers: { ...UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) continue;
        const txt = geniusText(await r.text());
        if (txt) return txt;
      } catch (e) {}
    }
  } catch (e) {}
  return null;
}


/* ---------- Lyric sources (10) ---------- */
async function neteaseLyrics(ar, t) {
  const q = ((ar === 'Unknown' ? '' : clean(ar)) + ' ' + clean(t)).trim();
  const s = await j('https://music.163.com/api/search/get?type=1&limit=5&s=' + encodeURIComponent(q));
  const id = s && s.result && s.result.songs && s.result.songs[0] && s.result.songs[0].id;
  if (!id) return null;
  const l = await j('https://music.163.com/api/song/lyric?lv=1&kv=1&tv=-1&id=' + id);
  const x = l && l.lrc && l.lrc.lyric;
  if (!x || x.length < 20) return null;
  return /\[\d+:\d+/.test(x) ? { synced: x } : { plain: x };
}

async function ovhLyrics(ar, t) {
  if (!ar || ar === 'Unknown') return null;
  const d = await j('https://api.lyrics.ovh/v1/' + encodeURIComponent(clean(ar)) + '/' + encodeURIComponent(clean(t)));
  return d && d.lyrics && d.lyrics.length > 20 ? { plain: d.lyrics.trim() } : null;
}

/* finds the block of short lines that looks like lyrics inside any page */
function pickLyrics(h) {
  h = h.replace(/<(script|style|nav|header|footer|noscript|aside)[\s\S]*?<\/\1>/gi, '')
       .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n');
  const lines = ent(h.replace(/<[^>]+>/g, '')).split('\n').map(x => x.trim());
  const score = r => { const n = r.filter(Boolean); if (n.length < 8) return 0; const avg = n.reduce((a, b) => a + b.length, 0) / n.length; return avg >= 16 ? n.length : n.length * 0.3; };
  let best = [], cur = [], blank = 0;
  const flush = () => { if (score(cur) > score(best)) best = cur; cur = []; blank = 0; };
  for (const l of lines) {
    if (!l) { if (cur.length && ++blank <= 3) cur.push(''); else if (!cur.length) blank = 0; else flush(); }
    else if (l.length <= 90) { cur.push(l); blank = 0; }
    else flush();
  }
  flush();
  return score(best) ? best.join('\n').trim() : null;
}

/* Persian pages often keep the whole text in one paragraph under a "متن آهنگ" heading */
function pickPersian(h) {
  h = h.replace(/<(script|style|nav|header|footer|noscript|aside)[\s\S]*?<\/\1>/gi, '')
       .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n');
  const lines = ent(h.replace(/<[^>]+>/g, '')).split('\n').map(x => x.trim());
  const stop = /(دانلود|دیدگاه|ارسال نظر|مطالب مرتبط|پیشنهاد|کپی|اشتراک|برچسب)/;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.length < 70 && /متن|تکست|ترانه/.test(l) && /آهنگ|ترانه|موزیک|ترانه/.test(l)) {
      const out = [];
      for (let k = i + 1; k < lines.length && out.length < 120; k++) {
        if (stop.test(lines[k]) && lines[k].length < 80) break;
        out.push(lines[k]);
      }
      while (out.length && (!out[0] || /^(تگ|برچسب|دسته)/.test(out[0]))) out.shift();
      const n = out.filter(Boolean);
      if (n.length >= 4 && n.join('').length > 150) return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    }
  }
  return null;
}

async function ddgFind(domain, q) {
  try {
    const r = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent('site:' + domain + ' ' + q), { headers: UA, signal: AbortSignal.timeout(15000) });
    return [...(await r.text()).matchAll(/uddg=([^&"']+)/g)].map(x => decodeURIComponent(x[1])).filter(u => u.includes(domain));
  } catch (e) { return []; }
}

/* the site's own search page (most Persian lyric sites are WordPress: /?s=...) */
async function siteSearch(domain, q, words) {
  try {
    const base = 'https://' + domain;
    const h = await (await fetch(base + '/?s=' + encodeURIComponent(q), { headers: UA, signal: AbortSignal.timeout(15000) })).text();
    const out = new Map();

    for (const m of h.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      let u;
      try { u = new URL(m[1], base); } catch (e) { continue; }
      if (!u.hostname.endsWith(domain) || u.pathname.length < 4) continue;
      if (/[?&]s=|\/(category|tag|genre|page|author|feed|wp-|singer|artist)\b/i.test(u.href)) continue;
      let slug = u.pathname;
      try { slug = decodeURIComponent(u.pathname); } catch (e) {}
      const sc = gOvl(words, gTok(slug + ' ' + ent(m[2].replace(/<[^>]+>/g, ' '))));
      if (sc >= 0.5 && sc > (out.get(u.href) || 0)) out.set(u.href, sc);
    }
    return [...out.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  } catch (e) { return []; }
}

async function webLyrics(domain, ar, t, loose) {
  const title = gSimple(t) || clean(t);
  const a = ar === 'Unknown' ? '' : clean(ar);
  const w = gTok(title);
  const urls = loose ? await siteSearch(domain, title, w) : [];

  for (const u of await ddgFind(domain, `${a} ${title} ${loose ? 'متن آهنگ' : 'lyrics'}`)) {
    let slug = '';
    try { slug = decodeURIComponent(new URL(u).pathname); } catch (e) {}
    const st = gTok(slug);
    if (st.length < 2 || gOvl(w, st) >= 0.34) urls.push(u);
  }

  for (const u of [...new Set(urls)].slice(0, 3)) {
    try {
      const h = await (await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000) })).text();
      const p = pickLyrics(h) || (loose ? pickPersian(h) : null);
      if (p) return { plain: p };
    } catch (e) {}
  }
  return null;
}

const SITES = [
  { id: 'lrclib', f: (a, t, d) => lrcOnline(a, t, d) },
  { id: 'netease', f: neteaseLyrics },
  { id: 'genius', f: async (a, t) => { const g = await genius(a, t); return g ? { plain: g } : null; } },
  { id: 'lyricsovh', f: ovhLyrics },
  { id: 'textmaker', d: 'textmaker.ir', loose: 1 },
  { id: 'mustext', d: 'mustext.net', loose: 1 },
  { id: 'psymusic', d: 'psymusic.ir', loose: 1 },
  { id: 'ahaang', d: 'ahaang.com', loose: 1 },
  { id: 'radiojavan', d: 'radiojavan.com', loose: 1 },
  { id: 'rasaneh3', d: 'rasaneh3.ir', loose: 1 },
  { id: 'lyricstranslate', d: 'lyricstranslate.com' },
  { id: 'azlyrics', d: 'azlyrics.com' },
  { id: 'lyricscom', d: 'lyrics.com' },
  { id: 'songlyrics', d: 'songlyrics.com' }
];

async function fetchOnline(artist, title, dur, site) {
  const list = site && site !== 'auto' ? SITES.filter(s => s.id === site) : SITES;
  let plain = null;

  for (const [i, s] of list.entries()) {
    let r = null;
    try { r = await (s.f ? s.f(artist, title, dur) : webLyrics(s.d, artist, title, s.loose)); } catch (e) {}
    if (r && r.synced) return { ...r, site: s.id };
    if (r && r.plain && !plain) plain = { ...r, site: s.id };
    if (plain && (i >= 1 || list.length === 1)) return plain;
  }

  return plain;
}

ipcMain.handle('lyrics', async (_, p, artist, title, dur, o = {}) => {
  const c = lget(p, artist, title);

  if (c && (c.synced || c.plain)) {
    return {
      synced: c.synced,
      plain: c.plain,
      src: c.src || 'cache'
    };
  }

  try {
    return {
      synced: fs.readFileSync(
        p.replace(/\.[^.]+$/, '.lrc'),
        'utf8'
      ),
      src: 'file'
    };
  } catch (e) {}

  if (o.offline) return null;

  const r = await fetchOnline(artist, title, dur, o.site);

  if (r && (r.synced || r.plain)) {
    if (o.save !== false) {
      lset(p, artist, title, {
        synced: r.synced || '',
        plain: r.plain || '',
        src: 'online',
        at: Date.now()
      });
    }

    return {
      ...r,
      src: 'online'
    };
  }

  return null;
});

ipcMain.handle('lyrics-online', (_, p, artist, title, dur, site) =>
  fetchOnline(artist, title, dur, site)
);

ipcMain.handle('lyrics-save', (_, p, artist, title, o) => {
  lset(p, artist, title, {
    synced: o.synced || '',
    plain: o.plain || '',
    src: 'custom',
    at: Date.now()
  });

  return true;
});

ipcMain.handle('lyrics-del', (_, p, artist, title) => {
  for (const k of [p, nk(artist, title)]) {
    try {
      fs.unlinkSync(lf(k));
    } catch (e) {}
  }

  return true;
});

ipcMain.handle('lyrics-stats', () => {
  try {
    return Math.floor(fs.readdirSync(LD()).length / 2);
  } catch (e) {
    return 0;
  }
});

ipcMain.handle('lyrics-clear', () => {
  try {
    for (const f of fs.readdirSync(LD())) {
      fs.unlinkSync(path.join(LD(), f));
    }
  } catch (e) {}

  return true;
});

/* ---------- Spotify ---------- */

const SF = () => path.join(UD(), 'spotify.json');

let sp = null;

const spg = () => sp || (sp = rj(SF()) || {});

const DEFAULT_CLIENT_ID = '';

const SPORT = 8888;
const REDIR = `http://127.0.0.1:${SPORT}/callback`;

const SCOPES =
  'user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private user-library-read streaming';

async function tokenReq(body) {
  try {
    const r = await fetch(
      'https://accounts.spotify.com/api/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams(body).toString(),
        signal: AbortSignal.timeout(15000)
      }
    );

    return await r.json();
  } catch (e) {
    return { error: 'network' };
  }
}

async function spToken() {
  const s = spg();

  if (!s.refresh) return null;

  if (s.access && Date.now() < s.exp) {
    return s.access;
  }

  const t = await tokenReq({
    grant_type: 'refresh_token',
    refresh_token: s.refresh,
    client_id: s.clientId
  });

  if (!t.access_token) return null;

  Object.assign(s, {
    access: t.access_token,
    exp: Date.now() + t.expires_in * 1000 - 60000
  });

  if (t.refresh_token) {
    s.refresh = t.refresh_token;
  }

  wj(SF(), s);

  return s.access;
}

ipcMain.handle('sp-state', () => ({
  connected: !!spg().refresh,
  clientId: spg().clientId || '',
  redirect: REDIR,
  hasDefault: !!DEFAULT_CLIENT_ID
}));

ipcMain.handle('sp-logout', () => {
  sp = {};

  try {
    fs.unlinkSync(SF());
  } catch (e) {}

  return true;
});

ipcMain.handle('sp-token', () => spToken());

ipcMain.handle('sp-login', (_, clientId) =>
  new Promise(res => {
    clientId = String(clientId || '').trim() ||
      DEFAULT_CLIENT_ID ||
      spg().clientId ||
      '';

    if (!clientId) {
      return res({
        error: 'Enter your Spotify Client ID first.'
      });
    }

    const ver = crypto.randomBytes(48).toString('base64url');

    const chal = crypto.createHash('sha256')
      .update(ver)
      .digest('base64url');

    const state = crypto.randomBytes(8).toString('hex');

    let to;

    const srv = http.createServer(async (req, rs) => {
      const u = new URL(req.url, REDIR);

      if (u.pathname !== '/callback') {
        rs.writeHead(404);
        return rs.end();
      }

      const code = u.searchParams.get('code');
      const ok = code && u.searchParams.get('state') === state;

      rs.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8'
      });

      rs.end(
        '<body style="font:18px system-ui;background:#111;color:#fff;display:grid;place-items:center;height:100vh"><p>' +
        (ok
          ? 'Connected. You can close this tab and return to Sound Beat.'
          : 'Connection was cancelled.') +
        '</p></body>'
      );

      clearTimeout(to);
      srv.close();

      if (!ok) {
        return res({
          error: u.searchParams.get('error') || 'Cancelled'
        });
      }

      const t = await tokenReq({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIR,
        client_id: clientId,
        code_verifier: ver
      });

      if (!t.access_token) {
        return res({
          error: t.error_description || t.error || 'Token error'
        });
      }

      sp = {
        clientId,
        access: t.access_token,
        refresh: t.refresh_token,
        exp: Date.now() + t.expires_in * 1000 - 60000
      };

      wj(SF(), sp);

      res({ ok: true });
    });

    srv.on('error', () => {
      res({
        error: 'Port ' + SPORT + ' is busy. Close the program using it and try again.'
      });
    });

    srv.listen(SPORT, '127.0.0.1', () => {
      shell.openExternal(
        'https://accounts.spotify.com/authorize?' +
        new URLSearchParams({
          client_id: clientId,
          response_type: 'code',
          redirect_uri: REDIR,
          scope: SCOPES,
          state,
          code_challenge_method: 'S256',
          code_challenge: chal
        })
      );

      to = setTimeout(() => {
        srv.close();
        res({ error: 'Timed out waiting for login.' });
      }, 180000);
    });
  })
);

ipcMain.handle('sp-api', async (_, method, p, body) => {
  const t = await spToken();

  if (!t) return { status: 401 };

  try {
    const r = await fetch(
      'https://api.spotify.com/v1' + p,
      {
        method,
        headers: {
          Authorization: 'Bearer ' + t,
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000)
      }
    );

    let data = null;

    try {
      data = await r.json();
    } catch (e) {}

    return {
      status: r.status,
      data
    };
  } catch (e) {
    return { status: 0 };
  }
});

/* ---------- SoundCloud ---------- */

const SCF = () => path.join(UD(), 'soundcloud.json');
let sc = null;
const scg = () => sc || (sc = rj(SCF()) || {});
const SCR = 'http://127.0.0.1:8889/callback';

async function scTokenReq(body) {
  try {
    const r = await fetch('https://secure.soundcloud.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(15000)
    });
    return await r.json();
  } catch (e) { return { error: 'network' }; }
}

async function scToken() {
  const s = scg();
  if (!s.refresh) return null;
  if (s.access && Date.now() < s.exp) return s.access;
  const t = await scTokenReq({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId, client_secret: s.secret });
  if (!t.access_token) return null;
  Object.assign(s, { access: t.access_token, exp: Date.now() + t.expires_in * 1000 - 60000 });
  if (t.refresh_token) s.refresh = t.refresh_token;
  wj(SCF(), s);
  return s.access;
}

ipcMain.handle('sc-state', () => ({ connected: !!scg().refresh, clientId: scg().clientId || '', redirect: SCR }));

ipcMain.handle('sc-logout', () => {
  sc = {};
  try { fs.unlinkSync(SCF()); } catch (e) {}
  return true;
});

ipcMain.handle('sc-login', (_, clientId, secret) => new Promise(res => {
  clientId = String(clientId || '').trim() || scg().clientId || '';
  secret = String(secret || '').trim() || scg().secret || '';
  if (!clientId || !secret) return res({ error: 'Enter your SoundCloud Client ID and Client Secret first.' });

  const ver = crypto.randomBytes(48).toString('base64url');
  const chal = crypto.createHash('sha256').update(ver).digest('base64url');
  const state = crypto.randomBytes(8).toString('hex');
  let to;

  const srv = http.createServer(async (req, rs) => {
    const u = new URL(req.url, SCR);
    if (u.pathname !== '/callback') { rs.writeHead(404); return rs.end(); }

    const code = u.searchParams.get('code');
    const ok = code && u.searchParams.get('state') === state;

    rs.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    rs.end('<body style="font:18px system-ui;background:#111;color:#fff;display:grid;place-items:center;height:100vh"><p>' +
      (ok ? 'Connected. You can close this tab and return to Sound Beat.' : 'Connection was cancelled.') + '</p></body>');

    clearTimeout(to);
    srv.close();
    if (!ok) return res({ error: u.searchParams.get('error') || 'Cancelled' });

    const t = await scTokenReq({ grant_type: 'authorization_code', code, redirect_uri: SCR, client_id: clientId, client_secret: secret, code_verifier: ver });
    if (!t.access_token) return res({ error: t.error_description || t.error || 'Token error' });

    sc = { clientId, secret, access: t.access_token, refresh: t.refresh_token, exp: Date.now() + t.expires_in * 1000 - 60000 };
    wj(SCF(), sc);
    res({ ok: true });
  });

  srv.on('error', () => res({ error: 'Port 8889 is busy. Close the program using it and try again.' }));

  srv.listen(8889, '127.0.0.1', () => {
    shell.openExternal('https://secure.soundcloud.com/authorize?' + new URLSearchParams({
      client_id: clientId, response_type: 'code', redirect_uri: SCR,
      code_challenge: chal, code_challenge_method: 'S256', state
    }));
    to = setTimeout(() => { srv.close(); res({ error: 'Timed out waiting for login.' }); }, 180000);
  });
}));

ipcMain.handle('sc-api', async (_, method, p, body) => {
  const t = await scToken();
  if (!t) return { status: 401 };

  try {
    const r = await fetch('https://api.soundcloud.com' + p, {
      method,
      headers: { Authorization: 'OAuth ' + t, Accept: 'application/json; charset=utf-8', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000)
    });
    let data = null;
    try { data = await r.json(); } catch (e) {}
    return { status: r.status, data };
  } catch (e) { return { status: 0 }; }
});

/* ---------- Network: proxy + connection test ---------- */

const NETF = () => path.join(UD(), 'network.json');

async function applyProxy() {
  const n = rj(NETF()) || { mode: 'system' };
  const c = n.mode === 'direct' ? { mode: 'direct' }
    : n.mode === 'custom' && n.rules ? { mode: 'fixed_servers', proxyRules: n.rules }
    : { mode: 'system' };
  try { await session.defaultSession.setProxy(c); } catch (e) {}
}

app.whenReady().then(applyProxy);

ipcMain.handle('net-get', () => rj(NETF()) || { mode: 'system', rules: '' });

ipcMain.handle('net-set', async (_, mode, rules) => {
  wj(NETF(), { mode, rules: String(rules || '').trim() });
  await applyProxy();
  return true;
});

ipcMain.handle('net-test', () => {
  const T = [
    ['LRCLIB', 'https://lrclib.net/api/search?q=test'],
    ['NetEase Music', 'https://music.163.com/api/search/get?type=1&limit=1&s=test'],
    ['Genius', 'https://genius.com/api/search/song?q=test'],
    ['Lyrics.ovh', 'https://api.lyrics.ovh/v1/a/b'],
    ['AZLyrics', 'https://www.azlyrics.com/'],
    ['Lyrics.com', 'https://www.lyrics.com/'],
    ['SongLyrics', 'https://www.songlyrics.com/'],
    ['Radio Javan', 'https://www.radiojavan.com/'],
    ['Lyrics Translate', 'https://lyricstranslate.com/'],
    ['Rasaneh3', 'https://rasaneh3.ir/'],
    ['TextMaker', 'https://textmaker.ir/'],
    ['MusText', 'https://mustext.net/'],
    ['PsyMusic', 'https://psymusic.ir/'],
    ['Ahaang', 'https://ahaang.com/'],
    ['DuckDuckGo (search)', 'https://html.duckduckgo.com/html/?q=test'],
    ['SoundCloud', 'https://secure.soundcloud.com/']
  ];

  return Promise.all(T.map(async ([n, u]) => {
    const t = Date.now();
    try {
      const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(12000) });
      return { n, ok: r.status < 500, status: r.status, ms: Date.now() - t };
    } catch (e) {
      return { n, ok: false, err: String((e && e.message) || e).replace(/^net::/, '').slice(0, 70) };
    }
  }));
});

/* ---------- Window controls ---------- */

ipcMain.on('win', (e, a) => {
  const w = BrowserWindow.fromWebContents(e.sender);

  if (!w) return;

  if (a === 'close') {
    w.close();
  } else if (a === 'min') {
    w.minimize();
  } else if (a === 'max') {
    w.isMaximized() ? w.unmaximize() : w.maximize();
  }
});

/* ---------- Main window ---------- */

const APP_ICON = path.join(__dirname, 'assets', 'soundbeat.ico');

/* Taskbar identity: must match build.appId so Windows groups the window,
   the pinned icon and the media flyout under the Sound Beat icon. */
app.setAppUserModelId('com.soundbeat.player');

/* The app used to be called "Nova Player". Keep using its data folder so the
   library, playlists, settings and saved lyrics survive the rename. */
{
  const legacy = path.join(app.getPath('appData'), 'Nova Player');

  if (fs.existsSync(legacy)) app.setPath('userData', legacy);
}

/* Lets Chromium publish the player to the Windows media flyout (SMTC). */
app.commandLine.appendSwitch(
  'enable-features',
  'HardwareMediaKeyHandling,MediaSessionService'
);

/* ---------- Cover art for the Windows media flyout ---------- */

const IMG = /\.(jpe?g|png|webp|gif|bmp)$/i;

ipcMain.handle('cover-data', (_, u) => {
  try {
    const p = String(u).startsWith('file:') ? fileURLToPath(u) : String(u);

    if (!IMG.test(p)) return null;

    const img = nativeImage.createFromPath(p);

    if (img.isEmpty()) return null;

    const { width, height } = img.getSize();
    const k = 512 / Math.max(width, height);

    return (k < 1
      ? img.resize({
          width: Math.round(width * k),
          height: Math.round(height * k),
          quality: 'good'
        })
      : img
    ).toDataURL();
  } catch (e) {
    return null;
  }
});

ipcMain.handle('app-icon', () =>
  nativeImage.createFromPath(path.join(__dirname, 'assets', 'soundbeat-512.png')).toDataURL()
);

/* ---------- Image picking (song cover / app background) and file helpers ---------- */

ipcMain.handle('pick-image', async (_, kind) => {
  const r = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
  });

  if (r.canceled || !r.filePaths[0]) return null;

  const src = r.filePaths[0];

  if (kind === 'cover') {
    const img = nativeImage.createFromPath(src);

    if (img.isEmpty()) return null;

    const { width, height } = img.getSize();
    const k = Math.min(1, 700 / Math.max(width, height));
    const out = k < 1
      ? img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' })
      : img;

    return 'data:image/jpeg;base64,' + out.toJPEG(88).toString('base64');
  }

  /* background: keep a private copy so it survives the original being moved */
  const dir = app.getPath('userData');

  try {
    fs.readdirSync(dir)
      .filter(f => /^bg-\d+\./.test(f))
      .forEach(f => fs.unlinkSync(path.join(dir, f)));
  } catch (e) {}

  const dst = path.join(dir, 'bg-' + Date.now() + path.extname(src).toLowerCase());

  fs.copyFileSync(src, dst);

  return dst;
});

ipcMain.handle('file-info', (_, p) => {
  try {
    const s = fs.statSync(p);

    return { size: s.size, mtime: s.mtimeMs, ctime: s.birthtimeMs };
  } catch (e) {
    return null;
  }
});

ipcMain.handle('reveal', (_, p) => {
  try { shell.showItemInFolder(p); } catch (e) {}
});


app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  const w = new BrowserWindow({
    width: 1120,
    height: 720,
    minWidth: 900,
    minHeight: 580,
    frame: false,
    backgroundColor: '#10091d',
    icon: APP_ICON,

    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    }
  });

  w.loadFile('index.html');
});

app.on('window-all-closed', () => {
  app.quit();
});
