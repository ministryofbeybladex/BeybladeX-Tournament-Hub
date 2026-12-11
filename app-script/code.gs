// ⚠️ ใส่ ID ของ Google Sheet และโฟลเดอร์ Drive ที่ใช้เก็บรูปโปรโมต
// SHEET_ID: ส่วนกลางของ URL https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit
// FOLDER_ID: ส่วนท้ายของ URL https://drive.google.com/drive/folders/<FOLDER_ID>
var SHEET_ID = '1xQhaYo3DOfHjBv6_lMA48BW4Aedxbr5aeUV8iXoeUt4';
var FOLDER_ID = '100glFl8SVEUcs1AvjvAbcnc4Nm1nl-JK';
var SHEET_NAME = 'Tournaments';
var TZ = 'Asia/Bangkok';
var MAX_IMAGE_BYTES = 2 * 1024 * 1024;
var HEADERS = ['id', 'title', 'date', 'times', 'fee', 'province', 'district', 'venue', 'mapLink', 'image', 'rewards', 'link', 'approved'];

// Google Sheet BBXWinnerCombo (แท็บแรก) ที่เว็บงานแข่งและ Part Optimizer ใช้แสดงคอมโบผู้ชนะ
var WINNER_SHEET_ID = '1ZI1xmJw19klKV5arPidy46xINhBCqMBYnTtLkp8ScWU';
// คอลัมน์ที่ส่งออกให้เว็บ (คอลัมน์อื่นในชีต เช่น approved หรือข้อมูลติดต่อ จะไม่หลุดออกไป)
var WINNER_FIELDS = ['date', 'event_name', 'type', 'rank', 'winner_name',
  'blade1', 'ratchet1', 'bit1', 'blade2', 'ratchet2', 'bit2', 'blade3', 'ratchet3', 'bit3', 'source_link'];
var WINNER_TYPES = ['shop winner', 'shop winner (Team)', 'G1 Official', 'G2 Official', 'G3 Official'];
// รูปโปรไฟล์ผู้ชนะ: แท็บ Profiles ใน BBXWinnerCombo (winner_name, image, aliases) รูปเก็บในโฟลเดอร์ย่อย WinnerProfiles
// aliases = ฉายาอื่นของคนเดียวกัน คั่นด้วย , (ผู้ดูแลพิมพ์ในชีตเอง) เว็บนับแชมป์ทุกฉายารวมเป็นชื่อใน winner_name
// ผู้ดูแลอัปรูปจากหน้า profile-admin.html ด้วยรหัส ADMIN_KEY (ตั้งใน Project Settings > Script Properties)
var PROFILE_TAB = 'Profiles';
var PROFILE_FOLDER = 'WinnerProfiles';
var MAX_PROFILE_BYTES = 200 * 1024; // หน้า admin ย่อเหลือ 256x256 (~20KB) ก่อนส่ง
// Tier List จากแฟนๆ: แท็บ TierLists ใน BBXWinnerCombo (id, owner, image, date) รูปเก็บในโฟลเดอร์ย่อย FanTierLists
// ผู้ดูแลอัป/ลบจากหน้า profile-admin.html ด้วย ADMIN_KEY เดียวกัน · Part Optimizer แสดงที่หน้า /tierlist
var TIERLIST_TAB = 'TierLists';
var TIERLIST_FOLDER = 'FanTierLists';
var MAX_TIERLIST_BYTES = 800 * 1024; // หน้า admin ย่อเหลือกว้าง 1000px JPEG (~100-200KB) ก่อนส่ง

// 1. GET: ส่งเฉพาะงานที่อนุมัติแล้ว และยังไม่ถึงวันแข่ง เรียงจากวันที่ใกล้สุด
//    ?data=winners: ส่งคอมโบผู้ชนะที่อนุมัติแล้วเป็น CSV (รูปแบบเดียวกับ export ของ Google Sheet)
function doGet(e) {
  if (e && e.parameter && e.parameter.data === 'winners') {
    // แคช 5 นาที: ไม่ต้องเปิดชีตทุกครั้ง (ติ๊ก approved แล้วขึ้นเว็บภายใน 5 นาที)
    var cache = CacheService.getScriptCache();
    var csv = cache.get('winnersCsv');
    if (!csv) {
      csv = winnersCsv(getWinnerSheet().getDataRange().getDisplayValues());
      if (csv.length < 100000) cache.put('winnersCsv', csv, 300);
    }
    return ContentService.createTextOutput(csv).setMimeType(ContentService.MimeType.CSV);
  }
  if (e && e.parameter && e.parameter.data === 'profiles') {
    return json({ ok: true, data: profilesList(getProfileSheet().getDataRange().getValues()) });
  }
  if (e && e.parameter && e.parameter.data === 'tierlists') {
    return json({ ok: true, data: tierListsList(getTierListSheet().getDataRange().getValues()) });
  }
  try {
    var rows = getSheet().getDataRange().getValues();
    var headers = rows.shift();
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');

    var data = rows.map(function (row) {
      var record = {};
      headers.forEach(function (key, j) { record[key] = row[j]; });
      return record;
    }).filter(function (r) {
      return r.approved === true;
    }).map(function (r) {
      return {
        id: String(r.id),
        title: String(r.title),
        date: r.date instanceof Date ? Utilities.formatDate(r.date, TZ, 'yyyy-MM-dd') : String(r.date),
        times: parseTimes(r.times),
        fee: String(r.fee),
        province: String(r.province),
        district: String(r.district),
        venue: String(r.venue || ''),
        mapLink: String(r.mapLink || ''),
        image: String(r.image || ''),
        rewards: String(r.rewards || ''),
        link: String(r.link || '')
      };
    }).filter(function (r) {
      return r.date >= today;
    }).sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });

    return json({ ok: true, data: data });
  } catch (error) {
    return json({ ok: false, error: error.toString() });
  }
}

// 2. POST: รับงานแข่งใหม่ บันทึกรูปลง Drive แล้วเพิ่มแถว (approved = ไม่ติ๊ก รอผู้ดูแลอนุมัติ)
//    kind = 'winner': รับคอมโบผู้ชนะ เพิ่มแถวใน BBXWinnerCombo (approved = ไม่ติ๊ก)
function doPost(e) {
  try {
    var p = JSON.parse(e.postData.contents);
    if (p.kind === 'winner') {
      var winnerSheet = getWinnerSheet();
      var winnerHeaders = trimmed(winnerSheet.getRange(1, 1, 1, winnerSheet.getLastColumn()).getValues()[0]);
      if (winnerHeaders.indexOf('approved') === -1) throw new Error('ยังไม่ได้รัน setupWinners');
      // ตั้งรูปแบบแถวใหม่เป็นข้อความ (@) ก่อนเขียน: Sheet ไม่แปลงเป็นตัวเลข/วันที่เอง และไม่ต้องใส่ ' นำหน้า
      // (คอลัมน์ที่ตั้งเป็น Plain text อยู่แล้วจะเก็บ ' เป็นตัวอักษรจริง ทำให้ชื่อเดียวกันนับแยกกัน)
      var row = winnerRow(p, winnerHeaders);
      var lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        var r = winnerSheet.getLastRow() + 1;
        winnerSheet.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
        winnerSheet.getRange(r, winnerHeaders.indexOf('approved') + 1).setNumberFormat('General').setValue(false).insertCheckboxes();
      } finally {
        lock.releaseLock();
      }
      return json({ ok: true });
    }
    if (p.kind === 'profile') {
      saveProfile(p);
      return json({ ok: true });
    }
    if (p.kind === 'profile-edit') {
      editProfile(p);
      return json({ ok: true });
    }
    if (p.kind === 'profile-delete') {
      deleteProfile(p);
      return json({ ok: true });
    }
    if (p.kind === 'tierlist') {
      return json({ ok: true, data: saveTierList(p) });
    }
    if (p.kind === 'tierlist-delete') {
      deleteTierList(p);
      return json({ ok: true });
    }
    if (p.kind === 'tierlist-rename') {
      renameTierList(p);
      return json({ ok: true });
    }
    if (p.kind === 'tierlist-order') {
      reorderTierLists(p);
      return json({ ok: true });
    }
    if (!p.title || !p.date || !p.fee || !p.province || !p.district || !p.venue) {
      throw new Error('กรอกข้อมูลไม่ครบ');
    }

    var image = '';
    if (p.imageData) {
      image = saveImage(p.imageData, p.title);
    } else if (/^https?:\/\//.test(p.image || '')) {
      image = p.image;
    }

    var values = {
      id: new Date().getTime(),
      title: p.title,
      date: p.date,
      times: JSON.stringify(Array.isArray(p.times) ? p.times : []),
      fee: p.fee,
      province: p.province,
      district: p.district,
      venue: p.venue,
      mapLink: /^https?:\/\//.test(p.mapLink || '') ? p.mapLink : '',
      image: image,
      rewards: p.rewards || '',
      link: /^https?:\/\//.test(p.link || '') ? p.link : '',
      approved: false
    };

    var sheet = getSheet();
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    // ใส่ ' นำหน้าข้อความ กัน Sheet แปลงเป็นสูตร/ตัวเลข/วันที่เอง
    sheet.appendRow(headers.map(function (key) {
      var v = values.hasOwnProperty(key) ? values[key] : '';
      return typeof v === 'string' && v !== '' ? "'" + v : v;
    }));
    sheet.getRange(sheet.getLastRow(), headers.indexOf('approved') + 1).insertCheckboxes();

    return json({ ok: true });
  } catch (error) {
    return json({ ok: false, error: error.toString() });
  }
}

// เปิดแท็บ Tournaments และเพิ่มคอลัมน์ header ที่ยังขาดให้อัตโนมัติ
function getSheet() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  var lastCol = sheet.getLastColumn();
  var headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  var missing = HEADERS.filter(function (h) { return headers.indexOf(h) === -1; });
  if (missing.length) {
    sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
  }
  return sheet;
}

// แท็บแรก (gid=0) ของ BBXWinnerCombo
function getWinnerSheet() {
  return SpreadsheetApp.openById(WINNER_SHEET_ID).getSheets().filter(function (s) { return s.getSheetId() === 0; })[0];
}

function trimmed(headers) {
  return headers.map(function (h) { return String(h).trim(); });
}

// ค่าที่ชีตแสดง (getDisplayValues) -> CSV เฉพาะแถวที่ติ๊ก approved และเฉพาะคอลัมน์ใน WINNER_FIELDS
function winnersCsv(values) {
  var headers = trimmed(values[0]);
  var approved = headers.indexOf('approved');
  var cols = WINNER_FIELDS.map(function (f) { return headers.indexOf(f); });
  var cell = function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; };
  var lines = [WINNER_FIELDS.map(cell).join(',')];
  values.slice(1).forEach(function (row) {
    if (approved === -1 || row[approved] !== 'TRUE') return;
    lines.push(cols.map(function (j) { return cell(j === -1 ? '' : unquote(row[j])); }).join(','));
  });
  return lines.join('\n');
}

// ข้อมูลจากฟอร์ม -> แถวตามลำดับ header ของชีต (approved = false รอผู้ดูแลติ๊ก)
function winnerRow(p, headers) {
  var text = function (v, max) { return String(v || '').trim().slice(0, max); };
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.date || '');
  if (!m) throw new Error('วันที่ไม่ถูกต้อง');
  var values = {
    date: Number(m[3]) + '/' + Number(m[2]) + '/' + m[1], // d/m/yyyy แบบเดียวกับแถวเดิม
    event_name: text(p.event_name, 80),
    type: WINNER_TYPES.indexOf(p.type) !== -1 ? p.type : '',
    rank: String(Math.min(Math.max(parseInt(p.rank, 10) || 0, 1), 8)),
    winner_name: text(p.winner_name, 60),
    source_link: /^https?:\/\//.test(p.source_link || '') ? text(p.source_link, 300) : '',
    approved: false
  };
  [1, 2, 3].forEach(function (n) {
    ['blade', 'ratchet', 'bit'].forEach(function (k) { values[k + n] = text(p[k + n], 40); });
  });
  if (!values.event_name || !values.type || !values.winner_name || !values.blade1 || !values.bit1) {
    throw new Error('กรอกข้อมูลไม่ครบ');
  }
  return headers.map(function (key) { return values.hasOwnProperty(key) ? values[key] : ''; });
}

// ' ที่ค้างเป็นตัวอักษรจริงหน้าข้อความ (แถวเก่าที่เขียนแบบใส่ ' นำหน้า) -> ตัดออก
function unquote(v) {
  return String(v).replace(/^'+/, '');
}

// กด Run หนึ่งครั้งในหน้า editor: ตัด ' ที่ค้างอยู่หน้าข้อความในแท็บคอมโบผู้ชนะ (แก้เฉพาะช่องที่มี ' และตั้งเป็นข้อความ กันแปลงเป็นวันที่)
function cleanWinnerQuotes() {
  var sheet = getWinnerSheet();
  var values = sheet.getDataRange().getValues();
  var fixed = 0;
  for (var i = 1; i < values.length; i++) {
    for (var j = 0; j < values[i].length; j++) {
      var v = values[i][j];
      if (typeof v === 'string' && v.charAt(0) === "'") {
        sheet.getRange(i + 1, j + 1).setNumberFormat('@').setValue(unquote(v));
        fixed++;
      }
    }
  }
  Logger.log('แก้แล้ว ' + fixed + ' ช่อง');
}

// กด Run ฟังก์ชันนี้ในหน้า editor หนึ่งครั้ง: เพิ่มคอลัมน์ approved ใน BBXWinnerCombo และติ๊กให้แถวเดิมทั้งหมด
function setupWinners() {
  var sheet = getWinnerSheet();
  var headers = trimmed(sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]);
  if (headers.indexOf('approved') !== -1) return;
  var col = headers.length + 1;
  sheet.getRange(1, col).setValue('approved');
  var rows = sheet.getLastRow() - 1;
  if (rows > 0) {
    var range = sheet.getRange(2, col, rows, 1);
    range.insertCheckboxes();
    range.setValues(sheet.getRange(2, 1, rows, col - 1).getValues().map(function (r) { return [r.join('') !== '']; }));
  }
}

// ชื่อเดียวกันถ้าต่างแค่ช่องว่าง/ตัวพิมพ์เล็กใหญ่ (ต้องตรงกับ nameKey ในเว็บ)
function nameKey(s) {
  return unquote(String(s).trim()).trim().toLowerCase().replace(/\s+/g, ' ');
}

// ช่อง aliases 'A, B' -> ['A', 'B']
function aliasList(v) {
  return unquote(String(v || '')).split(',').map(function (a) { return a.trim(); }).filter(String);
}

// แถวในแท็บ Profiles -> [{ name, image, aliases }] (ข้ามหัวตารางและแถวที่ไม่มีทั้งรูปและฉายา)
function profilesList(values) {
  return values.slice(1).filter(function (r) { return r[0] && (r[1] || aliasList(r[2]).length); })
    .map(function (r) { return { name: unquote(r[0]), image: String(r[1] || ''), aliases: aliasList(r[2]) }; });
}

// เลขแถว (เริ่ม 1 แบบ Sheet) ของชื่อนี้หรือฉายานี้ในแท็บ Profiles, 0 ถ้ายังไม่มี
function profileRow(values, name) {
  for (var i = 1; i < values.length; i++) {
    var names = [values[i][0]].concat(aliasList(values[i][2]));
    for (var j = 0; j < names.length; j++) {
      if (nameKey(names[j]) === nameKey(name)) return i + 1;
    }
  }
  return 0;
}

function getProfileSheet() {
  var ss = SpreadsheetApp.openById(WINNER_SHEET_ID);
  var sheet = ss.getSheetByName(PROFILE_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(PROFILE_TAB);
    sheet.appendRow(['winner_name', 'image', 'aliases']);
  } else if (sheet.getRange(1, 3).getValue() === '') {
    sheet.getRange(1, 3).setValue('aliases');
  }
  return sheet;
}

// บันทึก/แทนรูปโปรไฟล์ (รูปเก่าย้ายไปถังขยะ Drive)
function checkAdmin(key) {
  var adminKey = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!adminKey || key !== adminKey) throw new Error('รหัสผู้ดูแลไม่ถูกต้อง');
}

function saveProfile(p) {
  checkAdmin(p.key);
  var name = String(p.name || '').trim().slice(0, 60);
  if (!name) throw new Error('ไม่มีชื่อผู้ชนะ');
  var m = /^data:image\/jpeg;base64,(.+)$/.exec(p.imageData || '');
  if (!m) throw new Error('ไฟล์รูปไม่ถูกต้อง');
  var bytes = Utilities.base64Decode(m[1]);
  if (bytes.length > MAX_PROFILE_BYTES) throw new Error('รูปใหญ่เกิน 200KB');

  var parent = DriveApp.getFolderById(FOLDER_ID);
  var folders = parent.getFoldersByName(PROFILE_FOLDER);
  var folder = folders.hasNext() ? folders.next() : parent.createFolder(PROFILE_FOLDER);
  var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', new Date().getTime() + '-' + name + '.jpg'));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var image = 'https://lh3.googleusercontent.com/d/' + file.getId();

  var sheet = getProfileSheet();
  var values = sheet.getDataRange().getValues();
  var row = profileRow(values, name);
  if (row) {
    var oldId = String(values[row - 1][1]).split('/d/')[1];
    try { if (oldId) DriveApp.getFileById(oldId).setTrashed(true); } catch (err) { /* ไฟล์เก่าถูกลบไปแล้ว */ }
    sheet.getRange(row, 2).setValue(image); // คงชื่อหลักและฉายาเดิมไว้
  } else {
    sheet.appendRow(["'" + name, image]);
  }
}

// ฉายาที่จะเก็บหลังแก้ชื่อ: ชื่อเดิมกลายเป็นฉายา (แชมป์ที่ได้ด้วยชื่อเดิมยังนับรวม) ตัดตัวซ้ำและตัวที่ตรงกับชื่อใหม่
function mergedAliases(oldName, newName, aliases) {
  var out = [];
  [oldName].concat(aliases).forEach(function (a) {
    a = String(a || '').trim().slice(0, 60);
    if (!a || nameKey(a) === nameKey(newName)) return;
    if (out.some(function (o) { return nameKey(o) === nameKey(a); })) return;
    out.push(a);
  });
  return out.join(', ');
}

// ชื่อหรือฉายาที่เป็นชื่อหลักของแถวอื่น = คนเดียวกันที่เคยแยกแถวไว้ -> เลขแถวเหล่านั้น (มากไปน้อย ลบจากล่างขึ้นบนได้เลย)
function duplicateRows(values, row, names) {
  var keys = names.map(nameKey);
  var out = [];
  for (var i = 1; i < values.length; i++) {
    if (i + 1 !== row && values[i][0] && keys.indexOf(nameKey(values[i][0])) !== -1) out.push(i + 1);
  }
  return out.reverse();
}

function trashImage(url) {
  var id = String(url || '').split('/d/')[1];
  try { if (id) DriveApp.getFileById(id).setTrashed(true); } catch (err) { /* ไฟล์ถูกลบไปแล้ว */ }
}

// แก้ชื่อที่แสดงและฉายาจากหน้า admin (คนที่ยังไม่มีแถวใน Profiles จะได้แถวใหม่)
// ถ้าฉายาไปตรงกับชื่อหลักของแถวอื่น: รวมแถวนั้นเข้ามา (ฉายาของมันด้วย) ใช้รูปเดิมของแถวนี้ ถ้าไม่มีค่อยใช้รูปของแถวที่รวม แล้วลบแถวนั้น
function editProfile(p) {
  checkAdmin(p.key);
  var name = String(p.name || '').trim();
  var newName = String(p.newName || '').trim().slice(0, 60);
  if (!name || !newName) throw new Error('ไม่มีชื่อ');
  var sheet = getProfileSheet();
  var values = sheet.getDataRange().getValues();
  var row = profileRow(values, name);
  var wanted = aliasList(p.aliases);
  var dupes = duplicateRows(values, row, [name, newName].concat(wanted));
  dupes.forEach(function (r) { wanted = wanted.concat([values[r - 1][0]], aliasList(values[r - 1][2])); });
  var aliases = mergedAliases(name, newName, wanted);
  var image = row ? String(values[row - 1][1] || '') : '';
  dupes.forEach(function (r) {
    var img = String(values[r - 1][1] || '');
    if (!image && img) image = img; else trashImage(img);
  });
  var cells = ["'" + newName, image, aliases ? "'" + aliases : ''];
  if (row) sheet.getRange(row, 1, 1, 3).setValues([cells]);
  else sheet.appendRow(cells);
  dupes.forEach(function (r) { sheet.deleteRow(r); });
}

// ลบโปรไฟล์ที่ทำผิด: ลบแถว (ชื่อหลักตรงเท่านั้น) และย้ายรูปไปถังขยะ · แชมป์ไม่หาย จะนับตามชื่อในข้อมูลคอมโบตามเดิม
function deleteProfile(p) {
  checkAdmin(p.key);
  var sheet = getProfileSheet();
  var values = sheet.getDataRange().getValues();
  var row = duplicateRows(values, 0, [String(p.name || '')])[0];
  if (!row) throw new Error('ไม่พบโปรไฟล์นี้');
  trashImage(values[row - 1][1]);
  sheet.deleteRow(row);
}

// แถวในแท็บ TierLists -> [{ id, owner, image, date }] (ข้ามหัวตารางและแถวไม่มีรูป)
// เรียงตามคอลัมน์ order ที่ผู้ดูแลลากจัดไว้ · แถวที่ยังไม่มี order (อัปใหม่หลังจัดครั้งล่าสุด) ขึ้นก่อน ใหม่สุดก่อน
function tierListsList(values) {
  return values.slice(1).filter(function (r) { return r[0] && r[2]; })
    .map(function (r) {
      var d = r[3] instanceof Date ? Utilities.formatDate(r[3], TZ, 'yyyy-MM-dd') : String(r[3]);
      var order = r[4] === '' || r[4] === undefined ? null : Number(r[4]);
      return { id: String(r[0]), owner: String(r[1]), image: String(r[2]), date: d, order: order };
    })
    .sort(function (a, b) {
      if ((a.order === null) !== (b.order === null)) return a.order === null ? -1 : 1;
      return a.order === null ? Number(b.id) - Number(a.id) : a.order - b.order;
    })
    .map(function (t) { return { id: t.id, owner: t.owner, image: t.image, date: t.date }; });
}

function getTierListSheet() {
  var ss = SpreadsheetApp.openById(WINNER_SHEET_ID);
  var sheet = ss.getSheetByName(TIERLIST_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(TIERLIST_TAB);
    sheet.appendRow(['id', 'owner', 'image', 'date', 'order']);
  } else if (sheet.getRange(1, 5).getValue() !== 'order') {
    sheet.getRange(1, 5).setValue('order'); // แท็บที่สร้างก่อนมีคอลัมน์ order
  }
  return sheet;
}

// เพิ่มรูป Tier List ของแฟน (owner = ชื่อเจ้าของ) คืนแถวที่เพิ่มให้หน้า admin แสดงทันที
function saveTierList(p) {
  checkAdmin(p.key);
  var owner = String(p.owner || '').trim().slice(0, 40);
  if (!owner) throw new Error('ไม่มีชื่อเจ้าของ Tier List');
  var m = /^data:image\/jpeg;base64,(.+)$/.exec(p.imageData || '');
  if (!m) throw new Error('ไฟล์รูปไม่ถูกต้อง');
  var bytes = Utilities.base64Decode(m[1]);
  if (bytes.length > MAX_TIERLIST_BYTES) throw new Error('รูปใหญ่เกิน 800KB');

  var parent = DriveApp.getFolderById(FOLDER_ID);
  var folders = parent.getFoldersByName(TIERLIST_FOLDER);
  var folder = folders.hasNext() ? folders.next() : parent.createFolder(TIERLIST_FOLDER);
  var id = String(new Date().getTime());
  var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', id + '-' + owner + '.jpg'));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var row = { id: id, owner: owner, image: 'https://lh3.googleusercontent.com/d/' + file.getId(), date: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') };
  getTierListSheet().appendRow([id, "'" + owner, row.image, "'" + row.date]);
  return row;
}

// เลขแถว (เริ่ม 1 แบบ Sheet) ของ id นี้ในแท็บ TierLists, 0 ถ้าไม่มี
function tierListRow(values, id) {
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(id)) return i + 1;
  }
  return 0;
}

// แก้ชื่อเจ้าของ Tier List
function renameTierList(p) {
  checkAdmin(p.key);
  var owner = String(p.owner || '').trim().slice(0, 40);
  if (!owner) throw new Error('ไม่มีชื่อเจ้าของ Tier List');
  var sheet = getTierListSheet();
  var row = tierListRow(sheet.getDataRange().getValues(), p.id);
  if (!row) throw new Error('ไม่พบ Tier List นี้');
  sheet.getRange(row, 2).setValue("'" + owner);
}

// ids ตามลำดับที่ผู้ดูแลลากจัด -> ค่า order ของแต่ละแถว (1, 2, 3, ...) id ที่ไม่อยู่ในรายการคงค่าเดิม
function orderColumn(values, ids) {
  return values.slice(1).map(function (r) {
    var i = ids.indexOf(String(r[0]));
    return [i === -1 ? (r[4] === undefined ? '' : r[4]) : i + 1];
  });
}

function reorderTierLists(p) {
  checkAdmin(p.key);
  if (!Array.isArray(p.ids)) throw new Error('ไม่มีลำดับ');
  var sheet = getTierListSheet();
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return;
  sheet.getRange(2, 5, values.length - 1, 1).setValues(orderColumn(values, p.ids.map(String)));
}

// ลบ Tier List: ลบแถว และย้ายรูปไปถังขยะ Drive
function deleteTierList(p) {
  checkAdmin(p.key);
  var sheet = getTierListSheet();
  var values = sheet.getDataRange().getValues();
  var row = tierListRow(values, p.id);
  if (!row) throw new Error('ไม่พบ Tier List นี้');
  var fileId = String(values[row - 1][2]).split('/d/')[1];
  try { if (fileId) DriveApp.getFileById(fileId).setTrashed(true); } catch (err) { /* ไฟล์ถูกลบไปแล้ว */ }
  sheet.deleteRow(row);
}

// รับ data URL (base64) บันทึกเป็นไฟล์ใน Drive และคืนลิงก์ที่ใช้ใน <img> ได้
function saveImage(dataUrl, title) {
  var m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error('ไฟล์รูปไม่ถูกต้อง');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('รูปใหญ่เกิน 2MB');

  var file = DriveApp.getFolderById(FOLDER_ID)
    .createFile(Utilities.newBlob(bytes, m[1], new Date().getTime() + '-' + title));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://lh3.googleusercontent.com/d/' + file.getId();
}

// กด Run ฟังก์ชันนี้ในหน้า editor หนึ่งครั้ง เพื่ออนุญาตสิทธิ์ Drive และ Sheets
function authorize() {
  DriveApp.getFolderById(FOLDER_ID).createFile('auth-test.txt', 'ok').setTrashed(true);
  SpreadsheetApp.openById(SHEET_ID).getName();
}

function parseTimes(v) {
  if (Array.isArray(v)) return v;
  try {
    var arr = JSON.parse(v);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch (err) {
    return v ? String(v).split(',') : [];
  }
}

function json(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
