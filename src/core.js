// Pure logic: no DOM, so it can be tested in Node.
const Core = (() => {
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const sep = /^sep=(.)\r?\n/i.exec(text);
    if (sep) text = text.slice(sep[0].length);
    const first = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
    const delim = sep ? sep[1] : [',', ';', '\t'].map(d => [first.split(d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
        else cell += c;
      } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
      else if (c === delim) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell.trim()); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (quoted) throw new Error('A quotation mark in the file is never closed. Fix it in your spreadsheet and export again.');
    if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter(r => r.some(x => x !== ''));
  }

  const HEADERS = {
    first: ['first', 'first name', 'firstname', 'given name'],
    last: ['last', 'last name', 'lastname', 'surname', 'family name'],
    name: ['name', 'full name', 'player', 'player name', 'athlete', 'athlete name', 'student', 'student name'],
    number: ['number', 'no', 'num', '#', 'jersey', 'jersey number', 'jersey no', 'jersey #', 'uniform', 'uniform number', 'uniform no', 'uniform #', 'player number', 'player no', 'player #'],
    team: ['team', 'team name', 'group', 'squad', 'team/division'],
    photo: ['photo', 'photo file', 'file', 'filename', 'file name', 'image', 'picture'],
  };
  const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;

  // "Diaz, Ana" / "Smith, John, Jr." / "John Smith, Jr." / "Smith, John III"
  function plainName(raw) {
    const parts = raw.split(',').map(x => x.trim()).filter(Boolean);
    const suffix = parts.length > 1 && SUFFIX.test(parts[parts.length - 1]) ? [parts.pop()] : [];
    if (parts.length === 2) {
      const given = parts[1].split(/\s+/);
      if (!suffix.length && given.length > 1 && SUFFIX.test(given[given.length - 1])) suffix.push(given.pop());
      return [...given, parts[0], ...suffix].join(' ');
    }
    return parts.length === 1 ? [parts[0], ...suffix].join(' ') : raw;
  }

  function readRoster(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('The roster needs a header row and at least one player.');
    const head = rows[0].map(h => h.toLowerCase().replace(/[_.\-]+/g, ' ').replace(/\s+/g, ' ').trim());
    const col = {};
    for (const k in HEADERS) { const i = head.findIndex(h => HEADERS[k].includes(h)); if (i >= 0) col[k] = i; }
    if (col.name === undefined && col.first === undefined && col.last === undefined)
      throw new Error('No name column found. Name a column "Name", or use "First name" and "Last name".');
    const get = (r, k) => (col[k] === undefined ? '' : (r[col[k]] || '').trim());
    const players = [], skipped = [], unused = rows[0].filter((h, i) => h && !Object.values(col).includes(i));
    rows.slice(1).forEach((r, i) => {
      const skip = why => skipped.push({ row: i + 1, text: r.filter(Boolean).join(', '), why });
      if (r.slice(head.length).some(Boolean)) return skip('has more cells than there are headings. Look for a comma that needs quotation marks');
      const first = get(r, 'first'), last = get(r, 'last'), whole = get(r, 'name');
      let name;
      if (first && last) name = `${first} ${last}`;
      else if (whole && last && !tokens(last).every(t => tokens(whole).includes(t))) name = `${whole} ${last}`;
      else name = whole ? plainName(whole) : first || last;
      if (!name) return skip('has no name');
      players.push({ id: players.length, name, number: get(r, 'number').replace(/^#/, ''), team: get(r, 'team'), photo: get(r, 'photo') });
    });
    if (!players.length) throw new Error('No players could be read from the roster.' + (skipped[0] ? ` Player row ${skipped[0].row} ${skipped[0].why}.` : ''));
    const odd = players.filter(p => p.number && !/\d/.test(p.number));
    const problems = skipped.map(x => `Player row ${x.row} (${x.text}) ${x.why}. It was skipped.`);
    if (odd.length) problems.push(`Number has no digits for ${odd.map(p => p.name).join(', ')}. The columns may have shifted.`);
    if (unused.length) problems.push(`Columns not used: ${unused.join(', ')}.`);
    return { players, skipped, problems };
  }

  const tokens = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’]/g, '').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  const stem = f => f.replace(/\.[a-z0-9]{2,5}$/i, '');
  // Words a camera or computer adds. A year is not one: teams are often named by birth year.
  const CAMERA = /^(img|dsc|dscf|dscn|pxl|mg|copy|edited|(?!(19|20)\d\d$)\d{4,})$/;
  // Removes each word once; null when one is absent.
  const without = (t, words) => { const o = [...t]; for (const w of words) { const i = o.indexOf(w); if (i < 0) return null; o.splice(i, 1); } return o; };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // '' when a file name can only mean this player, else the reason a person must look.
  // null when the name is not in the file name at all.
  function doubt(p, t, twins) {
    const n = tokens(p.name), team = tokens(p.team), num = tokens(p.number);
    if (!n.length || !without(t, n)) return null;
    const at = t.findIndex((_, i) => same(t.slice(i, i + n.length), n));
    if (at < 0) return 'Name order or spelling differs';
    let rest = [...t.slice(0, at), ...t.slice(at + n.length)];
    const noTeam = team.length ? without(rest, team) : null;
    if (noTeam) rest = noTeam;
    if (twins.length && (!noTeam || twins.some(q => same(tokens(q.team), team)))) return 'Another player has the same name';
    for (const w of rest.filter(w => !CAMERA.test(w))) {
      if (!/^\d{1,3}$/.test(w)) return `File name also says "${w}"`;
      if (num.length && Number(w) !== Number(num[0])) return `File name says ${w}, roster says ${p.number}`;
    }
    return '';
  }

  // Ignores the number, so a shot number cannot hide the player a photo belongs to.
  const fits = (p, t) => doubt({ ...p, number: '' }, t, []) === '';

  // Returns {status: matched|check|ambiguous|conflict|missing, file, note} per player.
  // picks[i] is a person's choice: a file name, '' for none, undefined for no choice.
  // Only an exact match is automatic. Everything else waits for a person.
  function matchPhotos(players, files, picks = []) {
    const chosen = new Set(picks.filter(Boolean));
    const F = files.filter(f => !chosen.has(f)).map(f => ({ f, t: tokens(stem(f)) }));
    const N = players.map(p => tokens(p.name).sort().join(' '));
    const loose = [];
    const out = players.map((p, i) => {
      if (picks[i]) return { status: 'matched', file: picks[i], note: picks.filter(x => x === picks[i]).length > 1 ? 'You chose this photo for two players' : '', chosen: true };
      if (picks[i] === '') return { status: 'missing', file: null, note: 'No photo chosen' };
      if (p.photo) {
        const key = f => f.normalize('NFC').toLowerCase(), want = key(p.photo).split(/[\\/]/).pop();
        let hit = files.filter(f => key(f) === want);
        if (!hit.length) hit = files.filter(f => key(stem(f)) === want);
        if (hit.length === 1) {
          if (chosen.has(hit[0])) return { status: 'conflict', file: hit[0], note: 'You gave this photo to another player' };
          const t = tokens(stem(hit[0])), names = q => { const n = tokens(q.name); return n.length && without(t, n); };
          const other = !fits(p, t) && players.find((q, j) => j !== i && (names(p) ? fits(q, t) : names(q)));
          return other ? { status: 'check', file: hit[0], note: `File name says ${other.name}${other.team ? ` (${other.team})` : ''}` } : { status: 'matched', file: hit[0], note: '' };
        }
        return { status: hit.length ? 'ambiguous' : 'missing', file: null, note: hit.length ? 'More than one photo has this file name' : `"${p.photo}" was not loaded` };
      }
      const twins = players.filter((q, j) => j !== i && N[j] === N[i]);
      const seen = F.map(x => {
        let why = doubt(p, x.t, twins);
        const rival = why === '' && players.find((q, j) => j !== i && fits(q, x.t));
        if (rival) why = `Could also be ${rival.name}${rival.team ? ` (${rival.team})` : ''}`;
        return { f: x.f, why };
      }).filter(x => x.why !== null);
      const sure = seen.filter(x => !x.why);
      if (sure.length === 1) return { status: 'matched', file: sure[0].f, note: '' };
      if (sure.length > 1) return { status: 'ambiguous', file: null, note: `${sure.length} photos fit this player` };
      loose[i] = seen; return null;
    });
    const used = new Set(out.filter(m => m && m.status === 'matched').map(m => m.file));
    players.forEach((p, i) => {
      if (out[i]) return;
      const c = loose[i].filter(x => !used.has(x.f)), num = tokens(p.number);
      if (c.length === 1) out[i] = { status: 'check', file: c[0].f, note: c[0].why };
      else if (c.length > 1) out[i] = { status: 'ambiguous', file: null, note: `${c.length} photos could be this player` };
      else {
        const n = num.length ? F.filter(x => !used.has(x.f) && x.t.length === 1 && /^\d{1,3}$/.test(x.t[0]) && Number(x.t[0]) === Number(num[0])) : [];
        out[i] = n.length === 1 ? { status: 'check', file: n[0].f, note: 'Matched by number only' } : { status: 'missing', file: null, note: 'No photo found' };
      }
    });
    return out.map((m, i) => m.file && !m.chosen && m.status !== 'conflict' && out.some((o, j) => j !== i && o.file === m.file)
      ? { status: 'conflict', file: m.file, note: 'Another player has the same photo' } : m);
  }

  // Returns {team: {file, sure}}. A team photo is sure only when the names agree exactly.
  function matchTeams(teams, files) {
    const words = s => tokens(s).filter(w => (/^\d+$/.test(w) || !CAMERA.test(w)) && w !== 'team' && w !== 'photo');
    const res = {}, F = files.map(f => ({ f, t: words(stem(f)) }));
    const exact = teams.map(t => F.filter(x => x.t.length && same(x.t, words(t))));
    const used = new Set(exact.flat().map(x => x.f));
    teams.forEach((t, i) => {
      const e = exact[i], w = words(t);
      if (e.length === 1) { res[t] = { file: e[0].f, sure: exact.filter(o => o.some(x => x.f === e[0].f)).length === 1 }; return; }
      if (e.length) return;
      const c = F.filter(x => !used.has(x.f) && w.length && without(x.t, w));
      if (c.length === 1) res[t] = { file: c[0].f, sure: false };
      else if (teams.length === 1 && files.length === 1) res[t] = { file: files[0], sure: false };
    });
    return res;
  }

  // Whole photo inside the frame, nobody cut off.
  function contain(sw, sh, x, y, w, h) {
    const s = Math.min(w / sw, h / sh), dw = sw * s, dh = sh * s;
    return { x: x + (w - dw) / 2, y: y + (h - dh) / 2, w: dw, h: dh };
  }

  function cover(sw, sh, dw, dh, zoom = 1, px = 0.5, py = 0.5) {
    const s = Math.max(dw / sw, dh / sh) * zoom, w = dw / s, h = dh / s;
    return { x: (sw - w) * px, y: (sh - h) * py, w, h };
  }

  const safeName = s => s.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\.{2,}/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, '').slice(0, 80) || 'Unnamed';
  function outputNames(players) {
    const seen = new Set();
    return players.map(p => {
      const dir = p.team ? safeName(p.team) + '/' : '';
      const base = safeName([p.name, p.number && '#' + p.number].filter(Boolean).join(' '));
      let n = `${dir}${base}.jpg`, i = 2;
      while (seen.has(n.toLowerCase())) n = `${dir}${base} (${i++}).jpg`;
      seen.add(n.toLowerCase()); return n;
    });
  }

  const csvCell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const toCSV = rows => '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  function crc32(b) { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }

  // Uncompressed ZIP: JPEGs do not shrink further.
  class Zip {
    constructor(date = new Date()) {
      this.parts = []; this.dir = []; this.size = 0; this.count = 0;
      this.time = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1;
      this.date = Math.max(0, date.getFullYear() - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate();
    }
    header(sig, len) { const b = new Uint8Array(len), v = new DataView(b.buffer); v.setUint32(0, sig, true); return [b, v]; }
    add(name, data) {
      const n = new TextEncoder().encode(name), crc = crc32(data);
      const meta = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 6, this.time, true); v.setUint16(o + 8, this.date, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, n.length, true); };
      const [l, lv] = this.header(0x04034b50, 30); meta(lv, 4);
      const [c, cv] = this.header(0x02014b50, 46); cv.setUint16(4, 20, true); meta(cv, 6); cv.setUint32(42, this.size, true);
      this.parts.push(l, n, data); this.dir.push(c, n); this.size += 30 + n.length + data.length; this.count++;
    }
    finish() {
      const len = this.dir.reduce((a, b) => a + b.length, 0), [e, v] = this.header(0x06054b50, 22);
      v.setUint16(8, this.count, true); v.setUint16(10, this.count, true); v.setUint32(12, len, true); v.setUint32(16, this.size, true);
      return [...this.parts, ...this.dir, e];
    }
  }

  // Browsers write JPEGs without a print size; labs read this tag.
  function setJpegDpi(b, dpi) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) throw new Error('Not a JPEG');
    const jfif = b[2] === 0xFF && b[3] === 0xE0 && String.fromCharCode(...b.slice(6, 10)) === 'JFIF';
    if (jfif) { const o = b.slice(); o[13] = 1; o[14] = o[16] = dpi >> 8; o[15] = o[17] = dpi & 255; return o; }
    const app0 = [0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0];
    const o = new Uint8Array(b.length + 18); o.set(b.slice(0, 2)); o.set(app0, 2); o.set(b.slice(2), 20); return o;
  }

  return { parseCSV, readRoster, tokens, matchPhotos, matchTeams, contain, cover, outputNames, toCSV, crc32, Zip, setJpegDpi };
})();
if (typeof module !== 'undefined') module.exports = Core;
