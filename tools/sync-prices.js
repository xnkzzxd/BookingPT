#!/usr/bin/env node
'use strict';
// Pulls the public package list from the XNK engine (Supabase, since the owner's move on 2026-12-09; the coach panel
// is the master) into data/paket.json. Same answer as getPriceListPublic on the landing.
// Only whitelisted public fields are kept. updatedAt moves only when the content actually changed.
const fs = require('fs');
const path = require('path');

// Public engine address (also in l/config.js). PRICES_URL may still point at an old Apps Script ?view=prices address (GET).
const ENGINE = 'https://fzxwcdlhxylzffmgfesu.supabase.co/functions/v1/xnk-engine/xnk';
const EXEC = process.env.PRICES_URL || ENGINE;
const FILE = path.join(__dirname, '..', 'data', 'paket.json');

function normalize(raw) {
  if (!raw || !Array.isArray(raw.categories) || !Array.isArray(raw.packages)) throw new Error('Format respons tidak dikenal.');
  return {
    categories: raw.categories.map(c => ({ id: String(c.id), label: String(c.label) })),
    packages: raw.packages.map(p => ({
      id: String(p.id), namaPaket: String(p.namaPaket), kategori: String(p.kategori), harga: Number(p.harga) || 0,
      jumlahSesi: p.jumlahSesi === '' || p.jumlahSesi == null ? '' : Number(p.jumlahSesi),
      durasi: String(p.durasi || ''), deskripsi: String(p.deskripsi || ''),
      benefit: (Array.isArray(p.benefit) ? p.benefit : []).map(String).filter(Boolean), aktif: true
    }))
  };
}

// Pure: returns the file content to write.
function merge(previous, fresh, nowIso) {
  if (!fresh.packages.length && previous && previous.packages && previous.packages.length) {
    throw new Error('Respons tanpa paket, file lama dipertahankan (cek Apps Script / Sheet).');
  }
  const same = previous && JSON.stringify({ c: previous.categories, p: previous.packages }) === JSON.stringify({ c: fresh.categories, p: fresh.packages });
  return Object.assign({ updatedAt: same ? previous.updatedAt : nowIso }, fresh);
}

// The engine answers {ok, data}; the old Apps Script page answered the list itself.
function unwrap(j) {
  if (j && j.ok === false) throw new Error('Server: ' + (j.error || j.message || 'gagal'));
  return j && j.ok === true && j.data ? j.data : j;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Apps Script answers through a redirect and is sometimes slow or picky about the caller, so: browser-like
// headers, a timeout, 3 tries, and a readable log (final URL + start of the body) when it still fails.
async function fetchPrices(url, tries) {
  let last = '';
  for (let i = 1; i <= tries; i++) {
    try {
      const post = !/[?&]view=prices/.test(url);
      const res = await fetch(url, Object.assign({
        redirect: 'follow', signal: AbortSignal.timeout(30000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; xnk-price-sync/1.0)', Accept: 'application/json,text/plain,*/*', 'Content-Type': 'text/plain' }
      }, post ? { method: 'POST', body: JSON.stringify({ fn: 'getPriceListPublic', args: [] }) } : {}));
      const text = await res.text();
      if (res.ok) return unwrap(JSON.parse(text));
      last = 'HTTP ' + res.status + ' dari ' + res.url + ' · ' + text.slice(0, 200).replace(/\s+/g, ' ');
    } catch (e) {
      last = (e && e.name === 'SyntaxError') ? 'Respons bukan JSON.' : String(e && e.message || e);
    }
    console.error('Percobaan ' + i + '/' + tries + ' gagal: ' + last);
    if (i < tries) await sleep(i * 5000);
  }
  throw new Error(last);
}

async function main() {
  const fresh = normalize(await fetchPrices(EXEC, 3));
  const prev = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  fs.writeFileSync(FILE, JSON.stringify(merge(prev, fresh, new Date().toISOString()), null, 2) + '\n');
  console.log('Paket: ' + fresh.packages.length);
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { normalize, merge, unwrap };
