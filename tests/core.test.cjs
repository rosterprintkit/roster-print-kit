const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const C = require('../src/core.js');
const P = (name, number = '', team = '', photo = '') => ({ name, number, team, photo });
const M = (ps, fs) => C.matchPhotos(ps, fs).map(m => m.status + ':' + (m.file || ''));

test('CSV: quotes, commas, BOM, CRLF, semicolons, tabs', () => {
  assert.deepEqual(C.parseCSV('\uFEFFName,Team\r\n"Diaz, Ana","The ""A"" Team"\r\n\r\n'), [['Name', 'Team'], ['Diaz, Ana', 'The "A" Team']]);
  assert.deepEqual(C.parseCSV('Name;No\nAna;7'), [['Name', 'No'], ['Ana', '7']]);
  assert.deepEqual(C.parseCSV('Name\tNo\nAna\t7'), [['Name', 'No'], ['Ana', '7']]);
  assert.throws(() => C.parseCSV('Name\n"Ana'), /never closed/);
});
test('roster: header variants, "Last, First", leading zeros, skipped rows', () => {
  const r = C.readRoster('First_Name,Last Name,Jersey #,Team\nAna,Diaz,#07,Hawks\n,,9,Hawks');
  assert.deepEqual(r.players[0], { id: 0, name: 'Ana Diaz', number: '07', team: 'Hawks', photo: '' });
  assert.equal(r.problems.length, 1);
  assert.equal(C.readRoster('Player\n"Diaz, Ana"').players[0].name, 'Ana Diaz');
  assert.throws(() => C.readRoster('Foo\nBar'), /No name column/);
  assert.throws(() => C.readRoster('Name'), /at least one player/);
});
test('photos: name order, accents, apostrophes, case', () => {
  assert.deepEqual(M([P('José O’Neil')], ['ONEIL_Jose-01.JPG']), ['check:ONEIL_Jose-01.JPG']);
});
test('photos: two equally good photos are never guessed', () => {
  assert.deepEqual(M([P('Ana Diaz')], ['Ana Diaz 1.jpg', 'Ana Diaz 2.jpg']), ['ambiguous:']);
});
test('photos: same name on two teams is split by team, else flagged', () => {
  assert.deepEqual(M([P('Ana Diaz', '', 'Hawks'), P('Ana Diaz', '', 'Owls')], ['Hawks Ana Diaz.jpg', 'Owls Ana Diaz.jpg']), ['matched:Hawks Ana Diaz.jpg', 'matched:Owls Ana Diaz.jpg']);
  assert.deepEqual(M([P('Ana Diaz'), P('Ana Diaz')], ['Ana Diaz.jpg']), ['conflict:Ana Diaz.jpg', 'conflict:Ana Diaz.jpg']);
});
test('photos: longer names do not steal shorter ones', () => {
  assert.deepEqual(M([P('Ann Lee'), P('Ann Lee Smith')], ['Ann Lee.jpg', 'Ann Lee Smith.jpg']), ['matched:Ann Lee.jpg', 'matched:Ann Lee Smith.jpg']);
});
test('photos: siblings with one photo do not share', () => {
  assert.deepEqual(M([P('Ana Diaz'), P('Leo Diaz')], ['Ana Diaz.jpg']), ['matched:Ana Diaz.jpg', 'missing:']);
});
test('photos: a jersey number that disagrees is flagged', () => {
  assert.deepEqual(M([P('Ana Diaz', '7')], ['Ana Diaz 12.jpg']), ['check:Ana Diaz 12.jpg']);
  assert.deepEqual(M([P('Ana Diaz', '7')], ['Ana Diaz 07.jpg']), ['matched:Ana Diaz 07.jpg']);
});
test('photos: number-only files always need a person', () => {
  assert.deepEqual(M([P('Ana', '7')], ['7.jpg']), ['check:7.jpg']);
  assert.deepEqual(M([P('Ana', '7')], ['07.jpg']), ['check:07.jpg']);
  assert.deepEqual(M([P('Ana', '2'), P('Leo', '3'), P('Mia', '1')], ['1.jpg', '2.jpg', '3.jpg']).map(x => x[0]), ['c', 'c', 'c']);
  assert.deepEqual(M([P('Ana', '7', 'A'), P('Leo', '7', 'B')], ['7.jpg']), ['conflict:7.jpg', 'conflict:7.jpg']);
});
test('QA: near misses are never automatic', () => {
  for (const [p, f] of [[P('Sam Lee'), 'Sam Lee Carter'], [P('John Smith'), 'John Smith Jr'], [P('Ana Smith'), 'Ana Jones Leo Smith'], [P('Ana Diaz', '', 'Hawks'), 'Owls Ana Diaz'], [P('Mary Fox'), 'Mary-Jane Fox'], [P('Sam'), 'Sam Whitaker'], [P('James Thomas'), 'Thomas James'],
    ...['Ana Diaz 12 IMG_4032', '12 Ana Diaz (1)', 'Ana Diaz 112', 'Ana Diaz #12b'].map(f => [P('Ana Diaz', '7'), f])])
    assert.deepEqual(M([p], [f + '.jpg']), ['check:' + f + '.jpg'], f);
  assert.deepEqual(M([P('Lee Lee')], ['Ana Lee.jpg']), ['missing:']);
  assert.deepEqual(M([P('रीमा')], ['रोमी.jpg']), ['missing:']);
  assert.deepEqual(M([P('रीमा')], ['रीमा.jpg']), ['matched:रीमा.jpg']);
});
test('QA: shot numbers do not settle who a photo shows', () => {
  assert.equal(M([P('Ana Diaz', '3'), P('Ana Maria Diaz', '12')], ['Ana Maria Diaz 12.jpg', 'Ana Maria Diaz 3.jpg'])[0], 'check:Ana Maria Diaz 3.jpg');
  assert.ok(M([P('Ana Diaz', '2', 'Hawks'), P('Ana Diaz', '9', 'Owls')], ['Ana Diaz 1.jpg', 'Ana Diaz 2.jpg']).every(x => !x.startsWith('matched')));
  assert.ok(!M([P('Ana Diaz', '7', 'Hawks'), P('Ana Diaz', '12', 'Owls', 'IMG_1.jpg')], ['Owls Ana Diaz 12 4032.jpg', 'IMG_1.jpg'])[0].startsWith('matched'));
  assert.ok(!M([P('Ana Diaz', '7', 'Hawks'), P('Ana Diaz', '7', 'Hawks')], ['Hawks Ana Diaz.jpg'])[0].startsWith('matched'));
});
test('photos: camera numbers and own team stay automatic', () => {
  for (const f of ['IMG_4032 Ana Diaz', 'Ana_Diaz_0412', 'Hawks U10 - Ana Diaz - 7', 'ana diaz copy']) assert.deepEqual(M([P('Ana Diaz', '7', 'Hawks U10')], [f + '.jpg']), ['matched:' + f + '.jpg'], f);
});
test('photos: your choice settles a shared photo', () => {
  const ps = [P('Ana Diaz'), P('Ana Diaz')], f = ['Ana Diaz.jpg'];
  assert.deepEqual(C.matchPhotos(ps, f, ['Ana Diaz.jpg', undefined]).map(m => m.status), ['matched', 'missing']);
  assert.equal(C.matchPhotos(ps, f, ['Ana Diaz.jpg', 'Ana Diaz.jpg'])[0].note, 'You chose this photo for two players');
});
test('photos: the photo column wins, and a wrong entry is not papered over', () => {
  assert.deepEqual(M([P('Ana Diaz', '', '', 'IMG_9.jpg')], ['IMG_9.JPG', 'Ana Diaz.jpg']), ['matched:IMG_9.JPG']);
  assert.deepEqual(M([P('Ana Diaz', '', '', 'IMG_8.jpg')], ['Ana Diaz.jpg']), ['missing:']);
});
test('teams: only an exact name is automatic', () => {
  const T = (t, f) => C.matchTeams(t, f);
  assert.deepEqual(T(['Hawks U10', 'Hawks U10 B'], ['Hawks U10 B.jpg']), { 'Hawks U10 B': { file: 'Hawks U10 B.jpg', sure: true } });
  assert.deepEqual(T(['Hawks'], ['Hawks team photo.jpg']), { Hawks: { file: 'Hawks team photo.jpg', sure: true } });
  assert.equal(T(['Hawks'], ['IMG_1.jpg']).Hawks.sure, false);
  assert.equal(T(['Owls'], ['Hawks.jpg']).Owls.sure, false);
  assert.equal(T(['Hawks', 'Hawks Blue'], ['Hawks Blue.jpg', 'Hawks Blue retake.jpg']).Hawks.sure, false);
  assert.equal(T(['Hawks', 'Owls'], ['Hawks Red.jpg', 'Owls.jpg']).Hawks.sure, false);
  assert.deepEqual(T(['Hawks', 'Owls'], ['IMG_1.jpg']), {});
});
test('roster: names with suffixes, split columns and unknown columns', () => {
  const N = t => C.readRoster(t).players[0].name;
  assert.equal(N('Name\n"John Smith, Jr."'), 'John Smith Jr.');
  assert.equal(N('Name\n"Smith, John, Jr."'), 'John Smith Jr.');
  assert.equal(N('Name\n"Smith, John III"'), 'John Smith III');
  assert.equal(N('Name,Surname\nAna,Diaz'), 'Ana Diaz');
  assert.equal(N('Player,First Name,Last Name\n1,Ana,Diaz'), 'Ana Diaz');
  assert.equal(N('sep=;\nName;No\nAna;7'), 'Ana');
  assert.equal(C.readRoster('Name,Jersey No.\nAna,7').players[0].number, '7');
  assert.match(C.readRoster('Name,Age Group\nAna,U10').problems[0], /Age Group/);
  const r = C.readRoster('Name,Number,Team\nDiaz, Ana,7,Hawks\nLeo,8,Hawks');
  assert.equal(r.players.length, 1); assert.equal(r.skipped[0].row, 1);
});
test('team photos are shown whole', () => {
  const r = C.contain(5000, 2000, 120, 120, 2160, 1390);
  assert.ok(Math.abs(r.w - 2160) < 1e-6 && Math.abs(r.w / r.h - 2.5) < 1e-9 && r.y >= 120);
});
test('crop always stays inside the photo', () => {
  for (const [w, h] of [[4000, 6000], [6000, 4000], [100, 100]]) for (const z of [1, 2.5]) for (const p of [0, .5, 1]) {
    const c = C.cover(w, h, 900, 1200, z, p, p);
    assert.ok(c.x >= -1e-6 && c.y >= -1e-6 && c.x + c.w <= w + 1e-6 && c.y + c.h <= h + 1e-6);
    assert.ok(Math.abs(c.w / c.h - .75) < 1e-9);
  }
});
test('output names: unique, and cannot escape the folder', () => {
  const n = C.outputNames([P('Ana', '7', 'A/B'), P('ANA', '7', 'A/B'), P('../../x', '', '..')]);
  assert.deepEqual(n.slice(0, 2), ['A B/Ana #7.jpg', 'A B/ANA #7 (2).jpg']);
  assert.ok(!n[2].includes('..'));
});
test('report CSV neutralises spreadsheet formulas', () => {
  assert.equal(C.toCSV([['=1+1', 'a,b']]), '\uFEFF\'=1+1,"a,b"\r\n');
});
test('ZIP opens in the system unzip with names and bytes intact', () => {
  const z = new C.Zip(), body = new TextEncoder().encode('hello'); z.add('Team é/Ana #7.txt', body); z.add('b.txt', new Uint8Array(0));
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rpk-')), f = path.join(d, 't.zip');
  fs.writeFileSync(f, Buffer.concat(z.finish().map(x => Buffer.from(x))));
  assert.match(execFileSync('unzip', ['-t', f]).toString(), /No errors/);
  assert.equal(execFileSync('python3', ['-c', 'import zipfile,sys;print(zipfile.ZipFile(sys.argv[1]).read("Team é/Ana #7.txt").decode())', f]).toString().trim(), 'hello');
  assert.equal(C.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  fs.rmSync(d, { recursive: true });
});
test('JPEG print size is written with or without an existing tag', () => {
  const j = Uint8Array.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 255, 217]);
  assert.deepEqual([...C.setJpegDpi(j, 300).slice(13, 18)], [1, 1, 44, 1, 44]);
  const k = C.setJpegDpi(Uint8Array.from([255, 216, 255, 217]), 300);
  assert.deepEqual([...k.slice(13, 18)], [1, 1, 44, 1, 44]); assert.equal(k.length, 22);
});
test('QA round 2: a year is part of a team name, not a shot number', () => {
  assert.equal(C.matchTeams(['Hawks 2011'], ['Hawks 2012.jpg'])['Hawks 2011'].sure, false);
  assert.ok(!C.matchTeams(['Hawks 2011', 'Owls'], ['Hawks 2012.jpg', 'Owls.jpg'])['Hawks 2011']?.sure);
  for (const t of [['Hawks 2011', 'Hawks 2012'], ['2011', '2012']]) {
    const r = C.matchTeams(t, t.map(x => x + '.jpg'));
    for (const x of t) assert.deepEqual(r[x], { file: x + '.jpg', sure: true });
  }
  assert.equal(M([P('Ana Diaz', '', '2011')], ['2012 Ana Diaz.jpg'])[0], 'check:2012 Ana Diaz.jpg');
});
test('QA round 2: a file that fits another player is never automatic', () => {
  const first = (a, f, b, picks) => C.matchPhotos([a, b], [f, 'IMG_1.jpg'], picks)[0].status;
  assert.equal(first(P('Ana Lee', '', 'Smith'), 'Ana Lee Smith.jpg', P('Ana Lee Smith', '', '', 'IMG_1.jpg')), 'check');
  assert.equal(first(P('Ana Diaz', '', 'Hawks'), 'Ana Diaz Hawks 2012.jpg', P('Ana Diaz', '', 'Hawks 2012', 'IMG_1.jpg')), 'check');
  assert.equal(first(P('Ana Diaz', '', 'Hawks'), 'Ana Diaz Hawks 2012.jpg', P('Ana Diaz', '', 'Hawks 2012'), [undefined, 'IMG_1.jpg']), 'check');
  assert.equal(first(P('Ana Diaz', '12', 'Hawks'), 'Hawks 12 Ana Diaz.jpg', P('Ana Diaz', '7', 'Hawks 12', 'IMG_1.jpg')), 'check');
});
test('QA round 2: shifted roster rows are noticed', () => {
  assert.deepEqual(M([P('Ana Diaz', '', '', 'Leo Park.jpg'), P('Leo Park', '', '', 'Ana Diaz.jpg')], ['Leo Park.jpg', 'Ana Diaz.jpg']), ['check:Leo Park.jpg', 'check:Ana Diaz.jpg']);
  assert.match(C.readRoster('Name,Number,Team\nDiaz, Ana,7').problems[0], /no digits for Diaz/);
});
test('QA round 3: long digit codes in team names are compared', () => {
  assert.equal(C.matchTeams(['Hawks 0708'], ['Hawks 0910.jpg'])['Hawks 0708']?.sure ?? false, false);
  assert.equal(C.matchTeams(['Hawks'], ['Hawks 0910.jpg']).Hawks.sure, false);
  const r = C.matchTeams(['Hawks 0708', 'Hawks 0910'], ['Hawks 0910.jpg', 'Hawks 0708.jpg']);
  assert.deepEqual(r, { 'Hawks 0708': { file: 'Hawks 0708.jpg', sure: true }, 'Hawks 0910': { file: 'Hawks 0910.jpg', sure: true } });
});
test('QA round 3: a shot number does not hide the other player', () => {
  for (const [a, b, f] of [
    [P('Ana Lee', '', 'Smith'), P('Ana Lee Smith', '12', 'Smith'), 'Ana Lee Smith 3.jpg'],
    [P('Ana Lee', '3', 'Smith'), P('Ana Lee Smith', '12', 'Jones'), 'Ana Lee Smith 3.jpg'],
    [P('Ana Diaz', '', 'Hawks'), P('Ana Diaz', '7', 'Hawks 2'), 'Hawks 2 Ana Diaz 3.jpg'],
    [P('Ana Diaz', '2', 'Hawks'), P('Ana Diaz', '7', 'Hawks 2'), 'Hawks 2 Ana Diaz 2.jpg']])
    assert.ok(M([a, b], [f]).every(x => !x.startsWith('matched')), f);
});
test('QA round 3: a Photo column entry that fits someone else is checked', () => {
  assert.equal(M([P('Ana Lee', '', '', 'Ana Lee Smith.jpg'), P('Ana Lee Smith', '', '', 'IMG_5.jpg')], ['Ana Lee Smith.jpg', 'IMG_5.jpg'])[0], 'check:Ana Lee Smith.jpg');
  assert.ok(M([P('Ana Diaz', '', 'Hawks', 'Owls Ana Diaz.jpg'), P('Ana Diaz', '', 'Owls', 'Hawks Ana Diaz.jpg')], ['Owls Ana Diaz.jpg', 'Hawks Ana Diaz.jpg']).every(x => x.startsWith('check')));
});
