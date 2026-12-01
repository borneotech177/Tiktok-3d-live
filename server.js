// Server komentar TikTok Live.
// Jalan di dalam aplikasi (Node mobile) atau di Termux: node server.js [username]
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = 3000, clients = new Set();
process.on('uncaughtException', (e) => { console.log('ERR', e && e.message); kirim({ status: 'Error: ' + String((e && e.message) || e).slice(0, 90) }); });
process.on('unhandledRejection', (e) => { console.log('REJ', e && e.message); kirim({ status: 'Error: ' + String((e && e.message) || e).slice(0, 90) }); });

// library dimuat aman: kalau gagal, aplikasi tetap hidup dan pesannya tampil di layar
let Conn, CHAT = 'chat', GIFT = 'gift', DISC = 'disconnected', ERR = 'error', errLib = '';
async function muatLib() {
  let lib;
  try { lib = require('tiktok-live-connector'); }
  catch (e1) {
    try { const m = await import('tiktok-live-connector'); lib = m.default && !m.TikTokLiveConnection ? m.default : m; }
    catch (e2) { errLib = String((e2 && e2.message) || e2).slice(0, 120); return false; }
  }
  Conn = lib.TikTokLiveConnection || lib.WebcastPushConnection;
  const EV = lib.WebcastEvent || {}, CE = lib.ControlEvent || {};
  CHAT = EV.CHAT || 'chat'; GIFT = EV.GIFT || 'gift'; DISC = CE.DISCONNECTED || 'disconnected'; ERR = CE.ERROR || 'error';
  if (!Conn) { errLib = 'class koneksi tidak ditemukan'; return false; }
  return true;
}
const siap = muatLib();

let statusTerakhir = 'Server Node aktif (' + process.version + ')';
const kirim = (o) => {
  if (o && o.status) statusTerakhir = o.status;
  let m;
  try { m = `data: ${JSON.stringify(o, (k, v) => (typeof v === 'bigint' ? v.toString() : v))}\n\n`; } catch (_) { return; }
  clients.forEach((c) => c.write(m));
};
setInterval(() => clients.forEach((c) => c.write(': ping\n\n')), 20000);

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (u.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    res.write('data: ' + JSON.stringify({ status: statusTerakhir }) + '\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (u.pathname === '/hubung') {
    mulai((u.searchParams.get('u') || '').replace('@', '').trim(), u.searchParams.get('k') || '');
    return res.end('ok');
  }
  if (u.pathname === '/tes') {
    kirim({ id: 'tes', nama: 'Tamu Tes', teks: 'Selamat ya!' });
    return res.end('ok');
  }
  fs.readFile(path.join(__dirname, 'index.html'), (e, b) => {
    res.writeHead(e ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(e ? 'Server komentar aktif' : b);
  });
}).listen(PORT, () => console.log('Server: http://localhost:' + PORT));

// ===== koneksi TikTok =====
let aktif = null, conn = null, tunda = null, gagal = 0;
const nama = (d) => d.nickname || d.uniqueId || (d.user && (d.user.nickname || d.user.uniqueId)) || 'Tamu';
const idu = (d) => String(d.userId || d.uniqueId || (d.user && (d.user.userId || d.user.uniqueId)) || nama(d));

function mulai(user, key) {
  if (!user || (aktif === user && conn)) return;
  berhenti();
  aktif = user; gagal = 0;
  sambung(key);
}
function berhenti() {
  clearTimeout(tunda);
  if (conn) { try { conn.disconnect(); } catch (_) {} }
  conn = null; aktif = null;
}
function jadwal(c, key, pesan) {
  if (conn !== c || !aktif) return;
  conn = null; gagal++;
  const w = Math.min(120000, 10000 * Math.pow(2, gagal - 1));
  kirim({ status: pesan + ' - coba lagi ' + Math.round(w / 1000) + ' dtk' });
  tunda = setTimeout(() => sambung(key), w);
}
async function sambung(key) {
  if (!aktif) return;
  if (!(await siap)) { kirim({ status: 'Library TikTok gagal dimuat: ' + errLib }); aktif = null; return; }
  let user = aktif, c;
  try { c = new Conn(user, key ? { signApiKey: key } : {}); }
  catch (e) { kirim({ status: 'Gagal membuat koneksi: ' + String((e && e.message) || e).slice(0, 80) }); aktif = null; return; }
  conn = c;
  kirim({ status: 'Menyambung ke @' + user + '...' });
  c.on(CHAT, (d) => kirim({ id: idu(d), nama: nama(d), teks: d.comment }));
  c.on(GIFT, (d) => {
    const g = d.giftDetails || {};
    if ((d.giftType ?? g.giftType) === 1 && !d.repeatEnd) return; // abaikan gift beruntun yang belum selesai
    const satuan = d.diamondCount || g.diamondCount || 1;
    kirim({ id: idu(d), nama: nama(d), hadiah: d.giftName || g.giftName || 'hadiah', berlian: satuan * (d.repeatCount || 1) });
  });
  c.on(DISC, () => jadwal(c, key, 'Putus'));
  c.on(ERR, (e) => console.log('ERR koneksi', e && e.message));
  c.connect()
    .then(() => { if (conn === c) { gagal = 0; kirim({ status: 'Terhubung ke live @' + user }); } })
    .catch((e) => jadwal(c, key, 'Gagal: ' + String((e && e.message) || e).slice(0, 60)));
}
if (process.argv[2]) mulai(process.argv[2].replace('@', ''), '');
