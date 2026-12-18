/* lib/record.js: Record mode for affine·mess applets.  VERSION 2026-12-18c
 *
 * Records the narrator's microphone together with a time-stamped log of every state change of the applet,
 * so a lesson can later replay the applet itself (not a screen video) in sync with the cleaned narration.
 * Visitors never see it: the panel shows only in a browser that holds the key (see KEY_HASH below), and never when framed.
 *
 * Use in an applet:
 *   <script src="lib/record.js?v=2026-12-18c"></script>
 *   AMRecord.attach({
 *     app: 'tangent-sums', appVersion: '…',
 *     getState: function () { return {...} },      // small, JSON-able snapshot of everything on screen
 *     applyState: function (s) { ... }              // puts the applet into state s (used by Replay)
 *   });
 *   AMRecord.changed('zoom-in');   // call wherever the state may have changed; the argument names the control used
 *   AMRecord.event('note', {...}); // optional discrete events
 *
 * One take = one bundle download: <app>-take<NN>-<stamp>.zip holding audio.webm (Chrome/Firefox, Opus) or
 * audio.m4a (Safari, AAC) and log.json:
 *   { format:'am-record/1', app, appVersion, recorder, mime, startedAt (ISO), duration (s),
 *     viewport:{w,h,dpr}, events:[ {t, type:'state', src, s} | {t, type:'event', name, data} ] }
 * t is seconds from the first audio sample (MediaRecorder start). The first event is the state at t = 0.
 * State samples are coalesced to at most one per animation frame and written only when the state changed.
 */
(function (root) {
  'use strict';
  var VERSION = '2026-12-18c';
  // Shown only to Alon: visiting any page with ?record=<key> once stores the key in this browser (localStorage);
  // the panel appears when the stored key's SHA-256 matches KEY_HASH. ?record=off forgets it. Never shown when framed.
  // Not security, just keeps the button out of visitors' sight.
  var KEY_HASH = '1291c1702f77efb863f7143c11b475c0ef864a6ae96a00f959036d7702654c4c';
  var active = false;
  var cfg = null;
  var take = null;           // the recording in progress: {t0, events, chunks, mr, stream, mime}
  var last = null;           // the last finished take: {blob, log, name}
  var lastJSON = null, raf = 0, pendSrc = null, pendT = 0;
  var replaying = null;
  var ui = {};

  function now() { return performance.now(); }
  function tNow() { return take && take.t0 != null ? (now() - take.t0) / 1000 : 0; }
  function r3(x) { return Math.round(x * 1000) / 1000; }

  /* ------------------------------------------------------------ logging */
  function changed(src) {
    if (!take || take.t0 == null || replaying) return;
    if (!raf) { pendT = tNow(); raf = requestAnimationFrame(sample); }
    if (src) pendSrc = src;
  }
  function sample() {
    raf = 0;
    if (!take || take.t0 == null) return;
    var s = cfg.getState(), j = JSON.stringify(s);
    if (j !== lastJSON) { take.events.push({ t: r3(pendT), type: 'state', src: pendSrc || null, s: s }); lastJSON = j; }
    pendSrc = null;
  }
  function event(name, data) {
    if (!take || take.t0 == null || replaying) return;
    take.events.push({ t: r3(tNow()), type: 'event', name: name, data: data === undefined ? null : data });
  }

  /* ------------------------------------------------------------ recording */
  var MIMES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
  function pickMime() {
    if (!root.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    for (var i = 0; i < MIMES.length; i++) if (MediaRecorder.isTypeSupported(MIMES[i])) return MIMES[i];
    return '';
  }
  function micConstraints() {
    // raw voice: no browser processing; channel count and rate left to the device (ffmpeg downmixes later)
    var a = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if (ui.mic && ui.mic.value) a.deviceId = { exact: ui.mic.value };
    return { audio: a, video: false };
  }
  // One AudioContext for the level meter, created and resumed inside a click (Chrome starts it suspended otherwise,
  // and a suspended meter reads silence).
  var AC = null;
  function audioCtx() {
    try {
      if (!AC) AC = new (root.AudioContext || root.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
    } catch (_) {}
    return AC;
  }
  var meter = null;          // {stream, dev, src, an}
  var lvl = { db: -Infinity, quietSince: 0, takeMax: -Infinity };
  var SILENT_DB = -60;       // peak below this counts as no sound
  function openMic() {
    audioCtx();
    if (meter && meter.stream.active && (!ui.mic.value || meter.dev === ui.mic.value)) return Promise.resolve(meter.stream);
    closeMic();
    return navigator.mediaDevices.getUserMedia(micConstraints()).then(function (stream) {
      var tr = stream.getAudioTracks()[0];
      meter = { stream: stream, dev: (tr && tr.getSettings().deviceId) || ui.mic.value };
      ui.dev.textContent = tr ? tr.label || 'microphone' : 'no audio track';
      if (tr) tr.onended = function () { status('The microphone stopped (unplugged or taken by another app).'); warn(true); };
      listMics();
      var ac = audioCtx();
      if (ac) {
        var an = ac.createAnalyser(); an.fftSize = 2048;
        var src = ac.createMediaStreamSource(stream); src.connect(an);
        meter.src = src; meter.an = an;
        var buf = new Float32Array(an.fftSize);
        (function loop() {
          if (!meter || meter.stream !== stream) return;
          an.getFloatTimeDomainData(buf);
          var pk = 0; for (var i = 0; i < buf.length; i++) { var v = Math.abs(buf[i]); if (v > pk) pk = v; }
          var db = 20 * Math.log10(pk + 1e-9), now_ = now();
          lvl.db = db;
          if (db > SILENT_DB) lvl.quietSince = now_;
          if (take && take.t0 != null) {
            lvl.takeMax = Math.max(lvl.takeMax, db);
            warn(now_ - lvl.quietSince > 4000);
          }
          var w = Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%', col = pk > 0.97 ? '#B3261E' : 'var(--accent, #B85820)';
          ui.lvl.style.width = ui.lvl2.style.width = w; ui.lvl.style.background = ui.lvl2.style.background = col;
          requestAnimationFrame(loop);
        })();
      }
      return stream;
    });
  }
  function closeMic() {
    if (!meter) return;
    try { meter.stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); } catch (_) {}
    try { meter.src && meter.src.disconnect(); } catch (_) {}
    meter = null; if (ui.lvl) ui.lvl.style.width = ui.lvl2.style.width = '0';
    if (ui.test) ui.test.textContent = 'Test mic';
  }
  function warn(on) {
    if (!ui.box) return;
    var was = ui.box.classList.contains('silent');
    ui.box.classList.toggle('silent', !!on);
    if (on && !was) { ui.box.classList.remove('min'); status('No sound is reaching the recorder from “' + ui.dev.textContent + '”. Check the mic’s mute and the input choice above (or System Settings → Sound → Input), then Stop and record again.'); }
    else if (!on && was && take) status('Recording. Sound is coming through again.');
  }
  function listMics() {
    if (!navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (ds) {
      var keep = ui.mic.value || (meter && meter.dev) || '';
      ui.mic.innerHTML = '';
      ds.filter(function (d) { return d.kind === 'audioinput'; }).forEach(function (d, i) {
        var o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || ('Microphone ' + (i + 1));
        ui.mic.appendChild(o);
      });
      if (keep && Array.prototype.some.call(ui.mic.options, function (o) { return o.value === keep; })) ui.mic.value = keep;
    }).catch(function () {});
  }

  function start() {
    if (take || replaying) return;
    var mime = pickMime();
    if (!root.MediaRecorder) { status('This browser cannot record audio.'); return; }
    status('Opening the microphone…');
    openMic().then(function (stream) {
      var opts = { audioBitsPerSecond: 256000 };
      if (mime) opts.mimeType = mime;
      var mr = new MediaRecorder(stream, opts);
      take = { t0: null, events: [], chunks: [], mr: mr, mime: mr.mimeType || mime, startedAt: new Date() };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) take.chunks.push(e.data); };
      mr.onstart = function () {
        take.t0 = now(); take.startedAt = new Date();
        lvl.takeMax = -Infinity; lvl.quietSince = now();
        lastJSON = null; pendSrc = 'start'; pendT = 0;
        take.events.push({ t: 0, type: 'state', src: 'start', s: cfg.getState() });
        lastJSON = JSON.stringify(take.events[0].s); pendSrc = null;
        setRecUI(true); tick();
      };
      mr.onstop = finish;
      mr.onerror = function (e) { status('Recorder error: ' + (e.error && e.error.message || e)); };
      mr.start(1000);
    }).catch(function (err) {
      status('No microphone: ' + (err && err.message || err) + '. Allow the microphone for this site and try again.');
    });
  }
  function stop() { if (take && take.mr.state !== 'inactive') { sample(); take.tEnd = tNow(); take.mr.stop(); } }
  function finish() {
    var t = take; take = null; setRecUI(false);
    closeMic();                                         // the mic is live only while testing or recording
    var ext = /mp4|aac/.test(t.mime) ? 'm4a' : /ogg/.test(t.mime) ? 'ogg' : 'webm';
    var audio = new Blob(t.chunks, { type: t.mime || 'audio/webm' });
    var n = (+(localStorage.getItem('amrec-take-' + cfg.app) || 0)) + 1;
    try { localStorage.setItem('amrec-take-' + cfg.app, n); } catch (_) {}
    var st = t.startedAt, p2 = function (x) { return (x < 10 ? '0' : '') + x; };
    var stamp = st.getFullYear() + p2(st.getMonth() + 1) + p2(st.getDate()) + '-' + p2(st.getHours()) + p2(st.getMinutes()) + p2(st.getSeconds());
    var name = cfg.app + '-take' + p2(n) + '-' + stamp;
    var log = {
      format: 'am-record/1', recorder: 'lib/record.js ' + VERSION, app: cfg.app, appVersion: cfg.appVersion || null,
      take: n, mime: t.mime, mic: ui.dev.textContent, peakDb: isFinite(lvl.takeMax) ? Math.round(lvl.takeMax * 10) / 10 : null, audioFile: 'audio.' + ext, startedAt: st.toISOString(), duration: r3(t.tEnd || 0),
      viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 }, userAgent: navigator.userAgent,
      events: t.events
    };
    audio.arrayBuffer().then(function (ab) {
      var zip = makeZip([
        { name: 'log.json', data: new TextEncoder().encode(JSON.stringify(log, null, 1)) },
        { name: 'audio.' + ext, data: new Uint8Array(ab) }
      ]);
      last = { blob: audio, log: log, name: name, zip: zip };
      download(zip, name + '.zip');
      ui.replay.disabled = false; ui.again.disabled = false;
      var silent = !(lvl.takeMax > SILENT_DB);
      warn(false);
      status((silent ? 'This take has NO SOUND (loudest peak ' + (isFinite(lvl.takeMax) ? Math.round(lvl.takeMax) + ' dB' : 'none') + '). ' : '') +
        'Saved ' + name + '.zip (' + fmtT(log.duration) + ', ' + log.events.length + ' events).');
    });
  }
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  /* ------------------------------------------------------------ replay of the last take (checks the log) */
  function replay() {
    if (!last || take) return;
    if (replaying) { endReplay(); return; }
    var ev = last.log.events.filter(function (e) { return e.type === 'state'; });
    var au = new Audio(URL.createObjectURL(last.blob));
    replaying = { au: au, ev: ev, i: -1 };
    ui.replay.textContent = 'Stop replay'; ui.rec.disabled = true;
    au.onended = endReplay;
    au.play().then(function () {
      (function loop() {
        if (!replaying || replaying.au !== au) return;
        var t = au.currentTime, i = replaying.i;
        while (i + 1 < ev.length && ev[i + 1].t <= t) i++;
        if (i !== replaying.i && i >= 0) { replaying.i = i; cfg.applyState(ev[i].s); }
        ui.time.textContent = fmtT(t);
        requestAnimationFrame(loop);
      })();
    }).catch(function (e) { status('Cannot play: ' + e.message); endReplay(); });
  }
  function endReplay() {
    if (!replaying) return;
    try { replaying.au.pause(); URL.revokeObjectURL(replaying.au.src); } catch (_) {}
    replaying = null; ui.replay.textContent = 'Replay'; ui.rec.disabled = false; ui.time.textContent = '0:00';
  }

  /* ------------------------------------------------------------ zip (stored, no compression) */
  var CRC = (function () { var c, t = new Uint32Array(256); for (var n = 0; n < 256; n++) { c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(d) { var c = 0xFFFFFFFF; for (var i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function makeZip(files) {
    var parts = [], cd = [], off = 0, d = new Date();
    var dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
    var dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
    files.forEach(function (f) {
      var nm = new TextEncoder().encode(f.name), crc = crc32(f.data), sz = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0, true); h.setUint16(8, 0, true);
      h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true);
      h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, nm, f.data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0, true); c.setUint16(10, 0, true);
      c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true);
      c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cd.push(c.buffer, nm);
      off += 30 + nm.length + sz;
    });
    var cdSize = cd.reduce(function (s, b) { return s + (b.byteLength || b.length); }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(cd, [e.buffer]), { type: 'application/zip' });
  }

  /* ------------------------------------------------------------ panel */
  function fmtT(s) { s = Math.max(0, s); var m = Math.floor(s / 60), r = Math.floor(s % 60); return m + ':' + (r < 10 ? '0' : '') + r; }
  function status(msg) { if (ui.msg) ui.msg.textContent = msg; }
  function tick() { if (!take) return; ui.time.textContent = fmtT(tNow()); ui.n.textContent = take.events.length + ' ev'; setTimeout(tick, 250); }
  function setRecUI(on) {
    ui.box.classList.toggle('on', on);
    ui.rec.textContent = on ? 'Stop' : 'Record';
    ui.mic.disabled = on; ui.test.disabled = on; ui.replay.disabled = on || !last; ui.again.disabled = on || !last;
    if (on) status('Recording. Every change in the applet is logged with the time.');
    else { ui.time.textContent = '0:00'; ui.n.textContent = ''; }
  }
  function buildUI() {
    var st = document.createElement('style');
    st.textContent =
      '#amrec{position:fixed;right:14px;bottom:14px;z-index:9999;width:300px;background:var(--paper-card,#FBF6E8);' +
      'border:1px solid var(--line,#B8AB8A);border-radius:4px;box-shadow:0 10px 28px -18px rgba(30,24,16,.55);' +
      'font-family:var(--mono,ui-monospace,Menlo,monospace);font-size:11.5px;color:var(--ink,#1E1810);padding:9px 11px 10px}' +
      '#amrec .h{display:flex;align-items:center;gap:8px;margin-bottom:7px}' +
      '#amrec .k{font-size:9.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--accent-deep,#8A3F12)}' +
      '#amrec .dot{width:9px;height:9px;border-radius:50%;background:var(--ink-faint,#8A7D66)}' +
      '#amrec.on .dot{background:#B3261E;animation:amrecb 1s steps(2) infinite}@keyframes amrecb{50%{opacity:.25}}' +
      '#amrec .t{margin-left:auto;font-variant-numeric:tabular-nums}#amrec .n{color:var(--ink-faint,#8A7D66)}' +
      '#amrec .row{display:flex;gap:6px;align-items:center;margin-top:6px}' +
      '#amrec button,#amrec select{font:inherit;font-size:11.5px;border:1px solid var(--line,#B8AB8A);border-radius:3px;' +
      'background:var(--paper,#F2EBD9);color:inherit;padding:4px 9px;cursor:pointer}' +
      '#amrec button.rec{background:var(--ink,#1E1810);color:var(--paper-card,#FBF6E8);border-color:var(--ink,#1E1810)}' +
      '#amrec.on button.rec{background:#B3261E;border-color:#B3261E}' +
      '#amrec button:disabled{opacity:.45;cursor:default}#amrec select{flex:1;min-width:0;padding:3px 4px}' +
      '#amrec .meter{flex:1;height:6px;background:var(--line-soft,#D4C9AC);border-radius:3px;overflow:hidden}' +
      '#amrec .lvl,#amrec .lvl2{display:block;height:100%;width:0;background:var(--accent,#B85820)}' +
      '#amrec .meter.mini{flex:0 0 60px}#amrec .dev-row{color:var(--ink-faint,#8A7D66);font-size:10.5px}#amrec .dev{color:var(--ink,#1E1810);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#amrec.silent{border-color:#B3261E;box-shadow:0 0 0 3px rgba(179,38,30,.35)}#amrec.silent .msg{color:#B3261E}' +
      '#amrec .h{cursor:pointer}#amrec.min{width:auto}#amrec.min .row:not(.ctl),#amrec.min .msg,#amrec.min .rp,#amrec.min .ag{display:none}#amrec.min .h{margin:0}' +
      '#amrec .msg{margin-top:7px;color:var(--ink-soft,#5C5142);font-family:var(--serif,Georgia,serif);font-size:13px;line-height:1.35}';
    document.head.appendChild(st);
    var b = document.createElement('div'); b.id = 'amrec';
    b.innerHTML =
      '<div class="h" title="Click to fold or unfold"><span class="dot"></span><span class="k">Record mode</span><span class="meter mini"><span class="lvl2"></span></span><span class="n"></span><span class="t">0:00</span></div>' +
      '<div class="row"><select class="mic" aria-label="Microphone"><option value="">Default microphone</option></select><button class="test">Test mic</button></div>' +
      '<div class="row"><span class="meter"><span class="lvl"></span></span></div>' +
      '<div class="row dev-row">Input: <span class="dev">not open yet</span></div>' +
      '<div class="row ctl"><button class="rec">Record</button><button class="rp" disabled>Replay</button><button class="ag" disabled>Download again</button></div>' +
      '<div class="msg">Press Record, talk while you use the applet, then Stop. One zip per take (audio + log).</div>';
    document.body.appendChild(b);
    ui = { box: b, rec: b.querySelector('.rec'), replay: b.querySelector('.rp'), again: b.querySelector('.ag'), mic: b.querySelector('.mic'),
           time: b.querySelector('.t'), n: b.querySelector('.n'), lvl: b.querySelector('.lvl'), lvl2: b.querySelector('.lvl2'), dev: b.querySelector('.dev'), test: b.querySelector('.test'), msg: b.querySelector('.msg') };
    ['pointerdown', 'wheel', 'keydown'].forEach(function (ev) { b.addEventListener(ev, function (e) { e.stopPropagation(); }); });
    b.querySelector('.h').addEventListener('click', function () { b.classList.toggle('min'); });
    ui.rec.addEventListener('click', function () { take ? stop() : start(); });
    ui.replay.addEventListener('click', replay);
    ui.again.addEventListener('click', function () { if (last) download(last.zip, last.name + '.zip'); });
    var testT = 0;
    b.querySelector('.test').addEventListener('click', function () {
      if (meter && !take) { stopTest(); status('Microphone closed.'); return; }
      clearTimeout(testT); testT = setTimeout(function () { if (!take) { stopTest(); status('Microphone closed after 30 s of testing.'); } }, 30000);
      ui.test.textContent = 'Stop test';
      openMic().then(function () { status('Listening to “' + ui.dev.textContent + '”. Speak: the bar should reach about two thirds, never red.'); })
        .catch(function (err) { status('No microphone: ' + (err && err.message || err)); });
    });
    function stopTest() { clearTimeout(testT); closeMic(); ui.test.textContent = 'Test mic'; }
    ui.mic.addEventListener('change', function () {
      if (!meter) return;                               // only re-open if it was open (testing)
      closeMic();
      openMic().then(function () { status('Listening to “' + ui.dev.textContent + '”. Speak: the bar should move.'); })
        .catch(function (err) { status('Cannot open that microphone: ' + (err && err.message || err)); });
    });
    if (navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', listMics);
    listMics();
    addEventListener('beforeunload', function (e) { if (take) { e.preventDefault(); e.returnValue = ''; } });
  }

  function sha256hex(str) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
    });
  }
  function checkKey() {
    var framed = true; try { framed = window.self !== window.top; } catch (_) {}
    if (framed || !(root.crypto && crypto.subtle)) return Promise.resolve(false);
    var sp = new URLSearchParams(location.search), q = sp.get('record');
    try {
      if (q === 'off') localStorage.removeItem('amrec-key');
      else if (q) localStorage.setItem('amrec-key', q);
    } catch (_) {}
    if (q != null) {                                  // keep the key out of the address bar and history
      sp.delete('record');
      var qs = sp.toString();
      try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (_) {}
    }
    var k = null; try { k = localStorage.getItem('amrec-key'); } catch (_) {}
    if (!k) return Promise.resolve(false);
    return sha256hex(k).then(function (h) { return h === KEY_HASH; }, function () { return false; });
  }
  function attach(o) {
    cfg = o;
    checkKey().then(function (ok) {
      if (!ok) return;
      active = true; root.AMRecord.active = true;
      if (document.body) buildUI(); else addEventListener('DOMContentLoaded', buildUI);
    });
  }

  root.AMRecord = {
    VERSION: VERSION, active: active, attach: attach, changed: changed, event: event,
    recording: function () { return !!(take && take.t0 != null); }, micOpen: function () { return !!meter; }, _makeZip: makeZip
  };
})(window);
