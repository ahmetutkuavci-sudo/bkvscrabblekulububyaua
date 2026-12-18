/* ==========================================================================
   BKV Scrabble Kulübü — Kelimelik (oyun motoru + arayüz) ve Kelime Antrenörü
   Sözlük: kelimeler.txt.gz (Türkçe sözlük kökleri, büyük harf, sıralı)
   ========================================================================== */
(function (root) {
'use strict';

/* ---------------------------------------------------------------- SABİTLER */
var ALPHA = 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ'.split('');
var VOWELS = 'AEIİOÖUÜ';
// harf: [adet, puan]  (standart Türkçe Scrabble seti, 98 taş + 2 joker)
var DIST = {A:[12,1],B:[2,3],C:[2,4],'Ç':[2,4],D:[2,3],E:[8,1],F:[1,7],G:[1,5],'Ğ':[1,8],H:[1,5],I:[4,2],'İ':[7,1],
  J:[1,10],K:[7,1],L:[7,1],M:[4,2],N:[5,1],O:[3,2],'Ö':[1,7],P:[1,5],R:[6,1],S:[3,2],'Ş':[2,4],T:[5,1],U:[3,2],'Ü':[2,3],V:[1,7],Y:[2,3],Z:[2,4]};
var PTS = {'?':0}; ALPHA.forEach(function (c) { PTS[c] = DIST[c][1]; });
var IDX = {}; ALPHA.forEach(function (c, i) { IDX[c] = i; });

var PREM = new Array(225).fill('');
(function () {
  function set(list, v) { list.forEach(function (p) { PREM[p[0] * 15 + p[1]] = v; }); }
  set([[0,0],[0,7],[0,14],[7,0],[7,14],[14,0],[14,7],[14,14]], 'K3');
  set([[1,1],[2,2],[3,3],[4,4],[1,13],[2,12],[3,11],[4,10],[13,1],[12,2],[11,3],[10,4],[13,13],[12,12],[11,11],[10,10],[7,7]], 'K2');
  set([[1,5],[1,9],[5,1],[5,5],[5,9],[5,13],[9,1],[9,5],[9,9],[9,13],[13,5],[13,9]], 'H3');
  set([[0,3],[0,11],[2,6],[2,8],[3,0],[3,7],[3,14],[6,2],[6,6],[6,8],[6,12],[7,3],[7,11],[8,2],[8,6],[8,8],[8,12],[11,0],[11,7],[11,14],[12,6],[12,8],[14,3],[14,11]], 'H2');
})();

function trUp(s) { return String(s).replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase(); }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function plainScore(w) { var s = 0; for (var i = 0; i < w.length; i++) s += (PTS[w[i]] || 0); return s; }

/* ----------------------------------------------------------------- SÖZLÜK */
var Dict = {
  w: null, _p: null,
  set: function (arr) { this.w = arr; },
  load: function () {
    var self = this;
    if (self.w) return Promise.resolve();
    if (self._p) return self._p;
    self._p = fetch('kelimeler.txt.gz').then(function (r) {
      if (!r.ok) throw new Error('Sözlük dosyası bulunamadı (' + r.status + ')');
      return r.arrayBuffer();
    }).then(function (buf) {
      var u = new Uint8Array(buf);
      if (u[0] === 0x1f && u[1] === 0x8b) {
        if (typeof DecompressionStream === 'undefined') throw new Error('Tarayıcınız sıkıştırılmış sözlüğü açamıyor; lütfen güncelleyin.');
        var st = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(st).text();
      }
      return new TextDecoder('utf-8').decode(buf);
    }).then(function (txt) {
      var a = txt.split('\n'), out = [];
      for (var i = 0; i < a.length; i++) if (a[i]) out.push(a[i]);
      self.w = out;
    }).catch(function (e) { self._p = null; throw e; });
    return self._p;
  },
  lb: function (s, lo, hi) {
    var w = this.w; lo = lo || 0; hi = (hi == null) ? w.length : hi;
    while (lo < hi) { var m = (lo + hi) >> 1; if (w[m] < s) lo = m + 1; else hi = m; }
    return lo;
  },
  has: function (s) { var i = this.lb(s); return i < this.w.length && this.w[i] === s; },
  range: function (prefix, lo, hi) { var a = this.lb(prefix, lo, hi); var b = this.lb(prefix + '\uffff', a, hi); return [a, b]; }
};

/* --------------------------------------------------------- HAMLE DEĞERLEME */
// board: 225 uzunlukta dizi; hücre = null | {ch, joker}
// pl: [{r,c,ch,joker}]
function evalMove(board, pl) {
  if (!pl.length) return {ok:false, err:'Tahtaya hiç taş koymadın.'};
  var placed = {}, i;
  for (i = 0; i < pl.length; i++) {
    var k = pl[i].r * 15 + pl[i].c;
    if (board[k]) return {ok:false, err:'Dolu bir kareye taş konamaz.'};
    placed[k] = pl[i];
  }
  var horiz = pl.every(function (p) { return p.r === pl[0].r; });
  var vert = pl.every(function (p) { return p.c === pl[0].c; });
  if (!horiz && !vert) return {ok:false, err:'Taşlar aynı satırda veya aynı sütunda olmalı.'};
  function at(r, c) { if (r < 0 || c < 0 || r > 14 || c > 14) return null; var kk = r * 15 + c; return placed[kk] || board[kk]; }
  function word(r, c, dr, dc) {
    while (at(r - dr, c - dc)) { r -= dr; c -= dc; }
    var s = '', cells = [];
    while (at(r, c)) { var t = at(r, c); s += t.ch; cells.push({r:r, c:c, t:t}); r += dr; c += dc; }
    return {w:s, cells:cells};
  }
  function scoreWord(wd) {
    var sum = 0, mult = 1;
    wd.cells.forEach(function (x) {
      var pts = x.t.joker ? 0 : PTS[x.t.ch], kk = x.r * 15 + x.c;
      if (placed[kk]) {
        var pm = PREM[kk];
        if (pm === 'H2') pts *= 2; else if (pm === 'H3') pts *= 3; else if (pm === 'K2') mult *= 2; else if (pm === 'K3') mult *= 3;
      }
      sum += pts;
    });
    return sum * mult;
  }
  var dr, dc;
  if (pl.length > 1) { if (horiz) { dr = 0; dc = 1; } else { dr = 1; dc = 0; } }
  else {
    var h = word(pl[0].r, pl[0].c, 0, 1), v = word(pl[0].r, pl[0].c, 1, 0);
    if (h.w.length >= 2) { dr = 0; dc = 1; } else if (v.w.length >= 2) { dr = 1; dc = 0; }
    else { var emptyB = !board.some(Boolean); return {ok:false, err: emptyB ? 'İlk hamle en az iki harfli olmalı.' : 'Taş, tahtadaki harflere bitişik olmalı.'}; }
  }
  // boşluk kontrolü
  var rs = pl.map(function (p) { return p.r; }), cs = pl.map(function (p) { return p.c; });
  var r0 = Math.min.apply(null, rs), r1 = Math.max.apply(null, rs), c0 = Math.min.apply(null, cs), c1 = Math.max.apply(null, cs);
  for (var rr = r0, cc = c0; rr <= r1 && cc <= c1; rr += dr, cc += dc) {
    if (!at(rr, cc)) return {ok:false, err:'Taşların arasında boşluk kalmamalı.'};
    if (dr === 0 && dc === 0) break;
  }
  var empty = !board.some(Boolean);
  if (empty) {
    if (!placed[7 * 15 + 7]) return {ok:false, err:'İlk kelime ortadaki yıldız (★) karesinden geçmeli.'};
    if (pl.length < 2) return {ok:false, err:'İlk hamle en az iki harfli olmalı.'};
  } else {
    var touch = pl.some(function (p) {
      return [[1,0],[-1,0],[0,1],[0,-1]].some(function (d) { var kk = (p.r + d[0]) * 15 + (p.c + d[1]); var rr2 = p.r + d[0], cc2 = p.c + d[1]; return rr2 >= 0 && cc2 >= 0 && rr2 < 15 && cc2 < 15 && board[kk]; });
    });
    if (!touch) return {ok:false, err:'Yeni kelime tahtadaki harflere değmeli.'};
  }
  var main = word(pl[0].r, pl[0].c, dr, dc);
  var words = [], total = 0;
  if (main.w.length >= 2) { var ms = scoreWord(main); words.push({w:main.w, score:ms}); total += ms; }
  pl.forEach(function (p) {
    var cw = word(p.r, p.c, dc, dr);
    if (cw.w.length >= 2) { var s = scoreWord(cw); words.push({w:cw.w, score:s}); total += s; }
  });
  if (!words.length) return {ok:false, err:'En az iki harfli bir kelime oluşmalı.'};
  var bingo = pl.length === 7;
  if (bingo) total += 50;
  return {ok:true, words:words, total:total, bingo:bingo};
}

/* ----------------------------------------------------------- HAMLE ÜRETİCİ */
// rack: ['A','B','?',...]  → [{pl, total, words, main}] puana göre azalan
function genMoves(board, rack, opts) {
  opts = opts || {};
  var MAX = opts.maxNodes || 350000, nodes = 0, out = [], N = Dict.w.length;
  var boardEmpty = !board.some(Boolean);
  var cnt = {}, jk = 0;
  rack.forEach(function (t) { if (t === '?') jk++; else cnt[t] = (cnt[t] || 0) + 1; });
  var seen = {};

  for (var dir = 0; dir < 2; dir++) {
    if (boardEmpty && dir === 1) break;
    var cache = {};
    for (var L = 0; L < 15; L++) {
      if (boardEmpty && L !== 7) continue;
      (function (dir, L) {
        function cellAt(i) { return dir === 0 ? board[L * 15 + i] : board[i * 15 + L]; }
        function rc(i) { return dir === 0 ? [L, i] : [i, L]; }
        var anchors = [];
        for (var i = 0; i < 15; i++) {
          if (cellAt(i)) continue;
          if (boardEmpty) { if (i === 7) anchors.push(i); continue; }
          var r = rc(i)[0], c = rc(i)[1];
          if ((r > 0 && board[(r - 1) * 15 + c]) || (r < 14 && board[(r + 1) * 15 + c]) || (c > 0 && board[r * 15 + c - 1]) || (c < 14 && board[r * 15 + c + 1])) anchors.push(i);
        }
        if (!anchors.length) return;
        var firstA = anchors[0], lastA = anchors[anchors.length - 1];
        var isAnchor = {}; anchors.forEach(function (a) { isAnchor[a] = true; });

        function cross(i) {
          var key = i;
          if (cache[L * 15 + i] !== undefined) return cache[L * 15 + i];
          var r = rc(i)[0], c = rc(i)[1], pre = '', suf = '', rr, cc;
          if (dir === 0) { // çapraz = sütun
            rr = r - 1; while (rr >= 0 && board[rr * 15 + c]) { pre = board[rr * 15 + c].ch + pre; rr--; }
            rr = r + 1; while (rr <= 14 && board[rr * 15 + c]) { suf += board[rr * 15 + c].ch; rr++; }
          } else {
            cc = c - 1; while (cc >= 0 && board[r * 15 + cc]) { pre = board[r * 15 + cc].ch + pre; cc--; }
            cc = c + 1; while (cc <= 14 && board[r * 15 + cc]) { suf += board[r * 15 + cc].ch; cc++; }
          }
          var res = null;
          if (pre || suf) { res = {}; ALPHA.forEach(function (x) { if (Dict.has(pre + x + suf)) res[x] = true; }); }
          cache[L * 15 + i] = res; return res;
        }

        function record(placed) {
          var pl = placed.map(function (p) { var q = rc(p.i); return {r:q[0], c:q[1], ch:p.ch, joker:p.joker}; });
          var key = pl.map(function (p) { return p.r + ',' + p.c + p.ch + (p.joker ? '*' : ''); }).sort().join('|');
          if (seen[key]) return; seen[key] = true;
          var ev = evalMove(board, pl);
          if (ev.ok) out.push({pl:pl, total:ev.total, words:ev.words, bingo:ev.bingo});
        }

        function dfs(pos, prefix, lo, hi, placed, usedAnc) {
          if (++nodes > MAX) return;
          var endOk = (pos === 15) || !cellAt(pos);
          if (placed.length && usedAnc && endOk && prefix.length >= 2 && lo < hi && Dict.w[lo] === prefix) record(placed);
          if (pos >= 15) return;
          if (!usedAnc && pos > lastA) return;
          var t = cellAt(pos);
          if (t) {
            var r0 = Dict.range(prefix + t.ch, lo, hi);
            if (r0[0] < r0[1]) dfs(pos + 1, prefix + t.ch, r0[0], r0[1], placed, usedAnc);
            return;
          }
          if (!placed.length && pos > lastA) return;
          var allowed = cross(pos);
          for (var a = 0; a < 29; a++) {
            var x = ALPHA[a];
            if (allowed && !allowed[x]) continue;
            var natural = cnt[x] > 0;
            if (!natural && jk <= 0) continue;
            var r1 = Dict.range(prefix + x, lo, hi);
            if (r1[0] >= r1[1]) continue;
            if (natural) cnt[x]--; else jk--;
            placed.push({i:pos, ch:x, joker:!natural});
            dfs(pos + 1, prefix + x, r1[0], r1[1], placed, usedAnc || !!isAnchor[pos]);
            placed.pop();
            if (natural) cnt[x]++; else jk++;
            if (nodes > MAX) return;
          }
        }

        var lowS = Math.max(0, firstA - rack.length - 7);
        for (var s = lowS; s <= lastA; s++) {
          if (s > 0 && cellAt(s - 1)) continue;
          dfs(s, '', 0, N, [], false);
          if (nodes > MAX) return;
        }
      })(dir, L);
    }
  }
  out.sort(function (a, b) { return b.total - a.total; });
  return out;
}

/* -------------------------------------------------------------- YARDIMCILAR */
function shuffle(a, rnd) { rnd = rnd || Math.random; for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function fullBag() { var b = []; ALPHA.forEach(function (c) { for (var i = 0; i < DIST[c][0]; i++) b.push(c); }); b.push('?', '?'); return b; }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// harf takımından (joker '?') kurulabilen sözlük kelimeleri
function solveRack(letters, opts) {
  opts = opts || {};
  var W = Dict.w, n = letters.length, base = new Int8Array(29), jokers = 0, i;
  for (i = 0; i < n; i++) { var ch = letters[i]; if (ch === '?') jokers++; else if (IDX[ch] !== undefined) base[IDX[ch]]++; }
  var res = [], av = new Int8Array(29);
  for (var k = 0; k < W.length; k++) {
    var w = W[k], L = w.length;
    if (L > n || L < (opts.minLen || 2)) continue;
    if (opts.starts && w.indexOf(opts.starts) !== 0) continue;
    if (opts.ends && w.slice(-opts.ends.length) !== opts.ends) continue;
    if (opts.has && w.indexOf(opts.has) < 0) continue;
    if (opts.exactLen && L !== opts.exactLen) continue;
    av.set(base); var j = jokers, sc = 0, ok = true;
    for (i = 0; i < L; i++) {
      var x = IDX[w[i]];
      if (av[x] > 0) { av[x]--; sc += PTS[w[i]]; } else if (j > 0) { j--; } else { ok = false; break; }
    }
    if (ok) res.push({w:w, score:sc + (L === 7 ? 50 : 0), len:L});
  }
  res.sort(function (a, b) { return b.score - a.score || b.len - a.len || (a.w < b.w ? -1 : 1); });
  return res;
}

var Engine = {ALPHA:ALPHA, DIST:DIST, PTS:PTS, PREM:PREM, Dict:Dict, evalMove:evalMove, genMoves:genMoves, solveRack:solveRack, trUp:trUp, plainScore:plainScore, fullBag:fullBag, shuffle:shuffle, mulberry32:mulberry32};
if (typeof module !== 'undefined' && module.exports) { module.exports = Engine; }
root.KLEngine = Engine;
if (typeof document === 'undefined') return;

/* ============================================================== ARAYÜZ ===== */
var CSS = '' +
'.kl-root{--kl-a:#549171;--kl-d:#385d49;--kl-l:#bbe0cd;--kl-bg:#f4f8f6;font-family:inherit;color:#1f2d27}' +
'body.theme-teal .kl-root{--kl-a:#529289;--kl-d:#365d58;--kl-l:#bae1db;--kl-bg:#f4f9f8}' +
'body.theme-ocean .kl-root{--kl-a:#4c6993;--kl-d:#32445d;--kl-l:#b5c8e3;--kl-bg:#f4f6fa}' +
'body.theme-red .kl-root{--kl-a:#984a52;--kl-d:#603136;--kl-l:#e5b4ba;--kl-bg:#faf5f5}' +
'body.theme-amber .kl-root{--kl-a:#93714e;--kl-d:#5e4934;--kl-l:#e2cdb7;--kl-bg:#faf7f3}' +
'body.theme-violet .kl-root{--kl-a:#6b578d;--kl-d:#46395a;--kl-l:#c9bdde;--kl-bg:#f8f6fb}' +
'.kl-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}' +
'.kl-head h2{margin:0;font-size:20px;color:var(--kl-d)!important;border:none;padding:0}' +
'.kl-head p{margin:3px 0 0;font-size:13px;opacity:.75}' +
'.kl-btn{border:1px solid color-mix(in srgb,var(--kl-a) 45%,#fff);background:#fff;color:var(--kl-d);border-radius:12px;padding:8px 14px;font-weight:700;font-size:13px;cursor:pointer;transition:transform .12s,background .15s;font-family:inherit}' +
'.kl-btn:hover{background:color-mix(in srgb,var(--kl-a) 10%,#fff);transform:translateY(-1px)}' +
'.kl-btn:disabled{opacity:.45;cursor:not-allowed;transform:none}' +
'.kl-btn.pri{background:var(--kl-a);color:#fff;border-color:var(--kl-a)}' +
'.kl-btn.pri:hover{background:var(--kl-d)}' +
'.kl-btn.sm{padding:5px 10px;font-size:12px;border-radius:9px}' +
'.kl-card{background:rgba(255,255,255,.78);border:1px solid color-mix(in srgb,var(--kl-a) 22%,#fff);border-radius:16px;padding:14px 16px}' +
'.kl-input,.kl-select{width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid color-mix(in srgb,var(--kl-a) 35%,#fff);border-radius:11px;background:#fff;font-size:14px;font-family:inherit;color:#1f2d27}' +
'.kl-input:focus,.kl-select:focus{outline:none;border-color:var(--kl-a);box-shadow:0 0 0 3px color-mix(in srgb,var(--kl-a) 20%,transparent)}' +
'.kl-lbl{display:block;font-size:12px;font-weight:700;color:var(--kl-d);margin:10px 0 4px}' +
'.kl-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}' +
/* oyun düzeni */
'.kl-wrap{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:16px;align-items:start}' +
'@media(max-width:980px){.kl-wrap{grid-template-columns:1fr}}' +
'.kl-bw{container-type:inline-size;width:100%;max-width:680px;margin:0 auto}' +
'.kl-board{--cell:calc(100cqw/15 - 3px);display:grid;grid-template-columns:repeat(15,minmax(0,1fr));gap:2px;background:var(--kl-d);padding:5px;box-sizing:border-box;border-radius:12px;width:100%;box-shadow:0 8px 24px rgba(0,0,0,.18);user-select:none;-webkit-user-select:none}' +
'.kl-cell{aspect-ratio:1;position:relative;background:color-mix(in srgb,var(--kl-l) 55%,#fff);border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:calc(var(--cell)*.3);font-weight:800;color:rgba(0,0,0,.42);cursor:pointer;line-height:1}' +
'.kl-cell.K3{background:#b46a6c;color:#fff}.kl-cell.K2{background:#dba8a0;color:#6b3430}.kl-cell.H3{background:#5f86a3;color:#fff}.kl-cell.H2{background:#aecbdb;color:#2d4a5e}' +
'.kl-cell.last{box-shadow:inset 0 0 0 2px #f1c24b}' +
'.kl-cell.hov{outline:2px dashed var(--kl-a);outline-offset:-2px}' +
'.kl-tile{width:100%;height:100%;box-sizing:border-box;background:linear-gradient(160deg,#f7edd2,#e9d9ae);border:1px solid #c9b784;border-radius:5px;display:flex;align-items:center;justify-content:center;position:relative;font-weight:800;color:#3a2f12;font-size:calc(var(--cell)*.58);box-shadow:0 1px 2px rgba(0,0,0,.3);line-height:1}' +
'.kl-tile sub{position:absolute;right:12%;bottom:8%;font-size:calc(var(--cell)*.24);font-weight:700;line-height:1}' +
'.kl-tile.jk{color:#7a5aa8}.kl-tile.jk sub{display:none}' +
'.kl-tile.pend{background:linear-gradient(160deg,#e3f1e9,#c6e0d1);border-color:var(--kl-a);color:var(--kl-d)}' +
'.kl-rack{display:flex;gap:6px;justify-content:center;padding:10px;background:var(--kl-d);border-radius:12px;min-height:56px;flex-wrap:wrap}' +
'.kl-rack .kl-rt{--cell:44px;width:44px;height:44px;cursor:grab;position:relative;border-radius:6px;transition:transform .1s}' +
'.kl-rack .kl-rt.sel{transform:translateY(-6px);outline:3px solid #f1c24b;outline-offset:1px}' +
'.kl-rack .kl-rt.gone{opacity:.18;pointer-events:none}' +
'.kl-side{display:flex;flex-direction:column;gap:12px}' +
'.kl-score{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-radius:11px;background:#fff;border:1.5px solid color-mix(in srgb,var(--kl-a) 20%,#fff);font-weight:700;font-size:14px}' +
'.kl-score.turn{border-color:var(--kl-a);background:color-mix(in srgb,var(--kl-a) 12%,#fff)}' +
'.kl-score b{font-size:18px;color:var(--kl-d)}' +
'.kl-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
'.kl-actions .wide{grid-column:1/-1}' +
'.kl-log{max-height:190px;overflow:auto;font-size:12.5px;line-height:1.5}' +
'.kl-log div{padding:3px 0;border-bottom:1px dashed rgba(0,0,0,.1)}' +
'.kl-msg{min-height:20px;font-size:13px;font-weight:700;text-align:center;color:var(--kl-d)}' +
'.kl-msg.err{color:#a23a3a}' +
'.kl-overlay{position:fixed;inset:0;background:rgba(20,30,25,.55);display:flex;align-items:center;justify-content:center;z-index:100000;padding:16px}' +
'.kl-modal{background:#fff;border-radius:18px;padding:20px;max-width:440px;width:100%;max-height:88vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.35)}' +
'.kl-modal h3{margin:0 0 8px;color:var(--kl-d)}' +
'.kl-letters{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:6px;margin-top:10px}' +
'.kl-letters button{padding:9px 0;font-size:16px;font-weight:800}' +
'.kl-curtain{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:56px;color:#fff;font-weight:700;cursor:pointer;text-align:center;padding:6px}' +
/* antrenör */
'.an-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}' +
'.an-tabs button{border:1.5px solid color-mix(in srgb,var(--kl-a) 30%,#fff);background:#fff;color:var(--kl-d);padding:8px 14px;border-radius:999px;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit}' +
'.an-tabs button.on{background:var(--kl-a);color:#fff;border-color:var(--kl-a)}' +
'.an-res{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}' +
'.an-chip{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1.5px solid color-mix(in srgb,var(--kl-a) 28%,#fff);border-radius:9px;padding:4px 9px;font-weight:700;font-size:13px;color:var(--kl-d)}' +
'.an-chip small{font-weight:700;color:var(--kl-a);font-size:11px}' +
'.an-big{font-size:26px;font-weight:800;letter-spacing:4px;color:var(--kl-d)}' +
'.an-tiles{display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin:10px 0}' +
'.an-tiles .kl-tile{--cell:46px;width:46px;height:46px}' +
'.an-ok{color:#2c7a4b;font-weight:800}.an-no{color:#a23a3a;font-weight:800}' +
'.an-h{margin:14px 0 4px;font-size:13px;font-weight:800;color:var(--kl-d)}';
(function () { var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); })();

function toast(msg, type) { try { if (typeof showNotification === 'function') showNotification(msg, type || 'info'); } catch (e) {} }
function dictBanner(el, onReady) {
  if (Dict.w) { onReady(); return; }
  el.innerHTML = '<div class="kl-card" style="text-align:center;padding:30px"><b>📖 Sözlük yükleniyor…</b><div style="opacity:.7;font-size:13px;margin-top:6px">İlk açılışta birkaç saniye sürebilir.</div></div>';
  Dict.load().then(onReady).catch(function (e) {
    el.innerHTML = '<div class="kl-card"><b class="an-no">Sözlük yüklenemedi.</b><p style="font-size:13px">' + esc(e.message) + '</p><button class="kl-btn" data-reload>Tekrar dene</button></div>';
    var b = el.querySelector('[data-reload]'); if (b) b.onclick = function () { dictBanner(el, onReady); };
  });
}
function myName() { try { return sessionStorage.getItem('currentUser') || ''; } catch (e) { return ''; } }

/* ============================================================ KELİMELİK ==== */
var KEY = 'bkvKelimelikV1';
var G = null, pend = [], selIdx = -1, curtain = false, lastCells = [], msg = {t:'', err:false}, busy = false, rootEl = null, view = 'setup', cfgDraft = null;

function saveG() { try { localStorage.setItem(KEY, JSON.stringify(G)); } catch (e) {} }
function loadG() { try { var s = localStorage.getItem(KEY); if (s) { var g = JSON.parse(s); if (g && g.players && g.board) return g; } } catch (e) {} return null; }
function clearG() { try { localStorage.removeItem(KEY); } catch (e) {} }

function newGame(cfg) {
  var bag = shuffle(fullBag());
  var players = cfg.players.map(function (p) { return {name:p.name, cpu:!!p.cpu, score:0, rack:[]}; });
  players.forEach(function (p) { while (p.rack.length < 7 && bag.length) p.rack.push(bag.pop()); });
  return {players:players, bag:bag, board:new Array(225).fill(null), turn:0, passes:0, log:[], over:false, cfg:{dict:cfg.dict, level:cfg.level}, startedAt:Date.now()};
}
function humans() { return G.players.filter(function (p) { return !p.cpu; }).length; }
function cur() { return G.players[G.turn]; }
function setMsg(t, err) { msg = {t:t, err:!!err}; var m = rootEl && rootEl.querySelector('.kl-msg'); if (m) { m.textContent = t; m.className = 'kl-msg' + (err ? ' err' : ''); } }

function renderSetup() {
  var d = cfgDraft || (cfgDraft = {mode:'cpu', n:2, dict:'warn', level:'normal', names:[myName() || 'Oyuncu 1', 'Oyuncu 2', 'Oyuncu 3', 'Oyuncu 4']});
  var saved = loadG();
  var h = '<div class="kl-head"><div><h2>🔤 Kelimelik</h2><p>15×15 tahtada Türkçe kelime oyunu. Taşlarını diz, kelimeni kur, puanı topla.</p></div>' +
    (saved && !saved.over ? '<button class="kl-btn pri" data-a="resume">▶ Kayıtlı oyuna devam et</button>' : '') + '</div>';
  h += '<div class="kl-card"><div class="kl-grid2">' +
    '<div><label class="kl-lbl">Oyun türü</label><select class="kl-select" id="kl-mode"><option value="cpu"' + (d.mode === 'cpu' ? ' selected' : '') + '>🤖 Bilgisayara karşı</option><option value="local"' + (d.mode === 'local' ? ' selected' : '') + '>👥 Aynı cihazda arkadaşlarla</option></select></div>' +
    '<div id="kl-nwrap"' + (d.mode === 'cpu' ? ' style="display:none"' : '') + '><label class="kl-lbl">Oyuncu sayısı</label><select class="kl-select" id="kl-n">' + [2,3,4].map(function (n) { return '<option' + (d.n === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>' +
    '<div id="kl-lwrap"' + (d.mode === 'cpu' ? '' : ' style="display:none"') + '><label class="kl-lbl">Bilgisayarın seviyesi</label><select class="kl-select" id="kl-level"><option value="easy"' + (d.level === 'easy' ? ' selected' : '') + '>Kolay</option><option value="normal"' + (d.level === 'normal' ? ' selected' : '') + '>Orta</option><option value="hard"' + (d.level === 'hard' ? ' selected' : '') + '>Zor</option></select></div>' +
    '<div><label class="kl-lbl">Sözlük denetimi</label><select class="kl-select" id="kl-dict"><option value="warn"' + (d.dict === 'warn' ? ' selected' : '') + '>Uyarılı (sözlükte yoksa sorar)</option><option value="strict"' + (d.dict === 'strict' ? ' selected' : '') + '>Sıkı (geçersiz kelime reddedilir)</option><option value="off"' + (d.dict === 'off' ? ' selected' : '') + '>Kapalı (güven esaslı)</option></select></div>' +
    '</div><div id="kl-names" class="kl-grid2"></div>' +
    '<div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="kl-btn pri" data-a="start">🎲 Oyunu Başlat</button></div>' +
    '<p style="font-size:12px;opacity:.7;margin:12px 0 0">Kurallar: 7 taşlık istaka · ilk kelime ★ karesinden geçer · H2/H3 harf, K2/K3 kelime puanıdır · 7 taşı birden kullanana +50 bingo · joker (boş taş) istediğin harf olur, puanı 0\'dır. Sözlük, Türkçe sözlük kökleridir; çekimli/ekli sözcükler listede olmayabilir (Uyarılı modda yine oynayabilirsin).</p></div>';
  rootEl.innerHTML = h;
  function names() {
    var mode = rootEl.querySelector('#kl-mode').value, n = mode === 'cpu' ? 1 : parseInt(rootEl.querySelector('#kl-n').value, 10), s = '';
    for (var i = 0; i < n; i++) s += '<div><label class="kl-lbl">' + (i + 1) + '. oyuncu adı</label><input class="kl-input" data-nm="' + i + '" maxlength="18" value="' + esc(d.names[i]) + '"></div>';
    rootEl.querySelector('#kl-names').innerHTML = s;
  }
  names();
  rootEl.querySelector('#kl-mode').onchange = function () { d.mode = this.value; rootEl.querySelector('#kl-nwrap').style.display = d.mode === 'cpu' ? 'none' : ''; rootEl.querySelector('#kl-lwrap').style.display = d.mode === 'cpu' ? '' : 'none'; names(); };
  rootEl.querySelector('#kl-n').onchange = function () { d.n = parseInt(this.value, 10); names(); };
  rootEl.querySelector('#kl-names').oninput = function (e) { var i = e.target.getAttribute('data-nm'); if (i != null) d.names[i] = e.target.value; };
}

function startFromSetup() {
  var d = cfgDraft, players = [];
  d.dict = rootEl.querySelector('#kl-dict').value; d.level = rootEl.querySelector('#kl-level').value;
  if (d.mode === 'cpu') { players.push({name:(d.names[0] || 'Oyuncu').trim() || 'Oyuncu', cpu:false}); players.push({name:'🤖 Bilgisayar', cpu:true}); }
  else for (var i = 0; i < d.n; i++) players.push({name:(d.names[i] || ('Oyuncu ' + (i + 1))).trim() || ('Oyuncu ' + (i + 1)), cpu:false});
  G = newGame({players:players, dict:d.dict, level:d.level});
  pend = []; selIdx = -1; lastCells = []; msg = {t:'', err:false}; view = 'game';
  curtain = humans() > 1;
  saveG(); render(); maybeCpu();
}

function pendAt(r, c) { for (var i = 0; i < pend.length; i++) if (pend[i].r === r && pend[i].c === c) return pend[i]; return null; }

function tileHTML(ch, joker, cls) { return '<div class="kl-tile ' + (joker ? 'jk ' : '') + (cls || '') + '">' + esc(ch) + (joker ? '' : '<sub>' + PTS[ch] + '</sub>') + '</div>'; }

function render() {
  if (view === 'setup' || !G) return renderSetup();
  var p = cur(), isCpu = p.cpu, hide = curtain && !isCpu && humans() > 1;
  var cells = '';
  for (var r = 0; r < 15; r++) for (var c = 0; c < 15; c++) {
    var k = r * 15 + c, b = G.board[k], pe = pendAt(r, c), pm = PREM[k], cls = 'kl-cell' + (b || pe ? '' : (pm ? ' ' + pm : '')) + (lastCells.indexOf(k) > -1 ? ' last' : '');
    var inner = '';
    if (b) inner = tileHTML(b.ch, b.joker);
    else if (pe) inner = '<div class="kl-tile pend ' + (pe.joker ? 'jk' : '') + '" draggable="true" data-pc="' + k + '">' + esc(pe.ch) + (pe.joker ? '' : '<sub>' + PTS[pe.ch] + '</sub>') + '</div>';
    else if (r === 7 && c === 7) inner = '★';
    else if (pm) inner = pm === 'K3' ? 'K3' : pm === 'K2' ? 'K2' : pm === 'H3' ? 'H3' : 'H2';
    cells += '<div class="' + cls + '" data-r="' + r + '" data-c="' + c + '">' + inner + '</div>';
  }
  var usedIdx = {}; pend.forEach(function (x) { usedIdx[x.i] = true; });
  var rack = '';
  if (isCpu) rack = '<div class="kl-curtain" style="cursor:default">🤖 Bilgisayar düşünüyor…</div>';
  else if (hide) rack = '<div class="kl-curtain" data-a="reveal">🔒 Sıra ' + esc(p.name) + '\'de<br><small>Taşlarını görmek için dokun</small></div>';
  else p.rack.forEach(function (t, i) {
    rack += '<div class="kl-rt' + (selIdx === i ? ' sel' : '') + (usedIdx[i] ? ' gone' : '') + '" data-ri="' + i + '" draggable="true">' + tileHTML(t === '?' ? ' ' : t, t === '?') + (t === '?' ? '<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:20px;color:#7a5aa8;font-weight:800">★</span>' : '') + '</div>';
  });
  var scores = G.players.map(function (q, i) { return '<div class="kl-score' + (i === G.turn && !G.over ? ' turn' : '') + '"><span>' + (i === G.turn && !G.over ? '▶ ' : '') + esc(q.name) + '</span><b>' + q.score + '</b></div>'; }).join('');
  var log = G.log.slice(-40).reverse().map(function (l) { return '<div>' + l + '</div>'; }).join('') || '<div style="opacity:.6">Henüz hamle yok.</div>';
  var dis = (isCpu || hide || G.over) ? ' disabled' : '';
  var h = '<div class="kl-head"><div><h2>🔤 Kelimelik</h2><p>' + (G.over ? '🏁 Oyun bitti' : 'Sıra: <b>' + esc(p.name) + '</b> · Torbada ' + G.bag.length + ' taş') + '</p></div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="kl-btn sm" data-a="rules">📖 Kurallar</button><button class="kl-btn sm" data-a="newgame">🆕 Yeni Oyun</button></div></div>' +
    '<div class="kl-wrap"><div class="kl-bw"><div class="kl-board" id="kl-board">' + cells + '</div></div>' +
    '<div class="kl-side"><div class="kl-card" style="padding:10px"><div style="display:flex;flex-direction:column;gap:6px">' + scores + '</div></div>' +
    '<div class="kl-rack" id="kl-rack">' + rack + '</div>' +
    '<div class="kl-msg' + (msg.err ? ' err' : '') + '">' + esc(msg.t) + '</div>' +
    '<div class="kl-actions"><button class="kl-btn pri wide" data-a="play"' + dis + '>✅ Oyna' + (pend.length ? ' (' + pend.length + ' taş)' : '') + '</button>' +
    '<button class="kl-btn" data-a="recall"' + dis + '>↩ Geri al</button><button class="kl-btn" data-a="shuffle"' + dis + '>🔀 Karıştır</button>' +
    '<button class="kl-btn" data-a="exchange"' + dis + '>♻ Taş değiştir</button><button class="kl-btn" data-a="pass"' + dis + '>⏭ Pas</button>' +
    '<button class="kl-btn wide" data-a="hint"' + dis + '>💡 İpucu (en iyi hamleyi göster)</button></div>' +
    '<div class="kl-card" style="padding:10px"><div style="font-weight:800;font-size:13px;color:var(--kl-d);margin-bottom:4px">📜 Hamleler</div><div class="kl-log">' + log + '</div></div></div></div>';
  rootEl.innerHTML = h;
}

function modal(html, wire) {
  var o = document.createElement('div'); o.className = 'kl-overlay'; o.innerHTML = '<div class="kl-modal">' + html + '</div>';
  o.addEventListener('click', function (e) { if (e.target === o) close(); });
  function close() { if (o.parentNode) o.parentNode.removeChild(o); }
  document.body.appendChild(o); if (wire) wire(o, close); return close;
}

function placeFromRack(i, r, c) {
  var p = cur(), t = p.rack[i];
  if (G.board[r * 15 + c] || pendAt(r, c) || t == null) return;
  if (pend.some(function (x) { return x.i === i; })) return;
  if (t === '?') {
    modal('<h3>Joker hangi harf olsun?</h3><div class="kl-letters">' + ALPHA.map(function (a) { return '<button class="kl-btn" data-l="' + a + '">' + a + '</button>'; }).join('') + '</div>', function (o, close) {
      o.addEventListener('click', function (e) { var l = e.target.getAttribute && e.target.getAttribute('data-l'); if (l) { pend.push({r:r, c:c, i:i, ch:l, joker:true}); selIdx = -1; close(); render(); } });
    });
  } else { pend.push({r:r, c:c, i:i, ch:t, joker:false}); selIdx = -1; render(); }
}
function returnPending(r, c) { pend = pend.filter(function (x) { return !(x.r === r && x.c === c); }); render(); }

function onClick(e) {
  var t = e.target, a = t.closest('[data-a]');
  if (a) { return act(a.getAttribute('data-a')); }
  var rt = t.closest('.kl-rt');
  if (rt && !G.over) { var i = parseInt(rt.getAttribute('data-ri'), 10); if (!rt.classList.contains('gone')) { selIdx = (selIdx === i) ? -1 : i; render(); } return; }
  var cell = t.closest('.kl-cell');
  if (cell && G && !G.over) {
    var r = parseInt(cell.getAttribute('data-r'), 10), c = parseInt(cell.getAttribute('data-c'), 10);
    if (pendAt(r, c)) return returnPending(r, c);
    if (selIdx > -1 && !cur().cpu) placeFromRack(selIdx, r, c);
  }
}

var drag = null;
function onDragStart(e) {
  var rt = e.target.closest && e.target.closest('.kl-rt'), pc = e.target.closest && e.target.closest('[data-pc]');
  if (rt) drag = {from:'rack', i:parseInt(rt.getAttribute('data-ri'), 10)};
  else if (pc) { var k = parseInt(pc.getAttribute('data-pc'), 10); drag = {from:'cell', r:Math.floor(k / 15), c:k % 15}; }
  else return;
  try { e.dataTransfer.setData('text/plain', 'x'); e.dataTransfer.effectAllowed = 'move'; } catch (er) {}
}
function onDragOver(e) { if (drag && (e.target.closest('.kl-cell') || e.target.closest('#kl-rack'))) e.preventDefault(); }
function onDrop(e) {
  if (!drag) return; e.preventDefault();
  var cell = e.target.closest('.kl-cell'), d = drag; drag = null;
  if (cell) {
    var r = parseInt(cell.getAttribute('data-r'), 10), c = parseInt(cell.getAttribute('data-c'), 10);
    if (d.from === 'rack') placeFromRack(d.i, r, c);
    else if (!G.board[r * 15 + c] && !pendAt(r, c)) { var pe = pendAt(d.r, d.c); if (pe) { pe.r = r; pe.c = c; render(); } }
  } else if (e.target.closest('#kl-rack') && d.from === 'cell') returnPending(d.r, d.c);
}

function act(a) {
  if (a === 'start') return startFromSetup();
  if (a === 'resume') { var s = loadG(); if (s) { G = s; pend = []; selIdx = -1; view = 'game'; curtain = humans() > 1; render(); maybeCpu(); } return; }
  if (a === 'newgame') { if (G && !G.over && !confirm('Mevcut oyun silinecek. Yeni oyun kurulsun mu?')) return; clearG(); G = null; view = 'setup'; render(); return; }
  if (a === 'rules') return showRules();
  if (!G) return;
  if (a === 'reveal') { curtain = false; render(); return; }
  if (G.over || cur().cpu) return;
  if (a === 'recall') { pend = []; selIdx = -1; setMsg(''); render(); }
  else if (a === 'shuffle') { shuffle(cur().rack); pend = []; render(); }
  else if (a === 'play') submitMove();
  else if (a === 'pass') { if (confirm('Pas geçilsin mi?')) { pend = []; G.log.push('<b>' + esc(cur().name) + '</b> pas geçti.'); G.passes++; lastCells = []; endTurn(); } }
  else if (a === 'exchange') exchangeUI();
  else if (a === 'hint') hint();
}

function showRules() {
  modal('<h3>📖 Kelimelik kuralları</h3><div style="font-size:13.5px;line-height:1.6">' +
    '<p>• Her oyuncunun 7 taşı vardır. Sırası gelen, taşlarını <b>tek satır veya sütuna</b> dizerek kelime kurar.</p>' +
    '<p>• İlk kelime ortadaki <b>★</b> karesinden geçer. Sonraki kelimeler tahtadaki harflere <b>değmelidir</b>.</p>' +
    '<p>• <b>H2/H3</b>: harf puanını 2/3 katlar. <b>K2/K3</b>: kelime puanını 2/3 katlar (yalnızca yeni konan taşlar için geçerlidir).</p>' +
    '<p>• 7 taşın hepsini kullanırsan <b>+50 bingo</b> puanı alırsın. Joker (★ taş) istediğin harf yerine geçer, puanı 0\'dır.</p>' +
    '<p>• Taşlarla yan yana oluşan tüm kelimeler geçerli olmalıdır; hepsinin puanı toplanır.</p>' +
    '<p>• <b>Taş değiştir</b> (torbada en az 7 taş varsa) ve <b>Pas</b> sırayı geçirir. Üst üste herkes iki tur pas geçerse oyun biter.</p>' +
    '<p>• Biri tüm taşlarını bitirip torba boşsa oyun biter; kalan taşların puanı düşülür.</p>' +
    '<p>• Taşı seçip kareye dokun ya da sürükle-bırak yap. Yerleştirilmiş taşa dokunursan geri döner.</p></div>' +
    '<button class="kl-btn pri" style="margin-top:10px" data-close>Tamam</button>', function (o, close) { o.querySelector('[data-close]').onclick = close; });
}

function hint() {
  if (!Dict.w) return;
  setMsg('💡 En iyi hamle aranıyor…');
  setTimeout(function () {
    var p = cur(); pend = [];
    var mv = genMoves(G.board, p.rack, {maxNodes:300000});
    if (!mv.length) { setMsg('Uygun hamle bulunamadı; taş değiştirmeyi dene.', true); render(); return; }
    var best = mv[0];
    // Taşları rafta eşle
    var used = {};
    best.pl.forEach(function (x) {
      var want = x.joker ? '?' : x.ch, idx = -1;
      for (var i = 0; i < p.rack.length; i++) if (!used[i] && p.rack[i] === want) { idx = i; break; }
      if (idx > -1) { used[idx] = true; pend.push({r:x.r, c:x.c, i:idx, ch:x.ch, joker:x.joker}); }
    });
    render(); setMsg('💡 ' + best.words.map(function (w) { return w.w; }).join(', ') + ' — ' + best.total + ' puan. İstersen değiştirip oynayabilirsin.');
  }, 30);
}

function exchangeUI() {
  if (G.bag.length < 7) return setMsg('Torbada 7\'den az taş var; değiştirme yapılamaz.', true);
  var p = cur(); pend = [];
  modal('<h3>♻ Hangi taşlar değişsin?</h3><div class="kl-rack" style="background:var(--kl-d)" id="kl-ex">' + p.rack.map(function (t, i) { return '<div class="kl-rt" data-x="' + i + '" style="--cell:44px">' + tileHTML(t === '?' ? '★' : t, t === '?') + '</div>'; }).join('') + '</div>' +
    '<p style="font-size:12px;opacity:.7">Değiştirmek istediğin taşlara dokun.</p><div style="display:flex;gap:8px"><button class="kl-btn pri" data-ok>Değiştir</button><button class="kl-btn" data-cancel>Vazgeç</button></div>', function (o, close) {
    var sel = {};
    o.querySelector('#kl-ex').addEventListener('click', function (e) { var x = e.target.closest('[data-x]'); if (!x) return; var i = x.getAttribute('data-x'); sel[i] = !sel[i]; x.classList.toggle('sel', !!sel[i]); });
    o.querySelector('[data-cancel]').onclick = close;
    o.querySelector('[data-ok]').onclick = function () {
      var idxs = Object.keys(sel).filter(function (k) { return sel[k]; }).map(Number).sort(function (a, b) { return b - a; });
      if (!idxs.length) return;
      var out = []; idxs.forEach(function (i) { out.push(p.rack.splice(i, 1)[0]); });
      while (p.rack.length < 7 && G.bag.length) p.rack.push(G.bag.pop());
      out.forEach(function (t) { G.bag.push(t); }); shuffle(G.bag);
      G.log.push('<b>' + esc(p.name) + '</b> ' + idxs.length + ' taş değiştirdi.'); G.passes++; lastCells = [];
      close(); endTurn();
    };
  });
}

function submitMove() {
  if (!pend.length) return setMsg('Önce taşlarını tahtaya diz.', true);
  var p = cur();
  var pl = pend.map(function (x) { return {r:x.r, c:x.c, ch:x.ch, joker:x.joker}; });
  var ev = evalMove(G.board, pl);
  if (!ev.ok) return setMsg(ev.err, true);
  var bad = [];
  if (G.cfg.dict !== 'off' && Dict.w) ev.words.forEach(function (w) { if (!Dict.has(w.w)) bad.push(w.w); });
  if (bad.length) {
    if (G.cfg.dict === 'strict') return setMsg('Sözlükte yok: ' + bad.join(', '), true);
    if (!confirm('Şu kelimeler sözlükte bulunamadı: ' + bad.join(', ') + '\n\nYine de oynansın mı? (Rakibin itirazı güvene dayanır.)')) return;
  }
  applyMove(p, pend.map(function (x) { return x.i; }), pl, ev, bad);
}

function applyMove(p, rackIdxs, pl, ev, bad) {
  pl.forEach(function (x) { G.board[x.r * 15 + x.c] = {ch:x.ch, joker:x.joker}; });
  rackIdxs.sort(function (a, b) { return b - a; }).forEach(function (i) { p.rack.splice(i, 1); });
  var drew = 0; while (p.rack.length < 7 && G.bag.length) { p.rack.push(G.bag.pop()); drew++; }
  p.score += ev.total; G.passes = 0;
  lastCells = pl.map(function (x) { return x.r * 15 + x.c; });
  G.log.push('<b>' + esc(p.name) + '</b>: ' + ev.words.map(function (w) { return esc(w.w) + ' (' + w.score + ')'; }).join(' + ') + (ev.bingo ? ' +50 🎉' : '') + ' = <b>' + ev.total + '</b>' + (bad && bad.length ? ' ⚠' : ''));
  pend = []; selIdx = -1;
  if (!p.rack.length && !G.bag.length) return finish(p);
  endTurn();
}

function endTurn() {
  setMsg('');
  if (G.passes >= G.players.length * 2) return finish(null);
  G.turn = (G.turn + 1) % G.players.length;
  pend = []; selIdx = -1;
  curtain = humans() > 1;
  saveG(); render(); maybeCpu();
}

function finish(outPlayer) {
  G.over = true;
  G.players.forEach(function (q) { var left = q.rack.reduce(function (s, t) { return s + PTS[t]; }, 0); q.score -= left; if (outPlayer && q !== outPlayer) outPlayer.score += left; });
  saveG(); render();
  var sorted = G.players.slice().sort(function (a, b) { return b.score - a.score; });
  var tie = sorted.length > 1 && sorted[0].score === sorted[1].score;
  modal('<h3>🏁 Oyun bitti!</h3><p style="font-size:15px">' + (tie ? '🤝 Berabere!' : '🏆 Kazanan: <b>' + esc(sorted[0].name) + '</b>') + '</p>' +
    sorted.map(function (q) { return '<div class="kl-score" style="margin-bottom:6px"><span>' + esc(q.name) + '</span><b>' + q.score + '</b></div>'; }).join('') +
    '<p style="font-size:12px;opacity:.7">Kalan taşların puanı düşüldü.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="kl-btn pri" data-new>🆕 Yeni oyun</button><button class="kl-btn" data-close>Kapat</button></div>', function (o, close) {
    o.querySelector('[data-close]').onclick = close;
    o.querySelector('[data-new]').onclick = function () { close(); clearG(); G = null; view = 'setup'; render(); };
  });
}

function maybeCpu() {
  if (!G || G.over || !cur().cpu || busy) return;
  busy = true; setMsg('');
  setTimeout(function () {
    try {
      var p = cur(), mv = genMoves(G.board, p.rack, {maxNodes:G.cfg.level === 'hard' ? 450000 : 250000});
      if (!mv.length) {
        if (G.bag.length >= 7) {
          var all = p.rack.splice(0, p.rack.length); while (p.rack.length < 7 && G.bag.length) p.rack.push(G.bag.pop()); all.forEach(function (t) { G.bag.push(t); }); shuffle(G.bag);
          G.log.push('<b>' + esc(p.name) + '</b> taşlarını değiştirdi.');
        } else G.log.push('<b>' + esc(p.name) + '</b> pas geçti.');
        G.passes++; lastCells = []; busy = false; return endTurn();
      }
      var idx = 0, n = mv.length;
      if (G.cfg.level === 'easy') idx = Math.floor(n * (0.45 + Math.random() * 0.55));
      else if (G.cfg.level === 'normal') idx = Math.floor(Math.random() * Math.max(1, Math.min(n, Math.ceil(n * 0.12), 12)));
      idx = Math.min(idx, n - 1);
      var m = mv[idx], used = {}, ridx = [];
      m.pl.forEach(function (x) {
        var want = x.joker ? '?' : x.ch;
        for (var i = 0; i < p.rack.length; i++) if (!used[i] && p.rack[i] === want) { used[i] = true; ridx.push(i); break; }
      });
      var ev = evalMove(G.board, m.pl);
      busy = false;
      applyMove(p, ridx, m.pl, ev, []);
    } catch (err) { busy = false; G.passes++; G.log.push('<b>' + esc(cur().name) + '</b> pas geçti.'); endTurn(); }
  }, 700);
}

function initKelimelik() {
  rootEl = document.getElementById('kl-root'); if (!rootEl) return;
  if (!rootEl.__wired) {
    rootEl.__wired = true;
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('dragstart', onDragStart);
    rootEl.addEventListener('dragover', onDragOver);
    rootEl.addEventListener('drop', onDrop);
    rootEl.addEventListener('dragend', function () { drag = null; });
  }
  dictBanner(rootEl, function () {
    if (!G) { var s = loadG(); if (s && !s.over) { cfgDraft = cfgDraft || null; } }
    view = G ? 'game' : 'setup'; render(); if (G) maybeCpu();
  });
}
root.kelimelikAc = initKelimelik;

/* ====================================================== KELİME ANTRENÖRÜ === */
var anRoot = null, anSub = 'sorgu';
var AN_KEY = 'bkvAntrenmanV1';
function anGet() { try { return JSON.parse(localStorage.getItem(AN_KEY) || '{}') || {}; } catch (e) { return {}; } }
function anSet(o) { try { localStorage.setItem(AN_KEY, JSON.stringify(o)); } catch (e) {} }
function chips(list, max) { max = max || 150; var s = ''; list.slice(0, max).forEach(function (x) { s += '<span class="an-chip">' + esc(x.w) + '<small>' + x.score + '</small></span>'; }); if (list.length > max) s += '<span class="an-chip" style="opacity:.7">+' + (list.length - max) + ' kelime daha</span>'; return s || '<span style="opacity:.7;font-size:13px">Sonuç yok.</span>'; }
function tilesRow(str) { var s = ''; str.split('').forEach(function (ch) { s += ch === '?' ? '<div class="kl-tile jk">★</div>' : tileHTML(ch, false); }); return '<div class="an-tiles">' + s + '</div>'; }

function anTabs() {
  var T = [['sorgu','🔎 Kelime Sorgula'],['istaka','🧩 İstaka Çözücü'],['gunluk','🎯 Günün İstakası'],['bingo','⚡ Bingo Avı'],['kisa','📖 Kısa Kelimeler']];
  return '<div class="an-tabs">' + T.map(function (t) { return '<button data-an="' + t[0] + '" class="' + (anSub === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>';
}

function anRender() {
  var h = '<div class="kl-head"><div><h2>🧠 Kelime Antrenörü</h2><p>Scrabble\'da hızlanmak için araçlar: kelime sorgula, istakadan kelime bul, günlük meydan okuma ve bingo çalışması.</p></div></div>' + anTabs() + '<div id="an-body"></div>';
  anRoot.innerHTML = h; anBody();
}
function anBody() {
  var b = anRoot.querySelector('#an-body');
  ({sorgu:anSorgu, istaka:anIstaka, gunluk:anGunluk, bingo:anBingo, kisa:anKisa})[anSub](b);
}

function anSorgu(b) {
  b.innerHTML = '<div class="kl-card"><label class="kl-lbl" style="margin-top:0">Bir kelime yaz</label><div style="display:flex;gap:8px"><input class="kl-input" id="an-q" maxlength="15" placeholder="örn. kelime" autocomplete="off"><button class="kl-btn pri" id="an-qb">Sorgula</button></div><div id="an-qr" style="margin-top:12px"></div></div>';
  function run() {
    var w = trUp(b.querySelector('#an-q').value.trim().replace(/\s+/g, '')), o = b.querySelector('#an-qr');
    if (!w) { o.innerHTML = ''; return; }
    if (!/^[A-ZÇĞİÖŞÜ]+$/.test(w)) { o.innerHTML = '<span class="an-no">Yalnızca Türkçe harf kullan.</span>'; return; }
    var ok = Dict.has(w), pts = plainScore(w);
    var key = w.split('').sort().join(''), an = [], W = Dict.w;
    for (var i = 0; i < W.length; i++) { var x = W[i]; if (x.length === w.length && x !== w && x.split('').sort().join('') === key) an.push({w:x, score:plainScore(x)}); }
    var rng = Dict.range(w, 0, W.length), starts = []; for (var j = rng[0]; j < rng[1] && starts.length < 40; j++) if (W[j] !== w) starts.push({w:W[j], score:plainScore(W[j])});
    o.innerHTML = tilesRow(w) + '<div style="text-align:center;font-size:16px">' + (ok ? '<span class="an-ok">✅ ' + esc(w) + ' sözlükte VAR</span>' : '<span class="an-no">❌ ' + esc(w) + ' sözlükte yok</span>') + ' · harf puanı <b>' + pts + '</b>' + (w.length === 7 ? ' (+50 bingo)' : '') + '</div>' +
      '<div class="an-h">🔁 Aynı harflerle kurulan diğer kelimeler</div><div class="an-res">' + chips(an) + '</div>' +
      '<div class="an-h">🔤 ' + esc(w) + ' ile başlayanlar</div><div class="an-res">' + chips(starts, 40) + '</div>';
  }
  b.querySelector('#an-qb').onclick = run; b.querySelector('#an-q').onkeydown = function (e) { if (e.key === 'Enter') run(); };
}

function anIstaka(b) {
  b.innerHTML = '<div class="kl-card"><label class="kl-lbl" style="margin-top:0">İstakandaki harfleri yaz (joker için ? kullan, en fazla 15)</label><div style="display:flex;gap:8px"><input class="kl-input" id="an-r" maxlength="15" placeholder="örn. KELİMEA?" autocomplete="off"><button class="kl-btn pri" id="an-rb">Kelimeleri bul</button></div>' +
    '<div class="kl-grid2" style="margin-top:6px"><div><label class="kl-lbl">…ile başlayan (isteğe bağlı)</label><input class="kl-input" id="an-s" maxlength="8"></div><div><label class="kl-lbl">…ile biten (isteğe bağlı)</label><input class="kl-input" id="an-e" maxlength="8"></div><div><label class="kl-lbl">…içeren (isteğe bağlı)</label><input class="kl-input" id="an-h" maxlength="8"></div></div>' +
    '<div id="an-rr" style="margin-top:12px"></div></div>';
  function run() {
    var s = trUp(b.querySelector('#an-r').value.replace(/\s+/g, '')), o = b.querySelector('#an-rr');
    if (s.length < 2) { o.innerHTML = '<span class="an-no">En az 2 harf yaz.</span>'; return; }
    if (!/^[A-ZÇĞİÖŞÜ?]+$/.test(s)) { o.innerHTML = '<span class="an-no">Yalnızca Türkçe harf ve ? kullan.</span>'; return; }
    var f = function (id) { var v = trUp(b.querySelector(id).value.trim()); return v || undefined; };
    var res = solveRack(s.split(''), {starts:f('#an-s'), ends:f('#an-e'), has:f('#an-h')});
    var groups = {}; res.forEach(function (x) { (groups[x.len] = groups[x.len] || []).push(x); });
    var lens = Object.keys(groups).map(Number).sort(function (a, c) { return c - a; });
    var h = tilesRow(s) + '<div style="text-align:center;font-size:14px"><b>' + res.length + '</b> kelime bulundu' + (res.length ? ' · en yüksek puan: <b>' + esc(res[0].w) + ' (' + res[0].score + ')</b>' : '') + '</div>';
    if (res.length) h += '<div class="an-h">🏅 Puana göre ilk 30</div><div class="an-res">' + chips(res, 30) + '</div>';
    lens.forEach(function (L) { h += '<div class="an-h">' + L + ' harfli (' + groups[L].length + ')</div><div class="an-res">' + chips(groups[L], 60) + '</div>'; });
    o.innerHTML = h;
  }
  b.querySelector('#an-rb').onclick = run; b.querySelector('#an-r').onkeydown = function (e) { if (e.key === 'Enter') run(); };
}

function todayKey() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dailyRack(key) {
  var seed = 0; for (var i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) >>> 0;
  for (var tries = 0; tries < 40; tries++) {
    var rnd = mulberry32(seed + tries * 7919), bag = shuffle(fullBag().filter(function (t) { return t !== '?'; }), rnd), rack = bag.slice(0, 7);
    var v = rack.filter(function (t) { return VOWELS.indexOf(t) > -1; }).length;
    if (v < 2 || v > 4) continue;
    var res = solveRack(rack, {});
    if (res.length >= 12 && res[0].score >= 14) return {rack:rack, best:res};
  }
  var rk = 'KELİMEA'.split(''); return {rack:rk, best:solveRack(rk, {})};
}
function anGunluk(b) {
  var key = todayKey(), st = anGet(), day = (st.daily && st.daily[key]) || null, dr = dailyRack(key);
  b.innerHTML = '<div class="kl-card"><div style="text-align:center"><b>🎯 ' + key + ' günlük istakası</b><div style="font-size:12.5px;opacity:.75">Bu istakayla kurabileceğin en yüksek puanlı kelimeyi bul. Herkes aynı harfleri alır.</div></div>' + tilesRow(dr.rack.join('')) +
    '<div style="display:flex;gap:8px;max-width:420px;margin:0 auto"><input class="kl-input" id="an-g" maxlength="7" placeholder="kelimeni yaz" autocomplete="off"' + (day ? ' disabled' : '') + '><button class="kl-btn pri" id="an-gb"' + (day ? ' disabled' : '') + '>Gönder</button></div>' +
    '<div id="an-gr" style="text-align:center;margin-top:12px"></div><div style="text-align:center;font-size:12.5px;opacity:.75;margin-top:8px">🔥 Seri: <b>' + (st.streak || 0) + '</b> gün · 🏆 En iyi gün puanı: <b>' + (st.bestDay || 0) + '</b></div></div>';
  var out = b.querySelector('#an-gr');
  function show(w, score) {
    var best = dr.best[0], pct = Math.round(score / best.score * 100);
    out.innerHTML = '<div style="font-size:17px"><b>' + esc(w) + '</b> → <b>' + score + '</b> puan (%' + pct + ')</div><div style="margin-top:6px">En iyi cevap: <span class="an-chip">' + esc(best.w) + '<small>' + best.score + '</small></span></div>' +
      '<div class="an-h" style="text-align:center">Diğer iyi cevaplar</div><div class="an-res" style="justify-content:center">' + chips(dr.best.slice(0, 12)) + '</div>';
  }
  if (day) show(day.w, day.s);
  b.querySelector('#an-gb').onclick = function () {
    var w = trUp(b.querySelector('#an-g').value.trim());
    if (w.length < 2) { out.innerHTML = '<span class="an-no">En az 2 harf.</span>'; return; }
    var found = dr.best.filter(function (x) { return x.w === w; })[0];
    if (!found) { out.innerHTML = Dict.has(w) ? '<span class="an-no">Bu kelime istakandaki harflerle kurulamıyor.</span>' : '<span class="an-no">Sözlükte bulunamadı.</span>'; return; }
    var s2 = anGet(); s2.daily = s2.daily || {}; s2.daily[key] = {w:w, s:found.score};
    var y = new Date(); y.setDate(y.getDate() - 1); var yk = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
    s2.streak = (s2.daily[yk] ? (s2.streak || 0) : 0) + 1; s2.bestDay = Math.max(s2.bestDay || 0, found.score); anSet(s2);
    b.querySelector('#an-g').disabled = true; b.querySelector('#an-gb').disabled = true; show(w, found.score);
  };
  b.querySelector('#an-g').onkeydown = function (e) { if (e.key === 'Enter') b.querySelector('#an-gb').click(); };
}

var bingoTimer = null;
function anBingo(b) {
  var W = Dict.w, sevens = [];
  b.innerHTML = '<div class="kl-card" style="text-align:center"><b>⚡ Bingo Avı</b><div style="font-size:12.5px;opacity:.75;margin:4px 0 8px">7 harfin hepsini kullanarak sözlükte geçerli bir kelime kur. 90 saniyede kaç tane bulabilirsin?</div><div id="an-bt"></div></div>';
  var box = b.querySelector('#an-bt');
  function start() {
    if (!sevens.length) for (var i = 0; i < W.length; i++) if (W[i].length === 7) sevens.push(W[i]);
    var left = 90, found = 0, round = null, solved = {};
    function nextRound() {
      var w = sevens[Math.floor(Math.random() * sevens.length)];
      round = {w:w, letters:shuffle(w.split('')).join('')};
      var key = w.split('').sort().join(''); round.ans = sevens.filter(function (x) { return x.split('').sort().join('') === key; });
      draw();
    }
    function draw(res) {
      box.innerHTML = '<div style="font-size:13px">⏱ <b id="an-tl">' + left + '</b> sn · ✅ <b>' + found + '</b> bulundu</div>' + tilesRow(round.letters) +
        '<div style="display:flex;gap:8px;max-width:420px;margin:0 auto"><input class="kl-input" id="an-bi" maxlength="7" autocomplete="off" placeholder="7 harfli kelime"><button class="kl-btn pri" id="an-bg">Gönder</button><button class="kl-btn" id="an-bs">Geç</button></div><div style="min-height:24px;margin-top:8px;font-weight:700">' + (res || '') + '</div>';
      var inp = box.querySelector('#an-bi'); inp.focus();
      box.querySelector('#an-bg').onclick = function () {
        var v = trUp(inp.value.trim());
        if (round.ans.indexOf(v) > -1) { found++; nextRound(); draw('<span class="an-ok">✅ Doğru! ' + esc(v) + '</span>'); }
        else draw('<span class="an-no">' + (v.length === 7 ? 'Bu harflerle olmadı, tekrar dene.' : '7 harf kullanmalısın.') + '</span>');
      };
      box.querySelector('#an-bs').onclick = function () { var old = round.ans[0]; nextRound(); draw('Geçildi: ' + esc(old)); };
      inp.onkeydown = function (e) { if (e.key === 'Enter') box.querySelector('#an-bg').click(); };
    }
    clearInterval(bingoTimer);
    bingoTimer = setInterval(function () {
      if (!anRoot || !document.getElementById('an-bt')) { clearInterval(bingoTimer); return; }
      left--; var el = document.getElementById('an-tl'); if (el) el.textContent = left;
      if (left <= 0) {
        clearInterval(bingoTimer); var s = anGet(); s.bingoBest = Math.max(s.bingoBest || 0, found); anSet(s);
        box.innerHTML = '<div style="font-size:20px;font-weight:800;color:var(--kl-d)">⏱ Süre doldu!</div><div style="font-size:16px;margin:8px 0">Bu turda <b>' + found + '</b> bingo buldun. 🏆 En iyi: <b>' + s.bingoBest + '</b></div><button class="kl-btn pri" id="an-ba">🔄 Tekrar oyna</button>';
        box.querySelector('#an-ba').onclick = start;
      }
    }, 1000);
    nextRound();
  }
  var best = anGet().bingoBest || 0;
  box.innerHTML = '<div style="margin:8px 0">🏆 En iyi skorun: <b>' + best + '</b></div><button class="kl-btn pri" id="an-bgo">▶ Başla</button>';
  box.querySelector('#an-bgo').onclick = start;
}

function anKisa(b) {
  b.innerHTML = '<div class="kl-card"><div class="kl-grid2"><div><label class="kl-lbl" style="margin-top:0">Uzunluk</label><select class="kl-select" id="an-kl"><option value="2">2 harfli</option><option value="3">3 harfli</option></select></div><div><label class="kl-lbl" style="margin-top:0">Şu harfi içerenler (isteğe bağlı)</label><input class="kl-input" id="an-kh" maxlength="1" placeholder="örn. J, Ğ, F, V…"></div></div>' +
    '<p style="font-size:12.5px;opacity:.75;margin:8px 0 0">Kısa kelimeler, sıkışık tahtada puan toplamanın en kolay yoludur. Yüksek puanlı harfleri (J, Ğ, F, V, Ö, H, P) içeren kısa kelimeleri ezberle.</p><div id="an-kr" style="margin-top:8px"></div></div>';
  function run() {
    var L = parseInt(b.querySelector('#an-kl').value, 10), h = trUp(b.querySelector('#an-kh').value.trim()), W = Dict.w, list = [];
    for (var i = 0; i < W.length; i++) if (W[i].length === L && (!h || W[i].indexOf(h) > -1)) list.push({w:W[i], score:plainScore(W[i])});
    list.sort(function (a, c) { return c.score - a.score || (a.w < c.w ? -1 : 1); });
    b.querySelector('#an-kr').innerHTML = '<div style="font-size:13px"><b>' + list.length + '</b> kelime</div><div class="an-res">' + chips(list, 400) + '</div>';
  }
  b.querySelector('#an-kl').onchange = run; b.querySelector('#an-kh').oninput = run; run();
}

function initAntrenman() {
  anRoot = document.getElementById('an-root'); if (!anRoot) return;
  if (!anRoot.__wired) {
    anRoot.__wired = true;
    anRoot.addEventListener('click', function (e) { var t = e.target.closest('[data-an]'); if (t) { anSub = t.getAttribute('data-an'); clearInterval(bingoTimer); anRender(); } });
  }
  dictBanner(anRoot, anRender);
}
root.antrenmanAc = initAntrenman;

})(typeof window !== 'undefined' ? window : globalThis);
