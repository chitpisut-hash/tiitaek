/* ตี้แตก — เกมปาร์ตี้มือถือเครื่องเดียว
 * ไม่มี build step: ทุกหน้าจอคือฟังก์ชัน render ที่เขียน innerHTML ลง #app แล้วผูก event เอง
 * show() จะเรียก cleanup ของหน้าก่อนหน้าเสมอ (หยุด timer / tilt / wake lock) กันของค้างข้ามหน้า
 */
(() => {
  'use strict';

  const D = window.GAME_DATA;
  const app = document.getElementById('app');
  const $ = (s, r = app) => r.querySelector(s);
  const $$ = (s, r = app) => [...r.querySelectorAll(s)];
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const norm = (w) => (typeof w === 'string' ? { t: w } : w);

  /* ---------- storage ---------- */
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('tiitaek:' + k); return v == null ? d : JSON.parse(v); } catch { return d; }
    },
    set(k, v) {
      try { localStorage.setItem('tiitaek:' + k, JSON.stringify(v)); } catch { /* private mode / quota */ }
    },
  };
  const TIMES = [30, 45, 60, 90, 120];
  const settings = Object.assign({ time: 60, sound: true, vibrate: true, tilt: true }, store.get('settings', {}));
  if (!TIMES.includes(settings.time)) settings.time = 60;
  const saveSettings = () => store.set('settings', settings);
  const loaded = store.get('customDecks', []);
  let customDecks = (Array.isArray(loaded) ? loaded : [])
    .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.words))
    .map((c) => ({ id: c.id, name: c.name, kind: c.kind === 'song' ? 'song' : 'word', words: c.words.filter((w) => typeof w === 'string') }))
    .filter((c) => c.words.length);
  const saveCustom = () => store.set('customDecks', customDecks);

  /* ---------- sound (WebAudio, ไม่ต้องมีไฟล์เสียง) ---------- */
  const Sound = (() => {
    let ctx = null;
    const ensure = () => {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return ctx;
    };
    const tone = (freq, dur, type = 'sine', when = 0, vol = 0.2) => {
      if (!settings.sound) return;
      const c = ensure();
      if (!c) return;
      const t = c.currentTime + when;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + dur + 0.05);
    };
    /** เสียงเต๋ากระทบ = noise สั้น ๆ ผ่าน bandpass (ความถี่สูง = เต๋ากระทบกัน · ต่ำลง = กระทบโต๊ะ) */
    let noiseBuf = null;
    const clack = (c, t, vol, freq) => {
      if (!noiseBuf) {
        noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.06), c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = noiseBuf;
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = 2;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      src.connect(f).connect(g).connect(c.destination);
      src.start(t);
      src.stop(t + 0.06);
    };
    /** ทอยเต๋า 2 ลูก: เขย่าในมือ shake วิ แล้วตกกระทบโต๊ะ 3 ครั้งภายใน toss วิ (ตรงกับจังหวะแตะโต๊ะใน keyframes toss 40/70/100%) */
    const dice = (shake, toss) => {
      if (!settings.sound) return;
      const c = ensure();
      if (!c) return;
      const t0 = c.currentTime + 0.02;
      for (let t = 0; t < shake; t += 0.03 + Math.random() * 0.03) clack(c, t0 + t, 0.15 + Math.random() * 0.2, 3000 + Math.random() * 2500);
      [[0.4, 1], [0.7, 0.5], [1, 0.22]].forEach(([k, a]) => {
        const t = t0 + shake + toss * k;
        clack(c, t, 0.9 * a, 1400 + Math.random() * 800);
        clack(c, t + 0.012 + Math.random() * 0.02, 0.8 * a, 1400 + Math.random() * 800);
        tone(150, 0.07, 'sine', t - c.currentTime, 0.25 * a);
      });
      for (let k = 0.42; k < 1; k += 0.035 + Math.random() * 0.04) clack(c, t0 + shake + toss * k, 0.12 * (1.1 - k), 2200 + Math.random() * 1500);
    };
    return {
      unlock: ensure,
      dice,
      step: () => tone(700, 0.06, 'triangle', 0, 0.12),
      tick: () => tone(880, 0.08, 'square', 0, 0.08),
      go: () => tone(1320, 0.3, 'square', 0, 0.1),
      warn: () => tone(660, 0.06, 'square', 0, 0.06),
      correct: () => { tone(988, 0.1); tone(1319, 0.2, 'sine', 0.09); },
      pass: () => tone(196, 0.25, 'sawtooth', 0, 0.08),
      end: () => [784, 659, 523].forEach((f, i) => tone(f, 0.28, 'triangle', i * 0.18)),
    };
  })();
  const buzz = (p) => { if (settings.vibrate && navigator.vibrate) navigator.vibrate(p); };

  /* ---------- tilt (เอียงหัว) ----------
   * ใช้องค์ประกอบแนวตั้งของแกน z ของจอ = cos(beta)·cos(gamma)
   *   จอหันขึ้นฟ้า = +1 · จอตั้งฉากพื้น (แปะหน้าผาก) ≈ 0 · จอหันลงพื้น = -1
   * ค่านี้ต่อเนื่องแม้ beta/gamma จะกระโดดตอนผ่าน ±90° และใช้ได้ทั้งแนวตั้ง/แนวนอน
   * ก้มหน้า (จอหันลงพื้น) = ถูก · เงยหน้า (จอหันขึ้นฟ้า) = ผ่าน
   * หลังตอบแต่ละครั้งต้องกลับมาท่าตรงก่อน (armed) ไม่งั้นก้มค้างจะนับรัว ๆ */
  const Tilt = (() => {
    const DOWN = -0.6, UP = 0.6, NEUTRAL = 0.35;
    let handler = null;
    const facing = (e) => {
      if (e.beta == null || e.gamma == null) return null;
      const r = Math.PI / 180;
      return Math.cos(e.beta * r) * Math.cos(e.gamma * r);
    };
    const request = async () => {
      if (!window.isSecureContext || typeof DeviceOrientationEvent === 'undefined') return false;
      if (typeof DeviceOrientationEvent.requestPermission === 'function') { // iOS 13+ ต้องขอสิทธิ์ใน user gesture
        try { return (await DeviceOrientationEvent.requestPermission()) === 'granted'; } catch { return false; }
      }
      return true;
    };
    const stop = () => {
      if (handler) window.removeEventListener('deviceorientation', handler);
      handler = null;
    };
    const start = (onTilt) => {
      stop();
      let armed = false;
      handler = (e) => {
        const f = facing(e);
        if (f == null) return;
        if (!armed) { if (Math.abs(f) < NEUTRAL) armed = true; return; }
        if (f < DOWN) { armed = false; onTilt('correct'); } else if (f > UP) { armed = false; onTilt('pass'); }
      };
      window.addEventListener('deviceorientation', handler);
    };
    return { request, start, stop };
  })();

  /* ---------- wake lock + fullscreen (ทำได้แค่ไหนเอาแค่นั้น) ---------- */
  const Wake = {
    lock: null,
    want: false,
    async on() {
      this.want = true;
      try {
        if (!('wakeLock' in navigator)) return;
        const lock = await navigator.wakeLock.request('screen');
        if (this.want) this.lock = lock; else lock.release();
      } catch { /* ignore */ }
    },
    off() { this.want = false; try { if (this.lock) this.lock.release(); } catch { /* ignore */ } this.lock = null; },
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Wake.want) Wake.on();
  });
  const enterFullscreen = async (orient = 'landscape') => {
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
      if (screen.orientation && screen.orientation.lock) await screen.orientation.lock(orient);
    } catch { /* iOS / desktop ไม่รองรับ ไม่เป็นไร */ }
  };
  const exitFullscreen = () => {
    try {
      if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    } catch { /* ignore */ }
  };

  /* ---------- screen + navigation ---------- */
  let cleanup = null;
  const show = (html, mount) => {
    if (cleanup) { const c = cleanup; cleanup = null; c(); }
    app.innerHTML = html;
    window.scrollTo(0, 0);
    if (mount) cleanup = mount() || null;
  };
  // ปุ่ม back ของ Android/เบราว์เซอร์ → กลับหน้าแรก แทนที่จะปิดแอป
  const enterApp = () => { if (!history.state || !history.state.tt) history.pushState({ tt: 1 }, ''); };
  window.addEventListener('popstate', () => renderHome());
  const goHome = () => { if (history.state && history.state.tt) history.back(); else renderHome(); };

  const timeLabel = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60} นาที` : `${s} วิ`);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const topbar = (title) => `
    <header class="topbar">
      <button class="icon-btn" data-home aria-label="กลับหน้าแรก">←</button>
      <h1>${title}</h1>
      <span class="icon-btn ghost"></span>
    </header>`;
  const bindHome = () => $$('[data-home]').forEach((b) => b.addEventListener('click', goHome));

  /** นับถอยหลังทุก 100ms จาก timestamp (ไม่ drift แม้แท็บโดนพักชั่วคราว) */
  const countdownTimer = (seconds, onTick, onEnd) => {
    const endAt = Date.now() + seconds * 1000;
    let last = null;
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (left !== last) { last = left; onTick(left); }
      if (left <= 0) { clearInterval(id); onEnd(); }
    }, 100);
    onTick(seconds);
    last = seconds;
    return () => clearInterval(id);
  };

  /** ย่อขนาดตัวอักษรจนคำพอดีกล่อง — ลองบรรทัดเดียวก่อน ไม่พอค่อยยอมให้ตัดบรรทัด */
  const fitText = (el) => {
    const box = el.parentElement;
    const W = box.clientWidth, H = box.clientHeight;
    let size = Math.min(H * 0.55, W * 0.3, 220);
    el.style.whiteSpace = 'nowrap';
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > W && size > H * 0.16) { size *= 0.92; el.style.fontSize = size + 'px'; }
    if (el.scrollWidth > W) {
      el.style.whiteSpace = 'normal';
      while ((el.scrollHeight > H || el.scrollWidth > W) && size > 14) { size *= 0.92; el.style.fontSize = size + 'px'; }
    }
  };

  // จำคำที่เล่นไปแล้วต่อหมวด (ตลอด session) จะได้ไม่วนเจอคำเดิมรอบถัดไป
  const usedWords = {};
  const drawCards = (id, cards, keyOf) => {
    const used = usedWords[id] || (usedWords[id] = new Set());
    const fresh = cards.filter((c) => !used.has(keyOf(c)));
    if (!fresh.length) { used.clear(); return shuffle(cards); }
    return [...shuffle(fresh), ...shuffle(cards.filter((c) => used.has(keyOf(c))))];
  };
  const markUsed = (id, key) => (usedWords[id] || (usedWords[id] = new Set())).add(key);

  const headsupDecks = () => [
    ...D.headsup,
    ...customDecks.filter((c) => c.kind === 'word').map((c) => ({ ...c, emoji: '✏️', color: '#6C5B7B', custom: true })),
  ];
  /** หมวดเพลงที่สร้างเอง เก็บเป็นบรรทัด "ชื่อเพลง | ศิลปิน | ท่อนเนื้อร้อง" */
  const parseSong = (line) => {
    const [t, a, ...rest] = line.split('|').map((x) => x.trim());
    return { t: t || a || '?', a: t ? a || '' : '', l: rest.filter(Boolean).join(' / ') }; // ท่อนที่คั่นด้วย | หลายท่อนต่อกันด้วย /
  };
  /** emOnly = เฉพาะหมวดที่เล่น E-Melody ได้ (หมวดเพลงไทย + หมวดเพลงที่สร้างเอง) */
  const songDecks = (emOnly) => [
    ...D.songs.filter((d) => !emOnly || d.em),
    ...customDecks.filter((c) => c.kind === 'song')
      .map((c) => ({ id: c.id, name: c.name, emoji: '🎼', color: '#6C5B7B', custom: true, words: c.words.map(parseSong) })),
  ];
  const findDeck = (id) => [...headsupDecks(), ...songDecks(false)].find((d) => d.id === id);

  /* =====================================================================
   * หน้าแรก
   * ===================================================================== */
  function renderHome() {
    exitFullscreen();
    show(`
      <section class="home">
        <div class="hero">
          <img class="logo" src="icons/icon.svg" alt="" width="96" height="96">
          <h1>ตี้แตก</h1>
          <div class="brand">Phigusz</div>
          <p>เกมปาร์ตี้มือถือเครื่องเดียว เล่นกันทั้งแก๊ง</p>
        </div>
        <div class="modes">
          <button class="mode" style="--c:#F28C28" data-mode="headsup">
            <span class="mode-emoji">🙆</span>
            <span><b>ใบ้คำ</b><small>แปะมือถือที่หน้าผาก เพื่อนใบ้ให้ ก้ม = ถูก เงย = ผ่าน</small></span>
          </button>
          <button class="mode" style="--c:#8E5CD9" data-mode="song">
            <span class="mode-emoji">🎵</span>
            <span><b>ทายชื่อเพลง</b><small>เพื่อนร้อง ฮัม หรือเต้น คนถือมือถือทายชื่อเพลง</small></span>
          </button>
          <button class="mode" style="--c:#3D7DD8" data-mode="emelody">
            <span class="mode-emoji">🎶</span>
            <span><b>E-Melody</b><small>ร้องทำนองด้วยเสียง “อี” อย่างเดียว ให้ทีมทายว่าเพลงอะไร</small></span>
          </button>
          <button class="mode" style="--c:#2BB673" data-mode="oneword">
            <span class="mode-emoji">🗣️</span>
            <span><b>ใบ้คนละคำ</b><small>แข่งเป็นทีม ผลัดกันใบ้คนละคำให้เพื่อนในทีมทาย</small></span>
          </button>
          <button class="mode" style="--c:#FF5A5F" data-mode="taboo">
            <span class="mode-emoji">🤐</span>
            <span><b>คำต้องห้าม</b><small>แข่งเป็นทีม อธิบายคำให้ทีมทาย ห้ามหลุดคำต้องห้าม</small></span>
          </button>
          <button class="mode" style="--c:#E0A100" data-mode="wheel">
            <span class="mode-emoji">🎡</span>
            <span><b>หมุนวงล้อ</b><small>ใส่ข้อความเองทุกช่อง กำหนดจำนวนช่องได้ หมุนแล้วลุ้น</small></span>
          </button>
          <button class="mode" style="--c:#A61E4D" data-mode="drink">
            <span class="mode-emoji">🎲</span>
            <span><b>เศรษฐีวงเหล้า</b><small>ทอยเต๋า 2 ลูกเดินกระดานสี่เหลี่ยม ตกช่องไหนโดนช่องนั้น · คลาสสิก/สายจิบ/กำหนดเอง</small></span>
          </button>
          <button class="mode" style="--c:#B7791F" data-mode="king">
            <span class="mode-emoji">👑</span>
            <span><b>King</b><small>แจกไพ่คนละใบ มี K ใบเดียว ใครได้ K เป็น King ออกคำสั่งได้</small></span>
          </button>
          <button class="mode" style="--c:#E8467C" data-mode="tap">
            <span class="mode-emoji">👆</span>
            <span><b>แข่งกดรัว</b><small>วางมือถือกลางวง ได้คนละสี กดรัวให้ไวที่สุด สีที่ชนะขึ้นกลางจอ</small></span>
          </button>
          <button class="mode" style="--c:#14A3A3" data-mode="spy">
            <span class="mode-emoji">🕵️</span>
            <span><b>SPY</b><small>ทุกคนรู้คำลับ ยกเว้นสปาย ถามกันไปมาแล้วจับให้ได้</small></span>
          </button>
          <button class="mode" style="--c:#2E3A87" data-mode="werewolf">
            <span class="mode-emoji">🐺</span>
            <span><b>Werewolf</b><small>กลางคืนหมาป่าแอบกัด กลางวันคุยกันแล้วโหวตจับหมาป่า · มีบทพูดให้ผู้ดำเนินเกม มือใหม่เล่นได้</small></span>
          </button>
          <a class="mode" style="--c:#3B3F9E" href="https://chitpisut-hash.github.io/lucky-draw/#/" target="_blank" rel="noopener">
            <span class="mode-emoji">🎰</span>
            <span><b>สุ่มสนุก ↗</b><small>Lucky Draw Arcade · ใส่รายชื่อครั้งเดียว เลือกเกมสุ่มได้หลายแบบ (เปิดแท็บใหม่ ต้องมีเน็ต)</small></span>
          </a>
        </div>
        <div class="home-links">
          <button class="chip" data-go="decks">✏️ หมวดของฉัน</button>
          <button class="chip" data-go="settings">⚙️ ตั้งค่า</button>
        </div>
      </section>`, () => {
      $$('[data-mode]').forEach((b) => b.addEventListener('click', () => {
        Sound.unlock();
        const m = b.dataset.mode;
        if (m === 'headsup' || m === 'song') renderCategories(m);
        else if (m === 'taboo' || m === 'emelody' || m === 'oneword') renderTeamSetup(m);
        else if (m === 'wheel') renderWheel();
        else if (m === 'drink') renderDrinkSetup();
        else if (m === 'tap') renderTapSetup();
        else if (m === 'king') renderKingSetup();
        else if (m === 'werewolf') renderWWSetup();
        else renderSpySetup();
      }));
      $('[data-go="decks"]').addEventListener('click', renderDecks);
      $('[data-go="settings"]').addEventListener('click', renderSettings);
    });
  }

  /* =====================================================================
   * ใบ้คำ / ทายเพลง — เลือกหมวด
   * ===================================================================== */
  function renderCategories(mode) {
    enterApp();
    const decks = mode === 'song' ? songDecks(false) : headsupDecks();
    const unit = mode === 'song' ? 'เพลง' : 'คำ';
    show(`
      ${topbar(mode === 'song' ? '🎵 ทายชื่อเพลง' : '🙆 ใบ้คำ')}
      <section class="page">
        <p class="lead">เลือกหมวด</p>
        <div class="grid">
          ${decks.map((d) => `
            <button class="cat" style="--c:${d.color}" data-deck="${esc(d.id)}">
              <span class="cat-emoji">${d.emoji}</span>
              <b>${esc(d.name)}</b>
              <small>${d.words.length} ${unit}</small>
            </button>`).join('')}
          <button class="cat add" data-add>
            <span class="cat-emoji">＋</span><b>สร้างหมวดเอง</b><small>${mode === 'song' ? 'ใส่เพลงที่แก๊งชอบ' : 'ใส่คำของแก๊งเรา'}</small>
          </button>
        </div>
      </section>`, () => {
      bindHome();
      $$('[data-deck]').forEach((b) => b.addEventListener('click', () => renderReady(findDeck(b.dataset.deck), mode)));
      $('[data-add]').addEventListener('click', () => renderDecks(null, mode === 'song' ? 'song' : 'word'));
    });
  }

  function renderReady(deck, mode) {
    enterApp();
    let seconds = settings.time;
    const howto = mode === 'song'
      ? ['คนทายถือมือถือแนวนอน แปะหน้าผาก หันจอออกให้เพื่อนเห็น',
        'เพื่อน ๆ ร้อง ฮัม หรือเต้นเพลงนั้น <b>ห้ามร้องท่อนที่มีชื่อเพลง</b>',
        'ทายถูก → <b>ก้มหน้า</b> · อยากข้าม → <b>เงยหน้า</b>']
      : ['คนทายถือมือถือแนวนอน แปะหน้าผาก หันจอออกให้เพื่อนเห็น',
        'เพื่อน ๆ ใบ้ด้วยคำพูดหรือท่าทาง <b>ห้ามพูดคำนั้นตรง ๆ</b>',
        'ทายถูก → <b>ก้มหน้า</b> · อยากข้าม → <b>เงยหน้า</b>'];
    show(`
      ${topbar(`${deck.emoji} ${esc(deck.name)}`)}
      <section class="page">
        <ol class="howto">${howto.map((h) => `<li>${h}</li>`).join('')}</ol>
        <p class="muted small">ถ้าเอียงไม่ติด (เช่นเปิดผ่านลิงก์ http ที่ไม่ใช่ https) ให้เพื่อนกดปุ่ม ถูก/ผ่าน บนจอแทนได้</p>
        <p class="lead">เวลาต่อรอบ</p>
        <div class="seg" id="timeSeg">
          ${TIMES.map((s) => `<button data-s="${s}" class="${s === seconds ? 'on' : ''}">${timeLabel(s)}</button>`).join('')}
        </div>
        <button class="btn big primary" id="start">เริ่มเลย!</button>
      </section>`, () => {
      bindHome();
      $$('#timeSeg button').forEach((b) => b.addEventListener('click', () => {
        seconds = Number(b.dataset.s);
        $$('#timeSeg button').forEach((x) => x.classList.toggle('on', x === b));
      }));
      $('#start').addEventListener('click', async () => {
        Sound.unlock();
        // ทั้งสองอย่างต้องเรียกใน user gesture เดียวกัน (iOS permission / Android fullscreen)
        const perm = settings.tilt ? Tilt.request() : Promise.resolve(false);
        enterFullscreen();
        const tiltOk = await perm;
        playHeadsup(deck, mode, seconds, tiltOk);
      });
    });
  }

  function playHeadsup(deck, mode, seconds, tiltOk) {
    enterApp();
    const cards = drawCards(deck.id, deck.words.map(norm), (w) => w.t);
    const results = [];
    let idx = -1, busy = true, ended = false;
    let stopTimer = () => {}, cdId = 0, flashId = 0, endId = 0;

    show(`
      <section class="play" id="play">
        <div class="play-top">
          <button class="icon-btn light" id="quit" aria-label="ออก">✕</button>
          <div class="timer" id="timer">${seconds}</div>
          <div class="score">✓ <b id="score">0</b></div>
        </div>
        <div class="word-box"><div class="word" id="word"></div></div>
        <div class="sub" id="sub"></div>
        <div class="play-actions">
          <button class="act pass" id="btnPass">↑ ผ่าน</button>
          <button class="act ok" id="btnOk">↓ ถูก!</button>
        </div>
        <div class="overlay show" id="overlay">
          <div class="ov-big" id="ovBig">3</div>
          <div class="ov-text" id="ovText">แปะมือถือที่หน้าผาก หันจอออก</div>
          <div class="ov-hint">${tiltOk ? 'ก้มหน้า = ถูก · เงยหน้า = ผ่าน' : 'ให้เพื่อนกดปุ่ม ถูก / ผ่าน บนจอ'}</div>
        </div>
        <div class="flash" id="flash"></div>
      </section>`, () => {
      const wordEl = $('#word'), subEl = $('#sub'), timerEl = $('#timer'), scoreEl = $('#score');
      const overlay = $('#overlay'), ovBig = $('#ovBig'), ovText = $('#ovText'), flash = $('#flash');

      const next = () => {
        idx++;
        if (idx >= cards.length) { finish('หมดคำแล้ว!'); return; }
        const w = cards[idx];
        markUsed(deck.id, w.t);
        wordEl.textContent = w.t;
        subEl.textContent = w.a ? `🎤 ${w.a}` : '';
        fitText(wordEl);
        busy = false;
      };
      const answer = (kind) => {
        if (busy || ended) return;
        busy = true;
        const ok = kind === 'correct';
        results.push({ w: cards[idx], ok });
        scoreEl.textContent = results.filter((r) => r.ok).length;
        if (ok) { Sound.correct(); buzz(40); } else { Sound.pass(); buzz([30, 40, 30]); }
        flash.className = `flash show ${ok ? 'ok' : 'pass'}`;
        flash.textContent = ok ? 'ถูก! ✓' : 'ผ่าน ➜';
        flashId = setTimeout(() => { flash.className = 'flash'; if (!ended) next(); }, 700);
      };
      const finish = (msg) => {
        if (ended) return;
        ended = true;
        stopTimer();
        Tilt.stop();
        // คำที่ค้างบนจอตอนหมดเวลา นับเป็นข้าม (แบบ Heads Up)
        if (!busy && idx >= 0 && idx < cards.length) results.push({ w: cards[idx], ok: false, late: true });
        Sound.end();
        buzz(400);
        overlay.className = 'overlay show end';
        ovBig.textContent = msg;
        ovText.textContent = `ได้ ${results.filter((r) => r.ok).length} คะแนน`;
        overlay.querySelector('.ov-hint').textContent = '';
        endId = setTimeout(() => renderHeadsupResult(deck, mode, seconds, results), 1600);
      };

      $('#btnOk').addEventListener('click', () => answer('correct'));
      $('#btnPass').addEventListener('click', () => answer('pass'));
      $('#quit').addEventListener('click', () => { if (confirm('ออกจากรอบนี้?')) goHome(); });
      if (tiltOk) Tilt.start(answer);
      Wake.on();
      const refit = () => { if (wordEl.textContent) fitText(wordEl); }; // iOS ล็อกแนวนอนไม่ได้ หมุนแล้วต้องคำนวณใหม่
      window.addEventListener('resize', refit);

      // นับถอยหลัง 3-2-1 ก่อนเริ่ม
      let n = 3;
      Sound.tick();
      cdId = setInterval(() => {
        n--;
        if (n > 0) { ovBig.textContent = n; Sound.tick(); return; }
        clearInterval(cdId);
        overlay.className = 'overlay';
        Sound.go();
        buzz(120);
        stopTimer = countdownTimer(seconds, (left) => {
          timerEl.textContent = left;
          timerEl.classList.toggle('hurry', left <= 5);
          if (left <= 5 && left > 0) Sound.warn();
        }, () => finish('หมดเวลา!'));
        next();
      }, 1000);

      return () => {
        ended = true;
        stopTimer();
        clearInterval(cdId);
        clearTimeout(flashId);
        clearTimeout(endId);
        Tilt.stop();
        Wake.off();
        window.removeEventListener('resize', refit);
      };
    });
  }

  function renderHeadsupResult(deck, mode, seconds, results) {
    exitFullscreen();
    const score = results.filter((r) => r.ok).length;
    const msg = score >= 12 ? 'โคตรเทพ! 🔥' : score >= 8 ? 'เก่งมาก! 🎉' : score >= 4 ? 'ใช้ได้เลย 👍' : 'รอบหน้าเอาใหม่ 💪';
    show(`
      ${topbar('สรุปผล')}
      <section class="page">
        <div class="result-hero" style="--c:${deck.color}">
          <div class="result-score">${score}</div>
          <div>${msg}</div>
          <small>${deck.emoji} ${esc(deck.name)} · ${timeLabel(seconds)}</small>
        </div>
        <ul class="wordlist">
          ${results.map((r) => `<li class="${r.ok ? 'ok' : 'no'}"><span>${r.ok ? '✓' : '✗'}</span>${esc(r.w.t)}${r.late ? ' <small>(หมดเวลา)</small>' : ''}</li>`).join('') || '<li class="no">ยังไม่ได้ทายสักคำ</li>'}
        </ul>
        <form class="save-row" id="saveForm">
          <input id="who" maxlength="20" placeholder="ชื่อคนเล่นรอบนี้" value="${esc(store.get('lastName', ''))}">
          <button class="btn" type="submit">บันทึกคะแนน</button>
        </form>
        <div id="board"></div>
        <div class="btn-row">
          <button class="btn big primary" id="again">เล่นต่อ (คนต่อไป)</button>
          <button class="btn" id="change">เปลี่ยนหมวด</button>
        </div>
      </section>`, () => {
      bindHome();
      const drawBoard = () => {
        const b = store.get('board', []);
        $('#board').innerHTML = b.length ? `
          <h2 class="lead">🏆 ตารางคะแนนแก๊ง</h2>
          <ol class="board">${b.slice().sort((x, y) => y.score - x.score).slice(0, 10)
            .map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.deck)}</span><em>${Number(r.score) || 0}</em></li>`).join('')}</ol>
          <button class="link" id="clearBoard">ล้างตาราง</button>` : '';
        const c = $('#clearBoard');
        if (c) c.addEventListener('click', () => { if (confirm('ล้างตารางคะแนนทั้งหมด?')) { store.set('board', []); drawBoard(); } });
      };
      drawBoard();
      $('#saveForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('#who').value.trim();
        if (!name) { $('#who').focus(); return; }
        store.set('board', [...store.get('board', []), { name, score, deck: deck.name }]);
        store.set('lastName', name);
        $('#saveForm').innerHTML = '<p class="muted">บันทึกแล้ว ✓</p>';
        drawBoard();
      });
      $('#again').addEventListener('click', () => renderReady(deck, mode));
      $('#change').addEventListener('click', () => renderCategories(mode));
    });
  }

  /* =====================================================================
   * เกมแข่งทีม — คำต้องห้าม (taboo), E-Melody (emelody), ใบ้คนละคำ (oneword) ใช้โครงเดียวกัน
   * ต่างกันแค่การ์ด: taboo = คำ + คำต้องห้าม · emelody = ชื่อเพลง + ศิลปิน (+ ท่อนเนื้อร้อง ถ้ามี)
   *                   oneword = คำจากหมวดที่เลือก
   * โหมดที่มี decks() จะมีตัวเลือกหมวดในหน้าตั้งค่า
   * ===================================================================== */
  const TEAM = {
    taboo: {
      title: '🤐 คำต้องห้าม', color: '#FF5A5F', who: 'คนอธิบาย', watch: 'ทีมอื่นช่วยดูคำต้องห้ามด้วย', foul: 'หลุด! −1',
      howto: ['แบ่งทีม ผลัดกันส่งคนมา <b>อธิบาย</b> ให้ทีมตัวเองทาย',
        'ห้ามพูดคำบนการ์ดและ <b>คำต้องห้ามสีแดง</b> · ทีมอื่นคอยจับผิด',
        'ถูก +1 · หลุดคำต้องห้าม −1 · ข้าม 0'],
    },
    emelody: {
      title: '🎶 E-Melody', color: '#3D7DD8', who: 'คนร้อง', watch: 'อย่าให้คนทายเห็นจอ', foul: 'หลุดเป็นคำ −1',
      deckLabel: 'หมวดเพลง', decks: () => songDecks(true),
      howto: ['แบ่งทีม ผลัดกันส่ง <b>คนร้อง</b> มาดูชื่อเพลงบนจอคนเดียว',
        'ร้องทำนองเพลงนั้นด้วยเสียง <b>“อี”</b> อย่างเดียว (อี๊ อี อี~) ให้ทีมตัวเองทายชื่อเพลง',
        'ทายถูก +1 · เผลอร้องเป็นคำ −1 · ข้าม 0 · ทีมอื่นคอยจับผิด'],
    },
    oneword: {
      title: '🗣️ ใบ้คนละคำ', color: '#2BB673', who: 'ทีมที่ใบ้', watch: 'คนทายห้ามดูจอ', foul: 'ผิดกติกา −1',
      deckLabel: 'หมวดคำ', decks: () => headsupDecks(),
      howto: ['แต่ละตา ทีมส่ง <b>คนทาย 1 คน</b> ห้ามดูจอ · คนที่เหลือในทีมดูคำบนจอ',
        'ผลัดกันใบ้ <b>คนละคำ</b> เรียงตามลำดับ วนไปเรื่อย ๆ จนกว่าคนทายจะตอบถูก',
        'ห้ามพูดคำบนการ์ด ห้ามพูดเกินหนึ่งคำ ห้ามใช้ท่าทาง · ถูก +1 · ผิดกติกา −1 · ข้าม 0'],
    },
  };
  // หมวดที่เลือกไว้ จำแยกต่อโหมด
  let teamCfg = { teams: ['ทีมแดง', 'ทีมน้ำเงิน'], rounds: 3, deck: { emelody: 'song-tpop', oneword: 'animals' } };

  function renderTeamSetup(kind) {
    enterApp();
    const M = TEAM[kind];
    const decks = M.decks ? M.decks() : [];
    if (M.decks && !decks.length) { renderHome(); return; }
    if (M.decks && !decks.some((d) => d.id === teamCfg.deck[kind])) teamCfg.deck[kind] = decks[0].id;
    const draw = () => show(`
      ${topbar(M.title)}
      <section class="page">
        <ol class="howto">${M.howto.map((h) => `<li>${h}</li>`).join('')}</ol>
        ${M.decks ? `
          <p class="lead">${M.deckLabel}</p>
          <div class="seg wrap" id="deckSeg">
            ${decks.map((d) => `<button data-id="${esc(d.id)}" class="${d.id === teamCfg.deck[kind] ? 'on' : ''}">${d.emoji} ${esc(d.name)}</button>`).join('')}
          </div>` : ''}
        ${kind === 'emelody' ? `
          <p class="muted small">อยากให้ท่อนเนื้อเพลงขึ้นบนจอด้วย: ไปที่ "หมวดของฉัน" → สร้างหมวดเพลง แล้วใส่บรรทัดละ <b>ชื่อเพลง | ศิลปิน | ท่อนเนื้อร้อง</b></p>` : ''}
        <p class="lead">ทีม</p>
        <div class="teams">
          ${teamCfg.teams.map((t, i) => `
            <div class="team-row">
              <input data-team="${i}" maxlength="16" value="${esc(t)}">
              ${teamCfg.teams.length > 2 ? `<button class="icon-btn" data-del="${i}" aria-label="ลบทีม">✕</button>` : ''}
            </div>`).join('')}
          ${teamCfg.teams.length < 4 ? '<button class="chip" id="addTeam">＋ เพิ่มทีม</button>' : ''}
        </div>
        <p class="lead">จำนวนตาต่อทีม</p>
        <div class="seg" id="roundSeg">
          ${[1, 2, 3, 4, 5].map((r) => `<button data-r="${r}" class="${r === teamCfg.rounds ? 'on' : ''}">${r}</button>`).join('')}
        </div>
        <p class="lead">เวลาต่อตา</p>
        <div class="seg" id="timeSeg">
          ${TIMES.map((s) => `<button data-s="${s}" class="${s === settings.time ? 'on' : ''}">${timeLabel(s)}</button>`).join('')}
        </div>
        <button class="btn big primary" id="go">เริ่มแข่ง!</button>
      </section>`, () => {
      bindHome();
      const syncNames = () => $$('[data-team]').forEach((inp) => {
        teamCfg.teams[inp.dataset.team] = inp.value.trim() || `ทีม ${Number(inp.dataset.team) + 1}`;
      });
      $$('[data-del]').forEach((b) => b.addEventListener('click', () => { syncNames(); teamCfg.teams.splice(Number(b.dataset.del), 1); draw(); }));
      const add = $('#addTeam');
      if (add) add.addEventListener('click', () => { syncNames(); teamCfg.teams.push(`ทีม ${teamCfg.teams.length + 1}`); draw(); });
      $$('#deckSeg button').forEach((b) => b.addEventListener('click', () => { syncNames(); teamCfg.deck[kind] = b.dataset.id; draw(); }));
      $$('#roundSeg button').forEach((b) => b.addEventListener('click', () => { syncNames(); teamCfg.rounds = Number(b.dataset.r); draw(); }));
      $$('#timeSeg button').forEach((b) => b.addEventListener('click', () => {
        syncNames(); settings.time = Number(b.dataset.s); saveSettings(); draw();
      }));
      $('#go').addEventListener('click', () => {
        syncNames();
        Sound.unlock();
        const deck = M.decks ? decks.find((d) => d.id === teamCfg.deck[kind]) : null;
        const src = kind === 'taboo'
          ? { id: 'taboo', cards: D.taboo, key: (c) => c.w }
          : { id: kind + ':' + deck.id, cards: deck.words.map(norm), key: (c) => c.t };
        teamIntro({
          kind,
          src,
          deckName: deck ? `${deck.emoji} ${deck.name}` : '',
          teams: teamCfg.teams.map((name) => ({ name, score: 0 })),
          rounds: teamCfg.rounds,
          seconds: settings.time,
          turn: 0, // ตาที่เท่าไรแล้ว (นับรวมทุกทีม)
          cards: drawCards(src.id, src.cards, src.key),
          pos: 0,
        });
      });
    });
    draw();
  }

  function teamIntro(game) {
    const M = TEAM[game.kind];
    const team = game.teams[game.turn % game.teams.length];
    const round = Math.floor(game.turn / game.teams.length) + 1;
    show(`
      ${topbar(M.title)}
      <section class="page center">
        <p class="muted">ตาที่ ${round} / ${game.rounds}${game.deckName ? ` · ${esc(game.deckName)}` : ''}</p>
        <h2 class="big-title">ตาของ<br><span>${esc(team.name)}</span></h2>
        <p>ส่งมือถือให้ <b>${M.who}</b> · ${M.watch}</p>
        ${scoreTable(game)}
        <button class="btn big primary" id="go">พร้อมแล้ว เริ่ม!</button>
      </section>`, () => {
      bindHome();
      $('#go').addEventListener('click', () => { Sound.unlock(); teamPlay(game); });
    });
  }

  const scoreTable = (game) => `
    <ol class="board">${game.teams.map((t) => `<li><b>${esc(t.name)}</b><span></span><em>${t.score}</em></li>`).join('')}</ol>`;

  function teamPlay(game) {
    const M = TEAM[game.kind];
    const { src } = game;
    const team = game.teams[game.turn % game.teams.length];
    const log = [];
    let stopTimer = () => {}, ended = false, endId = 0;
    show(`
      <section class="play ${game.kind}">
        <div class="play-top">
          <button class="icon-btn light" id="quit" aria-label="ออก">✕</button>
          <div class="timer" id="timer">${game.seconds}</div>
          <div class="score">${esc(team.name)} <b id="score">0</b></div>
        </div>
        <div class="taboo-card">
          <div class="word-box"><div class="word" id="word"></div></div>
          ${{
            taboo: '<div class="no-label">ห้ามพูด</div><ul class="no-list" id="noList"></ul>',
            emelody: '<div class="artist" id="artist"></div><div class="lyric hidden" id="lyric"></div><div class="em-rule">ร้องด้วยเสียง “อี” เท่านั้น 🎶</div>',
            oneword: `<div class="artist">${esc(game.deckName)}</div><div class="ow-rule">ผลัดกันใบ้คนละคำ 🗣️ ห้ามพูดคำนี้</div>`,
          }[game.kind]}
        </div>
        <div class="play-actions three">
          <button class="act pass" id="skip">ข้าม</button>
          <button class="act bad" id="foul">${M.foul}</button>
          <button class="act ok" id="ok">ถูก +1</button>
        </div>
        <div class="overlay" id="overlay"><div class="ov-big">หมดเวลา!</div><div class="ov-text" id="ovText"></div></div>
      </section>`, () => {
      const wordEl = $('#word'), scoreEl = $('#score'), timerEl = $('#timer');
      let turnScore = 0;
      const showCard = () => {
        if (game.pos >= game.cards.length) { game.cards = drawCards(src.id, src.cards, src.key); game.pos = 0; }
        const c = game.cards[game.pos];
        markUsed(src.id, src.key(c));
        wordEl.textContent = src.key(c);
        if (game.kind === 'taboo') {
          $('#noList').innerHTML = c.no.map((n) => `<li>${esc(n)}</li>`).join('');
        } else if (game.kind === 'emelody') {
          $('#artist').textContent = c.a ? `🎤 ${c.a}` : '';
          $('#lyric').textContent = c.l || '';
          $('#lyric').classList.toggle('hidden', !c.l);
        }
        fitText(wordEl);
      };
      const act = (kind) => {
        if (ended) return;
        const c = game.cards[game.pos++];
        turnScore += kind === 'ok' ? 1 : kind === 'foul' ? -1 : 0;
        log.push({ w: src.key(c), kind });
        scoreEl.textContent = turnScore;
        if (kind === 'ok') { Sound.correct(); buzz(40); } else if (kind === 'foul') { Sound.pass(); buzz([60, 40, 60]); } else { Sound.tick(); }
        showCard();
      };
      const finish = () => {
        if (ended) return;
        ended = true;
        stopTimer();
        team.score += turnScore;
        game.pos++; // การ์ดที่ค้างบนจอ ทีมอื่นเห็นแล้ว ห้ามส่งต่อ
        Sound.end();
        buzz(400);
        $('#overlay').classList.add('show');
        $('#ovText').textContent = `${team.name} ได้ ${turnScore} คะแนนตานี้`;
        endId = setTimeout(() => teamTurnResult(game, team, turnScore, log), 1600);
      };
      $('#ok').addEventListener('click', () => act('ok'));
      $('#foul').addEventListener('click', () => act('foul'));
      $('#skip').addEventListener('click', () => act('skip'));
      $('#quit').addEventListener('click', () => { if (confirm('ออกจากเกม? คะแนนจะหายหมด')) goHome(); });
      showCard();
      Wake.on();
      const refit = () => fitText(wordEl);
      window.addEventListener('resize', refit);
      Sound.go();
      stopTimer = countdownTimer(game.seconds, (left) => {
        timerEl.textContent = left;
        timerEl.classList.toggle('hurry', left <= 5);
        if (left <= 5 && left > 0) Sound.warn();
      }, finish);
      return () => { ended = true; stopTimer(); clearTimeout(endId); Wake.off(); window.removeEventListener('resize', refit); };
    });
  }

  function teamTurnResult(game, team, turnScore, log) {
    const M = TEAM[game.kind];
    game.turn++;
    const done = game.turn >= game.rounds * game.teams.length;
    const icon = { ok: '✓', foul: '✗', skip: '–' };
    show(`
      ${topbar(M.title)}
      <section class="page">
        <div class="result-hero" style="--c:${M.color}">
          <div class="result-score">${turnScore > 0 ? '+' : ''}${turnScore}</div>
          <div>${esc(team.name)}</div>
        </div>
        <ul class="wordlist">
          ${log.map((r) => `<li class="${r.kind === 'ok' ? 'ok' : r.kind === 'foul' ? 'no' : 'skip'}"><span>${icon[r.kind]}</span>${esc(r.w)}</li>`).join('') || '<li class="skip">ไม่ได้สักข้อ</li>'}
        </ul>
        ${scoreTable(game)}
        <button class="btn big primary" id="next">${done ? 'ดูผลรวม 🏆' : 'ตาต่อไป'}</button>
      </section>`, () => {
      bindHome();
      $('#next').addEventListener('click', () => (done ? teamFinal(game) : teamIntro(game)));
    });
  }

  function teamFinal(game) {
    const sorted = game.teams.slice().sort((a, b) => b.score - a.score);
    const top = sorted[0].score;
    const winners = sorted.filter((t) => t.score === top);
    show(`
      ${topbar('🏆 ผลการแข่ง')}
      <section class="page center">
        <div class="trophy">🏆</div>
        <h2 class="big-title">${winners.length > 1 ? 'เสมอกัน!' : 'ผู้ชนะ'}<br><span>${winners.map((t) => esc(t.name)).join(' & ')}</span></h2>
        <ol class="board">${sorted.map((t) => `<li><b>${esc(t.name)}</b><span></span><em>${t.score}</em></li>`).join('')}</ol>
        <div class="btn-row">
          <button class="btn big primary" id="again">แข่งใหม่</button>
          <button class="btn" data-home>หน้าแรก</button>
        </div>
      </section>`, () => {
      bindHome();
      Sound.end();
      $('#again').addEventListener('click', () => renderTeamSetup(game.kind));
    });
  }

  /* =====================================================================
   * SPY — ส่งมือถือวนดูบทบาท แล้วคุยกันหาตัวสปาย
   * ===================================================================== */
  let spyCfg = { players: 5, spies: 1, deck: 'spy-places', minutes: 5 };
  const spyDecks = () => [
    { id: 'spy-places', name: 'สถานที่', emoji: '📍', words: D.spyPlaces },
    ...D.headsup.filter((d) => d.id !== 'actions' && d.id !== 'life'),
    ...customDecks.filter((c) => c.kind === 'word').map((c) => ({ ...c, emoji: '✏️' })),
  ];
  const maxSpies = (n) => Math.max(1, Math.floor((n - 1) / 2));

  function renderSpySetup() {
    enterApp();
    const decks = spyDecks();
    if (!decks.some((d) => d.id === spyCfg.deck)) spyCfg.deck = 'spy-places';
    spyCfg.spies = Math.min(spyCfg.spies, maxSpies(spyCfg.players));
    const stepper = (id, val, label) => `
      <div class="stepper">
        <span>${label}</span>
        <button class="icon-btn" data-step="${id}" data-d="-1" aria-label="ลด">−</button>
        <b>${val}</b>
        <button class="icon-btn" data-step="${id}" data-d="1" aria-label="เพิ่ม">＋</button>
      </div>`;
    show(`
      ${topbar('🕵️ SPY')}
      <section class="page">
        <ol class="howto">
          <li>ส่งมือถือวนกัน แต่ละคนแอบดูบทบาทของตัวเอง</li>
          <li>ทุกคนได้ <b>คำลับเดียวกัน</b> ยกเว้น <b>สปาย</b> ที่รู้แค่หมวด</li>
          <li>ผลัดกันถามตอบเกี่ยวกับคำลับ แบบไม่ให้สปายรู้คำ แล้วโหวตจับสปาย · สปายชนะถ้ารอด หรือเดาคำลับถูก</li>
        </ol>
        ${stepper('players', spyCfg.players, 'ผู้เล่น')}
        ${stepper('spies', spyCfg.spies, 'สปาย')}
        <p class="lead">หมวดคำลับ</p>
        <div class="seg wrap" id="deckSeg">
          ${decks.map((d) => `<button data-id="${esc(d.id)}" class="${d.id === spyCfg.deck ? 'on' : ''}">${d.emoji} ${esc(d.name)}</button>`).join('')}
        </div>
        <p class="lead">เวลาคุยกัน</p>
        <div class="seg" id="minSeg">
          ${[3, 5, 8, 10].map((m) => `<button data-m="${m}" class="${m === spyCfg.minutes ? 'on' : ''}">${m} นาที</button>`).join('')}
        </div>
        <button class="btn big primary" id="go">แจกบทบาท</button>
      </section>`, () => {
      bindHome();
      $$('[data-step]').forEach((b) => b.addEventListener('click', () => {
        const d = Number(b.dataset.d);
        if (b.dataset.step === 'players') spyCfg.players = Math.min(12, Math.max(3, spyCfg.players + d));
        else spyCfg.spies = Math.min(maxSpies(spyCfg.players), Math.max(1, spyCfg.spies + d));
        renderSpySetup();
      }));
      $$('#deckSeg button').forEach((b) => b.addEventListener('click', () => { spyCfg.deck = b.dataset.id; renderSpySetup(); }));
      $$('#minSeg button').forEach((b) => b.addEventListener('click', () => { spyCfg.minutes = Number(b.dataset.m); renderSpySetup(); }));
      $('#go').addEventListener('click', () => {
        Sound.unlock();
        const deck = decks.find((d) => d.id === spyCfg.deck);
        const word = norm(pick(drawCards('spy:' + deck.id, deck.words.map(norm), (w) => w.t))).t;
        markUsed('spy:' + deck.id, word);
        const spies = shuffle([...Array(spyCfg.players).keys()]).slice(0, spyCfg.spies);
        spyReveal({ deck, word, spies, n: spyCfg.players, minutes: spyCfg.minutes }, 0);
      });
    });
  }

  function spyReveal(g, i) {
    if (i >= g.n) { spyDiscuss(g); return; }
    const isSpy = g.spies.includes(i);
    show(`
      ${topbar('🕵️ แจกบทบาท')}
      <section class="page center">
        <p class="muted">คนที่ ${i + 1} / ${g.n}</p>
        <h2 class="big-title">ส่งมือถือให้<br><span>ผู้เล่นคนที่ ${i + 1}</span></h2>
        <div class="role-card" id="card">
          <div class="role-hidden">แตะเพื่อดูบทบาท<br><small>อย่าให้คนอื่นเห็นนะ 🤫</small></div>
          <div class="role-shown">
            ${isSpy
              ? `<div class="role-emoji">🕵️</div><b>คุณคือสปาย!</b><p>หมวด: ${g.deck.emoji} ${esc(g.deck.name)}<br>ฟังเพื่อนให้ดี แล้วเนียนไปกับเขา</p>`
              : `<div class="role-emoji">${g.deck.emoji}</div><small>คำลับคือ</small><b>${esc(g.word)}</b><p>จับสปายให้ได้ แต่อย่าใบ้ชัดเกินไป</p>`}
          </div>
        </div>
        <button class="btn big primary hidden" id="next">${i + 1 < g.n ? 'ซ่อน แล้วส่งต่อ' : 'ซ่อน แล้วเริ่มคุยกัน'}</button>
      </section>`, () => {
      bindHome();
      $('#card').addEventListener('click', () => {
        $('#card').classList.add('open');
        $('#next').classList.remove('hidden');
        buzz(30);
      });
      $('#next').addEventListener('click', () => spyReveal(g, i + 1));
    });
  }

  function spyDiscuss(g) {
    let stopTimer = () => {};
    const first = Math.floor(Math.random() * g.n) + 1;
    show(`
      ${topbar('🕵️ SPY')}
      <section class="page center">
        <p class="muted">หมวด ${g.deck.emoji} ${esc(g.deck.name)} · สปาย ${g.spies.length} คน</p>
        <div class="big-timer" id="timer">${mmss(g.minutes * 60)}</div>
        <p>🎯 เริ่มถามคนแรก: <b>ผู้เล่นคนที่ ${first}</b></p>
        <p class="muted small">ถามใครก็ได้หนึ่งคำถาม คนถูกถามตอบแล้วถามคนต่อไป · พร้อมเมื่อไรโหวตกันได้เลย</p>
        <button class="btn big primary" id="reveal">เฉลย!</button>
      </section>`, () => {
      bindHome();
      Wake.on();
      stopTimer = countdownTimer(g.minutes * 60, (left) => {
        $('#timer').textContent = mmss(left);
        $('#timer').classList.toggle('hurry', left <= 10);
        if (left <= 5 && left > 0) Sound.warn();
      }, () => { Sound.end(); buzz(400); $('#timer').textContent = 'หมดเวลา! โหวตเลย'; });
      $('#reveal').addEventListener('click', () => { if (confirm('เฉลยเลยไหม?')) spyAnswer(g); });
      return () => { stopTimer(); Wake.off(); };
    });
  }

  function spyAnswer(g) {
    show(`
      ${topbar('🕵️ เฉลย')}
      <section class="page center">
        <div class="trophy">🕵️</div>
        <h2 class="big-title">สปายคือ<br><span>${g.spies.slice().sort((a, b) => a - b).map((s) => `ผู้เล่นคนที่ ${s + 1}`).join(', ')}</span></h2>
        <p>คำลับคือ</p>
        <div class="secret">${esc(g.word)}</div>
        <div class="btn-row">
          <button class="btn big primary" id="again">เล่นอีกตา</button>
          <button class="btn" id="setup">ตั้งค่าใหม่</button>
        </div>
      </section>`, () => {
      bindHome();
      Sound.end();
      $('#again').addEventListener('click', () => {
        const word = norm(pick(drawCards('spy:' + g.deck.id, g.deck.words.map(norm), (w) => w.t))).t;
        markUsed('spy:' + g.deck.id, word);
        spyReveal({ ...g, word, spies: shuffle([...Array(g.n).keys()]).slice(0, g.spies.length) }, 0);
      });
      $('#setup').addEventListener('click', renderSpySetup);
    });
  }

  /* =====================================================================
   * หมุนวงล้อ — ใส่ข้อความเองทุกช่อง กำหนดจำนวนช่องได้ 2–24 · เลือกได้ว่าช่องที่ถูกเลือกจะอยู่ต่อหรือถูกลบออก
   * จำวงล้อ / ช่องที่ถูกลบ / โหมดลบ ไว้ใน localStorage
   * ===================================================================== */
  const WHEEL_COLORS = ['#FF5A5F', '#F28C28', '#E0A100', '#2BB673', '#14A3A3', '#3D7DD8', '#8E5CD9', '#E8467C'];
  const WHEEL_MIN = 2, WHEEL_MAX = 24, WHEEL_MS = 4600;
  const DEFAULT_WHEEL = ['ดื่ม 1 จิบ', 'รอดตัว 😇', 'ร้องเพลง 1 ท่อน', 'เลือกคนดื่ม', 'หมดแก้ว!', 'เล่าความลับ'];
  const loadWheel = () => {
    const w = store.get('wheel', null);
    return Array.isArray(w) && w.length >= 1 && w.length <= WHEEL_MAX
      ? w.map((x) => (typeof x === 'string' ? x.slice(0, 30) : ''))
      : DEFAULT_WHEEL.slice();
  };
  /** ช่องที่ถูกหมุนได้แล้วลบออก (โหมดลบช่อง) เรียงตามลำดับที่ถูกเลือก */
  const loadRemoved = () => {
    const r = store.get('wheelRemoved', []);
    return Array.isArray(r) ? r.filter((x) => typeof x === 'string').map((x) => x.slice(0, 30)).slice(0, WHEEL_MAX) : [];
  };
  const wheelLabel = (items, i) => items[i].trim() || `ช่อง ${i + 1}`;
  // ช่องสุดท้ายห้ามสีเดียวกับช่องแรก (ติดกันบนวงล้อ)
  const wheelColor = (n, i) => WHEEL_COLORS[n % WHEEL_COLORS.length === 1 && i === n - 1 && n > 1 ? 2 : i % WHEEL_COLORS.length];
  /** ตัดตามตัวอักษรที่มองเห็น (ไม่ตัดสระ/วรรณยุกต์ไทยหลุดจากพยัญชนะ) */
  const graphemes = (s) => (window.Intl && Intl.Segmenter
    ? [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)].map((x) => x.segment)
    : [...s]);
  const wheelSVG = (items) => {
    const n = items.length, a = 360 / n, R = 98;
    const pt = (deg) => {
      const t = ((deg - 90) * Math.PI) / 180;
      return `${(100 + R * Math.cos(t)).toFixed(2)} ${(100 + R * Math.sin(t)).toFixed(2)}`;
    };
    const fs = n <= 6 ? 10 : n <= 10 ? 8 : n <= 16 ? 6.5 : 5.2;
    const maxCh = n <= 8 ? 12 : n <= 14 ? 10 : 8;
    return `<svg viewBox="0 0 200 200" class="wheel-svg" aria-hidden="true">${items.map((_, i) => {
      const g = graphemes(wheelLabel(items, i));
      const label = g.length > maxCh ? `${g.slice(0, maxCh).join('')}…` : g.join('');
      const shape = n === 1 // เหลือช่องเดียว: arc จากจุดเดิมกลับจุดเดิมวาดไม่ขึ้น ใช้วงกลมเต็มแทน
        ? `<circle cx="100" cy="100" r="${R}" fill="${wheelColor(n, i)}"/>`
        : `<path d="M100 100 L${pt(i * a)} A${R} ${R} 0 0 1 ${pt((i + 1) * a)} Z" fill="${wheelColor(n, i)}" stroke="#fff" stroke-width="1"/>`;
      return shape
        + `<text transform="rotate(${i * a + a / 2} 100 100) translate(100 ${100 - R * 0.6}) rotate(-90)" text-anchor="middle" dominant-baseline="central" font-size="${fs}">${esc(label)}</text>`;
    }).join('')}<circle cx="100" cy="100" r="11" fill="#fff"/></svg>`;
  };

  function renderWheel() {
    enterApp();
    const items = loadWheel();
    const removed = loadRemoved().slice(0, WHEEL_MAX - items.length); // กันข้อมูลในเครื่องไม่ตรงกันจนรวมเกิน 24
    let removeMode = store.get('wheelRemoveMode', false) === true;
    let rot = 0, spinning = false, doneId = 0;
    let pending = null; // งานตัดช่องที่ประกาศผลแล้วแต่ยังรอ 1.3 วิ — ออกจากหน้าก่อนก็ต้องตัดให้เสร็จ
    const save = () => { store.set('wheel', items); store.set('wheelRemoved', removed); };
    show(`
      ${topbar('🎡 หมุนวงล้อ')}
      <section class="page">
        <div class="wheel-wrap">
          <div class="wheel-pointer"></div>
          <div class="wheel-rot" id="wheelRot">${wheelSVG(items)}</div>
        </div>
        <div class="wheel-result" id="wheelResult">แตะวงล้อหรือปุ่มด้านล่างเพื่อหมุน</div>
        <button class="btn big primary" id="spin">หมุนวงล้อ! 🎡</button>
        <label class="toggle">
          <span><b>ลบช่องที่ถูกเลือกออกจากวงล้อ</b><small>เปิด = หมุนได้แล้วตัดออก ไม่ซ้ำ (จับลำดับ / จับฉลาก) · ปิด = วงล้อคงเดิม</small></span>
          <input type="checkbox" id="rmToggle" ${removeMode ? 'checked' : ''}>
          <i></i>
        </label>
        <div id="removedBox"></div>
        <div class="stepper">
          <span>จำนวนช่อง</span>
          <button class="icon-btn" data-d="-1" aria-label="ลดช่อง">−</button>
          <b id="cnt">${items.length}</b>
          <button class="icon-btn" data-d="1" aria-label="เพิ่มช่อง">＋</button>
        </div>
        <p class="lead">ข้อความแต่ละช่อง</p>
        <div class="wheel-items" id="wheelItems"></div>
        <button class="link" id="resetWheel">คืนค่าเริ่มต้น</button>
      </section>`, () => {
      bindHome();
      const rotEl = $('#wheelRot'), res = $('#wheelResult'), spinBtn = $('#spin');
      const redraw = () => { rotEl.innerHTML = wheelSVG(items); };
      const clearResult = () => { res.classList.remove('pop'); res.textContent = 'แตะวงล้อหรือปุ่มด้านล่างเพื่อหมุน'; };
      const updateSpinBtn = () => {
        const can = items.length >= 2;
        spinBtn.disabled = spinning || !can;
        spinBtn.textContent = can ? 'หมุนวงล้อ! 🎡' : `เหลือช่องสุดท้าย: ${wheelLabel(items, 0)}`;
      };
      const drawItems = () => {
        $('#cnt').textContent = items.length;
        $('#wheelItems').innerHTML = items.map((t, i) => `
          <label class="wheel-item"><i style="background:${wheelColor(items.length, i)}"></i>
            <input data-i="${i}" maxlength="30" value="${esc(t)}" placeholder="ช่อง ${i + 1}"></label>`).join('');
        $$('#wheelItems input').forEach((inp) => inp.addEventListener('input', () => {
          items[Number(inp.dataset.i)] = inp.value;
          save();
          redraw();
          updateSpinBtn();
        }));
      };
      const refresh = () => { save(); redraw(); drawItems(); drawRemoved(); updateSpinBtn(); };
      const drawRemoved = () => {
        $('#removedBox').innerHTML = removed.length ? `
          <p class="lead">ถูกเลือกไปแล้ว (${removed.length})</p>
          <ol class="picked">${removed.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
          <button class="btn" id="restore">↩︎ คืนช่องที่ถูกลบกลับเข้าวงล้อ</button>` : '';
        const r = $('#restore');
        if (r) r.addEventListener('click', () => {
          if (spinning) return;
          items.push(...removed.splice(0)); // ต่อท้ายตามลำดับที่ถูกเลือก
          items.length = Math.min(items.length, WHEEL_MAX);
          clearResult();
          refresh();
        });
      };
      const resize = (n) => {
        if (spinning) return;
        // เพดานรวมช่องที่ถูกลบไว้ด้วย จะได้คืนกลับได้ครบไม่เกิน WHEEL_MAX
        n = Math.min(WHEEL_MAX - removed.length, Math.max(Math.min(WHEEL_MIN, items.length), n));
        if (n === items.length) return;
        while (items.length < n) items.push('');
        items.length = n;
        clearResult(); // ช่องใต้ลูกศรเปลี่ยนแล้ว ผลรอบก่อนไม่ตรง
        refresh();
      };
      const spin = () => {
        if (spinning || items.length < 2) return;
        const rm = removeMode; // ใช้ค่าสวิตช์ ณ ตอนกดหมุน
        Sound.unlock();
        spinning = true;
        updateSpinBtn();
        res.classList.remove('pop');
        res.textContent = 'กำลังหมุน…';
        const n = items.length, a = 360 / n;
        const win = Math.floor(Math.random() * n);
        const center = win * a + a / 2 + (Math.random() - 0.5) * a * 0.7; // ไม่ให้หยุดตรงเส้นแบ่งช่อง
        const target = (((360 - center) % 360) + 360) % 360; // องศาที่ทำให้ช่อง win มาอยู่ใต้ลูกศรด้านบน
        const cur = ((rot % 360) + 360) % 360;
        rot += 360 * 6 + ((target - cur + 360) % 360);
        rotEl.style.transform = `rotate(${rot}deg)`;
        buzz(30);
        doneId = setTimeout(() => {
          const label = wheelLabel(items, win);
          res.textContent = label;
          res.classList.add('pop');
          Sound.correct();
          buzz([40, 60, 40]);
          if (!rm) { spinning = false; updateSpinBtn(); return; }
          pending = () => {
            pending = null;
            removed.push(label);
            items.splice(win, 1);
            save();
          };
          // โชว์ผลบนวงล้อสักครู่ก่อนตัดช่องนั้นออก
          doneId = setTimeout(() => {
            pending();
            spinning = false;
            refresh();
          }, 1300);
        }, WHEEL_MS);
      };
      drawItems();
      drawRemoved();
      updateSpinBtn();
      spinBtn.addEventListener('click', spin);
      rotEl.addEventListener('click', spin);
      $('#rmToggle').addEventListener('change', (e) => {
        removeMode = e.target.checked;
        store.set('wheelRemoveMode', removeMode);
      });
      $$('[data-d]').forEach((b) => b.addEventListener('click', () => resize(items.length + Number(b.dataset.d))));
      $('#resetWheel').addEventListener('click', () => {
        if (spinning) return;
        items.length = 0;
        items.push(...DEFAULT_WHEEL);
        removed.length = 0;
        clearResult();
        refresh();
      });
      return () => { clearTimeout(doneId); if (pending) pending(); };
    });
  }

  /* =====================================================================
   * เศรษฐีวงเหล้า — ทอยเต๋า 2 ลูกเดินรอบกระดานสี่เหลี่ยม (แบบเกมเศรษฐี) ตกช่องไหนทำตามช่องนั้น
   * กระดาน: คลาสสิก 32 ช่อง (D.drinkClassic) · สายจิบ 24 ช่อง (D.drinkBoard) · กำหนดเอง (บรรทัดละช่อง)
   * วางช่องตามขอบสี่เหลี่ยมเป็น % ของกระดาน (START มุมล่างซ้าย เดินไปทางขวา) จึงรองรับกี่ช่องก็ได้
   * กฎเหล็ก: ทอยได้เบิ้ล (หน้าเหมือนกัน) ทอยต่อ · เบิ้ล 3 ครั้งติด ไม่ได้เดิน พัก 1 ตา
   * ===================================================================== */
  const PLAYER_COLORS = ['#FF5A5F', '#3D7DD8', '#2BB673', '#E0A100', '#8E5CD9', '#14A3A3', '#E8467C', '#F28C28', '#3B2314', '#6C5B7B'];
  const CELL_COLORS = { r: '#E53935', y: '#FDD835', g: '#2E7D32', p: '#D81B7A', v: '#5E2A84', n: '#1F3B73', k: '#2B2B2B' };
  const CELL_CYCLE = ['r', 'y', 'g', 'n', 'p', 'v'];
  const CUSTOM_EMOJI = ['🍺', '🥂', '🎲', '😈', '🎤', '💃', '🤫', '🍻', '🫵', '😇'];
  const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  // มุมหมุนลูกเต๋า [rotateX, rotateY] ที่ทำให้หน้านั้นหันออกมา (ตรงข้ามกับตำแหน่ง .f1–.f6 ใน CSS)
  const FACE_ROT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  const SHAKE_MS = 400, TOSS_MS = 1100; // ต้องตรงกับ animation .die3.toss และ transition ของ .cube
  const loadedPlayers = store.get('drinkPlayers', null);
  const drinkCfg = {
    board: 'classic',
    players: Array.isArray(loadedPlayers) && loadedPlayers.length >= 2 && loadedPlayers.length <= 10
      && loadedPlayers.every((p) => typeof p === 'string')
      ? loadedPlayers.map((p) => p.slice(0, 16)) : ['ผู้เล่น 1', 'ผู้เล่น 2', 'ผู้เล่น 3'],
  };

  /** แบ่งช่องที่ไม่ใช่มุมไปลงขอบ [ล่าง, ขวา, บน, ซ้าย] ให้ขอบบน/ล่างยาวกว่านิดหน่อยแบบกระดานจริง */
  const splitSides = (n) => {
    const m = n - 4, h = Math.max(1, Math.round((m * 2) / 7)), v = m - 2 * h;
    return [h, Math.ceil(v / 2), h, Math.floor(v / 2)];
  };
  /** ตำแหน่งช่อง (% ของกระดาน) เรียงตามทางเดิน: มุมล่างซ้าย → ขวา → ขึ้น → ซ้าย → ลง · C = ขนาดมุม */
  const perimeter = ([b, r, t, l], C) => {
    const M = 100 - 2 * C, out = [];
    const put = (x, y, w, h, corner) => out.push({ x, y, w, h, corner });
    put(0, 100 - C, C, C, true);
    for (let k = 0; k < b; k++) put(C + (k * M) / b, 100 - C, M / b, C);
    put(100 - C, 100 - C, C, C, true);
    for (let k = 0; k < r; k++) put(100 - C, 100 - C - ((k + 1) * M) / r, C, M / r);
    put(100 - C, 0, C, C, true);
    for (let k = 0; k < t; k++) put(100 - C - ((k + 1) * M) / t, 0, M / t, C);
    put(0, 0, C, C, true);
    for (let k = 0; k < l; k++) put(0, C + (k * M) / l, C, M / l);
    return out;
  };
  const dieHTML = (i) => `<div class="die3" id="die${i}"><div class="tilt"><div class="cube">${[1, 2, 3, 4, 5, 6].map((f) => `
    <div class="face f${f}">${PIPS[f].map((p) => `<i style="grid-area:${Math.ceil(p / 3)}/${((p - 1) % 3) + 1}"></i>`).join('')}</div>`).join('')}
    </div></div></div>`;

  function renderDrinkSetup() {
    enterApp();
    const list = (sq) => `<details class="board-list"><summary>ดูทุกช่อง (${sq.length} ช่อง)</summary>
      <ol start="0">${sq.map((q) => `<li>${q.e} ${esc(q.t)}</li>`).join('')}</ol></details>`;
    const draw = () => show(`
      ${topbar('🎲 เศรษฐีวงเหล้า')}
      <section class="page">
        <ol class="howto">
          <li>ผลัดกันทอยเต๋า 2 ลูก เดินหมากรอบกระดานตามแต้มรวม</li>
          <li>ตกช่องไหน <b>ทำตามช่องนั้น</b> · ช่อง 🍀 เสี่ยงดวง สุ่มการ์ดให้</li>
          <li><b>กฎเหล็ก</b> ทอยได้เบิ้ล (หน้าเหมือนกัน) ทอยต่อ · เบิ้ล 3 ครั้งติด พัก 1 ตา</li>
          <li>ไม่เมาห้ามเลิก 😆 เลิกก่อนจ่ายค่าเหล้า · พอแล้วกด ✕ เพื่อจบเกม</li>
        </ol>
        <p class="muted small">🍹 ดื่มแต่พอดี ใช้น้ำเปล่าหรือน้ำหวานแทนได้ · ดื่มแล้วไม่ขับ</p>
        <p class="lead">กระดาน</p>
        <div class="seg" id="boardSeg">
          <button data-b="classic" class="${drinkCfg.board === 'classic' ? 'on' : ''}">🥃 คลาสสิก</button>
          <button data-b="sip" class="${drinkCfg.board === 'sip' ? 'on' : ''}">🍺 สายจิบ</button>
          <button data-b="custom" class="${drinkCfg.board === 'custom' ? 'on' : ''}">✏️ กำหนดเอง</button>
        </div>
        ${drinkCfg.board === 'classic' ? list(D.drinkClassic.squares) : drinkCfg.board === 'sip' ? list(D.drinkBoard) : `
          <textarea id="customBoard" rows="8" placeholder="หนึ่งบรรทัด = หนึ่งช่อง (7–40 ช่อง)&#10;เช่น ดื่ม 1 จิบ&#10;คนทางซ้ายดื่ม&#10;ร้องเพลง 1 ท่อน">${esc(store.get('drinkCustom', ''))}</textarea>
          <p class="muted small">ช่อง “START” แอปใส่ให้เอง · ช่องเรียงตามลำดับบรรทัด</p>`}
        <p class="lead">ผู้เล่น (2–10 คน)</p>
        <div class="teams">
          ${drinkCfg.players.map((p, i) => `
            <div class="team-row"><i class="dot" style="background:${PLAYER_COLORS[i]}"></i>
              <input data-p="${i}" maxlength="16" value="${esc(p)}">
              ${drinkCfg.players.length > 2 ? `<button class="icon-btn" data-del="${i}" aria-label="ลบผู้เล่น">✕</button>` : ''}
            </div>`).join('')}
          ${drinkCfg.players.length < 10 ? '<button class="chip" id="addP">＋ เพิ่มผู้เล่น</button>' : ''}
        </div>
        <p class="error" id="err"></p>
        <button class="btn big primary" id="go">เริ่มเกม!</button>
      </section>`, () => {
      bindHome();
      const sync = () => {
        $$('[data-p]').forEach((inp) => {
          drinkCfg.players[inp.dataset.p] = inp.value.trim() || `ผู้เล่น ${Number(inp.dataset.p) + 1}`;
        });
        const ta = $('#customBoard');
        if (ta) store.set('drinkCustom', ta.value);
      };
      $$('#boardSeg button').forEach((b) => b.addEventListener('click', () => { sync(); drinkCfg.board = b.dataset.b; draw(); }));
      $$('[data-del]').forEach((b) => b.addEventListener('click', () => { sync(); drinkCfg.players.splice(Number(b.dataset.del), 1); draw(); }));
      const add = $('#addP');
      if (add) add.addEventListener('click', () => { sync(); drinkCfg.players.push(`ผู้เล่น ${drinkCfg.players.length + 1}`); draw(); });
      $('#go').addEventListener('click', () => {
        sync();
        let squares, sides = null;
        if (drinkCfg.board === 'classic') {
          ({ squares, sides } = D.drinkClassic);
        } else if (drinkCfg.board === 'sip') {
          squares = D.drinkBoard;
        } else {
          const lines = store.get('drinkCustom', '').split('\n').map((x) => x.trim()).filter(Boolean);
          const long = lines.find((l) => graphemes(l).length > 80);
          if (lines.length < 7 || lines.length > 40) { $('#err').textContent = `กระดานกำหนดเองต้องมี 7–40 ช่อง (ตอนนี้ ${lines.length})`; return; }
          if (long) { $('#err').textContent = `ช่องนี้ยาวเกิน 80 ตัวอักษร: ${long.slice(0, 20)}…`; return; }
          squares = [{ e: '🏁', s: 'START', t: 'จุดเริ่ม · รอดตัว' }, ...lines.map((t, i) => ({ e: CUSTOM_EMOJI[i % CUSTOM_EMOJI.length], t }))];
        }
        // ขั้นต่ำ 7 บรรทัด (+START = 8) ให้ทุกขอบมีช่องอย่างน้อย 1 ช่อง · กระดานที่ไม่ได้กำหนดสีไว้ ไล่สีให้เอง (START สีเข้มเสมอ)
        squares = squares.map((q, i) => ({ ...q, c: q.c || (i === 0 ? 'k' : CELL_CYCLE[(i - 1) % CELL_CYCLE.length]) }));
        store.set('drinkPlayers', drinkCfg.players);
        Sound.unlock();
        playDrink({
          squares,
          sides: sides || splitSides(squares.length),
          bonus: drinkCfg.board === 'sip' ? D.drinkStartBonus : '',
          players: drinkCfg.players.map((name, i) => ({ name, color: PLAYER_COLORS[i], pos: 0, skip: 0 })),
          turn: 0,
          dbl: 0, // จำนวนครั้งที่ทอยเบิ้ลติดกันของคนที่กำลังเล่น
          lastDbl: false,
          again: false,
          pending: null, // ช่องที่ต้องเดินต่อหลังปิดการ์ด: 'fwd' | 'home'
        });
      });
    });
    draw();
  }

  function playDrink(g) {
    const N = g.squares.length;
    const pos = perimeter(g.sides, 16);
    const cur = () => g.players[g.turn];
    const rot = [{ x: 0, y: 0, z: -8 }, { x: 0, y: 0, z: 10 }];
    let busy = false;
    const timers = [];
    const later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };
    show(`
      <header class="topbar">
        <button class="icon-btn" id="quit" aria-label="จบเกม">✕</button>
        <h1>🎲 เศรษฐีวงเหล้า</h1>
        <span class="icon-btn ghost"></span>
      </header>
      <section class="drink">
        <div class="mboard" id="board" style="--C:16%">
          ${g.squares.map((q, i) => {
            const p = pos[i];
            return `<div class="cell${p.corner ? ' corner' : ''}${q.c === 'y' ? ' lt' : ''}" data-sq="${i}"
              style="left:${p.x}%;top:${p.y}%;width:${p.w}%;height:${p.h}%;--bg:${CELL_COLORS[q.c]}">
              <span class="ce">${q.e}</span><span class="cl">${esc(q.s || q.t)}</span><div class="toks"></div></div>`;
          }).join('')}
          <div class="mb-center">
            <div class="mb-brand">phigusz</div>
            <div class="mb-sub">เกมเศรษฐี · วงเหล้า</div>
            <div class="whose" id="whose"></div>
            <div class="tray" id="tray" role="button" aria-label="ทอยเต๋า">${dieHTML(0)}${dieHTML(1)}</div>
            <button class="btn primary mb-roll" id="roll">ทอยเต๋า 🎲</button>
            <div class="note" id="note"></div>
          </div>
        </div>
        <div class="drink-players" id="plist"></div>
        <div class="sq-card hidden" id="card">
          <div class="sq-card-in">
            <div class="sq-emoji" id="cE"></div>
            <div class="sq-who" id="cW"></div>
            <div class="sq-text" id="cT"></div>
            <div class="sq-bonus hidden" id="cB"></div>
            <button class="btn big primary" id="next">ตาต่อไป</button>
          </div>
        </div>
      </section>`, () => {
      const board = $('#board');
      const dice = [$('#die0'), $('#die1')];
      const cubes = dice.map((d) => $('.cube', d));
      const setCube = (i) => { const r = rot[i]; cubes[i].style.transform = `rotateZ(${r.z}deg) rotateX(${r.x}deg) rotateY(${r.y}deg)`; };
      /** หมุนต่อจากมุมเดิมอีก 2–3 รอบแล้วไปจบที่หน้า v · rotateZ (ซ้ายสุด) = บิดบนโต๊ะ ไม่เปลี่ยนหน้าที่หงาย */
      const spin = (i, v) => {
        const r = rot[i], [tx, ty] = FACE_ROT[v];
        r.x = tx + 360 * (Math.ceil(r.x / 360) + 2 + (Math.random() < 0.5 ? 1 : 0));
        r.y = ty + 360 * (Math.ceil(r.y / 360) + 1 + (Math.random() < 0.5 ? 1 : 0));
        r.z = 360 * (Math.round(r.z / 360) + 1) + (Math.random() * 40 - 20);
        setCube(i);
      };
      [5, 3].forEach((v, i) => { [rot[i].x, rot[i].y] = FACE_ROT[v]; setCube(i); });

      const drawTokens = () => {
        $$('.toks', board).forEach((t) => { t.innerHTML = ''; });
        g.players.forEach((p, i) => {
          board.querySelector(`[data-sq="${p.pos}"] .toks`)
            .insertAdjacentHTML('beforeend', `<i class="tok${i === g.turn ? ' me' : ''}" style="background:${p.color}"></i>`);
        });
        const here = cur().pos;
        $$('.cell', board).forEach((el) => el.classList.toggle('here', Number(el.dataset.sq) === here));
      };
      const drawPlayers = () => {
        $('#plist').innerHTML = g.players.map((p, i) => `<span class="pchip${i === g.turn ? ' on' : ''}" style="--c:${p.color}">${esc(p.name)}${p.skip ? ` 😴${p.skip}` : ''}</span>`).join('');
        $('#whose').innerHTML = `ตาของ <b style="color:${cur().color}">${esc(cur().name)}</b>`;
      };
      const showCard = (e, who, text, extras, btn) => {
        $('#cE').textContent = e;
        $('#cW').textContent = who;
        $('#cT').textContent = text;
        $('#cB').innerHTML = extras.map(esc).join('<br>');
        $('#cB').classList.toggle('hidden', !extras.length);
        $('#next').textContent = btn;
        $('#card').classList.remove('hidden');
      };
      const land = (passed) => {
        const p = cur(), q = g.squares[p.pos];
        const extras = [];
        if (passed && g.bonus) extras.push(g.bonus);
        if (q.skip) p.skip += q.skip;
        g.pending = q.fwd ? 'fwd' : q.home && p.pos !== 0 ? 'home' : null;
        g.again = !g.pending && !p.skip && (!!q.again || g.lastDbl);
        if (g.again && g.lastDbl && !q.again) extras.push('เบิ้ล! ได้ทอยอีกครั้ง 🎲');
        if (g.lastDbl && p.skip) extras.push('ทอยได้เบิ้ล แต่ต้องพักก่อน 😴');
        const btn = g.pending === 'fwd' ? `เดินต่อ ${q.fwd} ช่อง ▶` : g.pending === 'home' ? 'กลับจุดเริ่ม ▶'
          : g.again ? 'ทอยอีกครั้ง 🎲' : 'ตาต่อไป';
        if (q.chance) showCard('🍀', `${p.name} · เสี่ยงดวง`, pick(D.drinkChance), extras, btn);
        else showCard(q.e, p.name, q.t, extras, btn);
        Sound.correct();
        buzz(60);
      };
      const move = (steps, done) => {
        const p = cur();
        let left = steps, passed = false;
        const step = () => {
          p.pos = (p.pos + 1) % N;
          if (p.pos === 0) passed = true;
          Sound.step();
          drawTokens();
          if (--left > 0) later(step, 200); else later(() => done(passed), 350);
        };
        step();
      };
      const rolled = (v) => {
        const p = cur(), dbl = v[0] === v[1];
        g.dbl = dbl ? g.dbl + 1 : 0;
        g.lastDbl = dbl;
        $('#note').textContent = `${v[0]} + ${v[1]} = ${v[0] + v[1]}${dbl ? ' · เบิ้ล!' : ''}`;
        if (g.dbl >= 3) {
          g.dbl = 0;
          p.skip += 1;
          g.again = false;
          g.pending = null;
          later(() => { showCard('🎲🎲🎲', p.name, 'เบิ้ล 3 ครั้งติด! ไม่ได้เดิน พัก 1 ตา', [], 'ตาต่อไป'); Sound.pass(); buzz([60, 40, 60]); }, 400);
          return;
        }
        later(() => move(v[0] + v[1], land), 450);
      };
      const roll = () => {
        if (busy) return;
        busy = true;
        timers.length = 0; // timer ของตาก่อนทำงานจบหมดแล้ว (busy กันไว้)
        Sound.unlock();
        $('#roll').disabled = true;
        $('#note').textContent = '';
        const v = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
        Sound.dice(SHAKE_MS / 1000, TOSS_MS / 1000);
        buzz(30);
        dice.forEach((d) => { d.classList.remove('toss'); d.classList.add('shake'); });
        later(() => {
          dice.forEach((d, i) => {
            d.classList.remove('shake');
            void d.offsetWidth; // รีสตาร์ท animation toss
            d.classList.add('toss');
            spin(i, v[i]);
          });
          later(() => rolled(v), TOSS_MS + 100);
        }, SHAKE_MS);
      };
      const endTurn = () => {
        const rested = [];
        if (!g.again) {
          g.dbl = 0;
          for (let guard = 0; guard < 200; guard++) {
            g.turn = (g.turn + 1) % g.players.length;
            const p = g.players[g.turn];
            if (p.skip > 0) { p.skip--; if (!rested.includes(p.name)) rested.push(p.name); continue; }
            break;
          }
        }
        $('#note').textContent = rested.length ? `😴 ${rested.join(', ')} พักตานี้` : g.again ? 'ทอยอีกครั้ง!' : '';
        $('#roll').disabled = false;
        busy = false;
        drawTokens();
        drawPlayers();
      };
      const next = () => {
        $('#card').classList.add('hidden');
        const p = cur(), q = g.squares[p.pos];
        if (g.pending === 'fwd') { g.pending = null; later(() => move(q.fwd, land), 250); return; }
        if (g.pending === 'home') {
          g.pending = null;
          later(() => { p.pos = 0; Sound.step(); drawTokens(); later(() => land(false), 350); }, 250);
          return;
        }
        endTurn();
      };
      $('#roll').addEventListener('click', roll);
      $('#tray').addEventListener('click', () => { if (!$('#roll').disabled) roll(); });
      $('#next').addEventListener('click', next);
      $('#quit').addEventListener('click', () => { if (confirm('จบเกมนี้?')) goHome(); });
      drawTokens();
      drawPlayers();
      Wake.on();
      return () => { timers.forEach(clearTimeout); Wake.off(); };
    });
  }

  /* =====================================================================
   * แข่งกดรัว — วางมือถือกลางวง แบ่งจอเป็นโซนสีละคน กดโซนตัวเองให้ได้มากที่สุดในเวลาที่กำหนด
   * ตัดสิน: กดได้มากครั้งสุด (ความถี่) ชนะ · เท่ากัน → คนที่กดถึงจำนวนนั้นก่อน (ความเร็ว) ชนะ
   * ใช้ pointerdown ไม่ใช่ click: นับหลายนิ้วพร้อมกันได้ และไม่มีดีเลย์ของ click บนมือถือ
   * ข้อความในแต่ละโซนหมุนหันเข้าหาขอบจอฝั่งที่คนนั้นนั่ง
   * ===================================================================== */
  const TAP_COLORS = [
    { name: 'แดง', c: '#FF5A5F' }, { name: 'น้ำเงิน', c: '#3D7DD8' }, { name: 'เขียว', c: '#2BB673' },
    { name: 'เหลือง', c: '#E0A100' }, { name: 'ม่วง', c: '#8E5CD9' }, { name: 'ชมพู', c: '#E8467C' },
  ];
  const TAP_TIMES = [5, 10, 15, 20, 30];
  const loadedTap = store.get('tapCfg', {}) || {};
  const tapCfg = {
    players: Number.isInteger(loadedTap.players) && loadedTap.players >= 2 && loadedTap.players <= TAP_COLORS.length ? loadedTap.players : 2,
    seconds: TAP_TIMES.includes(loadedTap.seconds) ? loadedTap.seconds : 10,
  };
  const lastTap = (p) => (p.taps.length ? p.taps[p.taps.length - 1] : Infinity);
  const tapRank = (players) => players.slice().sort((a, b) => b.taps.length - a.taps.length || lastTap(a) - lastTap(b));
  /** จำนวนครั้งที่กดได้มากสุดในช่วง 1 วินาทีใดก็ได้ */
  const bestBurst = (t) => {
    let best = 0;
    for (let i = 0, j = 0; i < t.length; i++) {
      while (t[i] - t[j] >= 1000) j++;
      best = Math.max(best, i - j + 1);
    }
    return best;
  };

  function renderTapSetup() {
    enterApp();
    const save = () => store.set('tapCfg', tapCfg);
    show(`
      ${topbar('👆 แข่งกดรัว')}
      <section class="page">
        <ol class="howto">
          <li>วางมือถือไว้กลางวง จอจะแบ่งเป็น <b>โซนสีละคน</b> ตามจำนวนผู้เล่น</li>
          <li>นับ 3-2-1 พอขึ้น <b>“ไป!”</b> กดโซนสีตัวเองรัว ๆ จนหมดเวลา · กดก่อนสัญญาณไม่นับ</li>
          <li>กดได้ <b>มากครั้งที่สุด</b> ชนะ · ถ้าเท่ากัน คนที่ <b>กดถึงจำนวนนั้นก่อน</b> ชนะ · สีที่ชนะจะขึ้นกลางจอ</li>
        </ol>
        <div class="stepper">
          <span>ผู้เล่น</span>
          <button class="icon-btn" data-d="-1" aria-label="ลดผู้เล่น">−</button>
          <b>${tapCfg.players}</b>
          <button class="icon-btn" data-d="1" aria-label="เพิ่มผู้เล่น">＋</button>
        </div>
        <div class="tap-colors">${TAP_COLORS.slice(0, tapCfg.players).map((p) => `<span class="pchip on" style="--c:${p.c}">สี${p.name}</span>`).join('')}</div>
        <p class="lead">เวลาต่อรอบ</p>
        <div class="seg" id="timeSeg">
          ${TAP_TIMES.map((s) => `<button data-s="${s}" class="${s === tapCfg.seconds ? 'on' : ''}">${s} วิ</button>`).join('')}
        </div>
        <button class="btn big primary" id="go">เริ่มแข่ง!</button>
      </section>`, () => {
      bindHome();
      $$('[data-d]').forEach((b) => b.addEventListener('click', () => {
        tapCfg.players = Math.min(TAP_COLORS.length, Math.max(2, tapCfg.players + Number(b.dataset.d)));
        save();
        renderTapSetup();
      }));
      $$('#timeSeg button').forEach((b) => b.addEventListener('click', () => {
        tapCfg.seconds = Number(b.dataset.s);
        save();
        $$('#timeSeg button').forEach((x) => x.classList.toggle('on', x === b));
      }));
      $('#go').addEventListener('click', () => {
        Sound.unlock();
        enterFullscreen('natural'); // วางราบบนโต๊ะแล้วจอชอบหมุนเอง ล็อกไว้ (Android)
        playTap(tapCfg.players, tapCfg.seconds);
      });
    });
  }

  function playTap(n, seconds) {
    enterApp();
    const players = TAP_COLORS.slice(0, n).map((p) => ({ ...p, taps: [] }));
    let live = false, endAt = 0, stopTimer = () => {};
    const timers = [];
    const later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };
    show(`
      <section class="tap" id="tap">
        ${players.map((p, i) => `
          <div class="tz" data-z="${i}" style="--c:${p.c}">
            <div class="tz-in">
              <div class="tz-name">สี${p.name}</div>
              <div class="tz-count">0</div>
              <div class="tz-sub">รอสัญญาณ…</div>
            </div>
          </div>`).join('')}
        <div class="tap-hub" id="hub">
          <div class="hub-disc" id="disc">
            <small id="hubTop"></small><b id="hubBig">3</b><small id="hubSmall">เตรียมนิ้ว!</small>
            <div class="hub-actions hidden" id="hubAct">
              <button class="icon-btn" id="again" aria-label="อีกรอบ" title="อีกรอบ">🔄</button>
              <button class="icon-btn" id="setup" aria-label="ตั้งค่า" title="ตั้งค่า">⚙️</button>
              <button class="icon-btn" data-home aria-label="หน้าแรก" title="หน้าแรก">🏠</button>
            </div>
          </div>
        </div>
      </section>`, () => {
      bindHome();
      const root = $('#tap'), zones = $$('.tz', root);
      const countEls = zones.map((z) => $('.tz-count', z)), subEls = zones.map((z) => $('.tz-sub', z));
      const hub = $('#hub'), disc = $('#disc'), hubTop = $('#hubTop'), hubBig = $('#hubBig'), hubSmall = $('#hubSmall');

      // แนวตั้ง: 2 คน = บน/ล่าง · 3+ คน = 2 คอลัมน์ · แนวนอน: 2 คน = ซ้าย/ขวา · 3+ คน = 2 แถว
      // คนสุดท้าย (จำนวนคี่) กินช่องที่เหลือของแถวล่าง
      const layout = () => {
        const W = root.clientWidth, H = root.clientHeight, land = W > H;
        const cols = n === 2 ? (land ? 2 : 1) : (land ? Math.ceil(n / 2) : 2);
        const rows = Math.ceil(n / cols);
        const zw = W / cols, zh = H / rows;
        root.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        root.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
        const fs = Math.min(140, Math.min(zw, zh) * 0.3);
        root.style.setProperty('--fs', `${fs}px`);
        let room = Infinity; // ระยะจากกลางจอถึงขอบข้อความที่ใกล้สุด
        zones.forEach((z, i) => {
          const r = Math.floor(i / cols), c = i % cols;
          z.style.gridColumn = i === n - 1 ? `${c + 1} / -1` : '';
          let rot = 0;
          if (rows === 1 || (rows % 2 && r === (rows - 1) / 2)) rot = c === 0 ? 90 : -90; // นั่งข้างซ้าย/ขวาของเครื่อง
          else if (r < rows / 2) rot = 180; // ครึ่งบน = นั่งฝั่งตรงข้าม
          z.style.setProperty('--rot', `${rot}deg`);
          // ดันข้อความไปทางขอบฝั่งคนกด ไม่ให้วงกลมกลางจอบังตอนประกาศผล
          const push = (rot % 180 ? zw : zh) * 0.18;
          z.style.setProperty('--push', `${push}px`);
          const rad = (rot * Math.PI) / 180;
          const x0 = c * zw, x1 = i === n - 1 ? W : x0 + zw;
          const px = (x0 + x1) / 2 - Math.sin(rad) * push, py = r * zh + zh / 2 + Math.cos(rad) * push;
          room = Math.min(room, Math.hypot(px - W / 2, py - H / 2) - fs * 0.95); // fs×0.95 ≈ ครึ่งความสูงข้อความ (ชื่อ+ตัวเลข+2 บรรทัดผล)
        });
        // วงกลมผู้ชนะใหญ่สุดเท่าที่ไม่บังผลของใคร (แต่ไม่เล็กกว่า 150px จะได้ยังอ่านออก)
        root.style.setProperty('--disc', `${Math.max(150, Math.min(300, Math.min(W, H) * 0.64, room * 2 - 12))}px`);
      };

      const markLeader = () => {
        const top = tapRank(players)[0];
        zones.forEach((z, i) => z.classList.toggle('leader', players[i] === top && top.taps.length > 0));
      };
      /** วงน้ำกระเพื่อมตรงจุดที่นิ้วแตะ · ตัดวงเก่าทิ้งถ้ารัวจนค้างเกิน 12 วง กัน DOM บวม */
      const ripple = (z, e) => {
        const box = z.getBoundingClientRect();
        const el = document.createElement('span');
        el.className = 'ripple';
        el.style.left = `${e.clientX - box.left}px`;
        el.style.top = `${e.clientY - box.top}px`;
        el.addEventListener('animationend', (ev) => { if (!ev.pseudoElement) el.remove(); });
        z.appendChild(el);
        const old = z.getElementsByClassName('ripple');
        if (old.length > 12) old[0].remove();
      };
      zones.forEach((z, i) => z.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const now = performance.now();
        if (!endAt || (live && now <= endAt)) ripple(z, e); // จบรอบแล้ว (รวมเสี้ยววิก่อน timer ปิด) ไม่กระเพื่อม
        if (!live) {
          if (!endAt) subEls[i].textContent = 'ใจเย็น! รอ “ไป!”';
          return;
        }
        if (now > endAt) return; // timer เช็คทุก 100ms ห้ามนับครั้งที่เลยเวลาจริง
        const p = players[i];
        p.taps.push(now);
        countEls[i].textContent = p.taps.length;
        if (countEls[i].animate) countEls[i].animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 110 });
        markLeader();
      }));
      // กัน iOS ซูม/เลื่อนจอ/เมนูกดค้าง ระหว่างกดรัว (ยกเว้นปุ่มตอนจบเกม)
      const noTouch = (e) => { if (!e.target.closest('button')) e.preventDefault(); };
      root.addEventListener('touchstart', noTouch, { passive: false });
      root.addEventListener('contextmenu', (e) => e.preventDefault());

      const reveal = () => {
        const ranked = tapRank(players);
        const w = ranked[0];
        const nobody = w.taps.length === 0;
        zones.forEach((z, i) => {
          const p = players[i];
          z.classList.remove('leader');
          z.classList.add(p === w && !nobody ? 'win' : 'lose');
          if (!nobody) subEls[i].innerHTML = `อันดับ ${ranked.indexOf(p) + 1}<br>${(p.taps.length / seconds).toFixed(1)} ครั้ง/วิ · เร็วสุด ${bestBurst(p.taps)}/วิ`;
        });
        if (nobody) {
          hubTop.textContent = '';
          hubBig.textContent = '😴';
          hubSmall.textContent = 'ไม่มีใครกดเลย';
        } else {
          const tie = ranked[1] && ranked[1].taps.length === w.taps.length;
          disc.style.background = w.c;
          hubTop.textContent = '🏆 ผู้ชนะ';
          hubBig.textContent = `สี${w.name}`;
          hubSmall.textContent = tie ? `${w.taps.length} ครั้ง เท่ากัน แต่กดถึงก่อน!` : `${w.taps.length} ครั้ง`;
        }
        hub.classList.add('done');
        Sound.correct();
        buzz([60, 60, 120]);
        // นิ้วยังรัวอยู่ตอนจบ — หน่วงปุ่มไว้ก่อน กันกด "อีกรอบ" โดยไม่ตั้งใจ
        later(() => $('#hubAct').classList.remove('hidden'), 1200);
      };
      const finish = () => {
        live = false;
        Sound.end();
        buzz(300);
        hubTop.textContent = '';
        hubBig.textContent = '⏱';
        hubSmall.textContent = 'หมดเวลา!';
        later(reveal, 900);
      };

      // นับถอยหลัง 3-2-1 แล้วเริ่ม
      let k = 3;
      Sound.tick();
      const countdown = () => {
        if (--k > 0) { hubBig.textContent = k; Sound.tick(); later(countdown, 1000); return; }
        live = true;
        endAt = performance.now() + seconds * 1000;
        subEls.forEach((s) => { s.textContent = ''; });
        Sound.go();
        buzz(120);
        stopTimer = countdownTimer(seconds, (left) => {
          hubBig.textContent = left;
          hubSmall.textContent = left === seconds ? 'ไป! กดเลย!' : 'วินาที';
          if (left <= 3 && left > 0 && left < seconds) Sound.warn();
        }, finish);
      };
      later(countdown, 1000);

      $('#again').addEventListener('click', () => playTap(n, seconds));
      $('#setup').addEventListener('click', () => { exitFullscreen(); renderTapSetup(); });
      layout();
      Wake.on();
      window.addEventListener('resize', layout);
      return () => {
        live = false;
        stopTimer();
        timers.forEach(clearTimeout);
        Wake.off();
        window.removeEventListener('resize', layout);
      };
    });
  }

  /* =====================================================================
   * King — แจกไพ่คนละใบ ไม่ว่ากี่คนจะมี K ใบเดียวเสมอ คนได้ K = King (ผู้ชนะ) มีสิทธิ์ออกคำสั่ง
   * แจกเสร็จ กดปุ่มเปิดไพ่ King (หรือแตะไพ่ K) · ไม่กดภายใน 3 วิ เปิดเอง
   * ใบอื่นคว่ำไว้ แตะถึงจะเปิด (King สั่งเป็นเลขไพ่โดยไม่รู้ว่าใครถือ)
   * ไพ่ใบอื่นไม่ซ้ำหน้ากัน (A–Q มี 12 หน้า) ถ้าคนเยอะกว่านั้นค่อยซ้ำหน้าแต่คนละดอก
   * ===================================================================== */
  const SUITS = ['♠', '♥', '♦', '♣'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q'];
  const KING_MIN = 2, KING_MAX = 20, KING_AUTO = 3;
  const loadedKing = store.get('kingNames', null);
  const kingCfg = {
    names: Array.isArray(loadedKing) && loadedKing.length >= KING_MIN && loadedKing.length <= KING_MAX
      && loadedKing.every((x) => typeof x === 'string')
      ? loadedKing.map((x) => x.slice(0, 16))
      : Array.from({ length: 5 }, (_, i) => `ผู้เล่น ${i + 1}`),
  };
  const dealKing = (n) => {
    const deck = shuffle(RANKS.flatMap((r) => SUITS.map((s) => ({ r, s }))));
    const seen = new Set(), unique = [], dup = [];
    deck.forEach((c) => { if (seen.has(c.r)) dup.push(c); else { seen.add(c.r); unique.push(c); } });
    const cards = [...unique, ...dup].slice(0, n - 1);
    const king = Math.floor(Math.random() * n);
    cards.splice(king, 0, { r: 'K', s: pick(SUITS), king: true });
    return { king, cards };
  };

  function renderKingSetup() {
    enterApp();
    const { names } = kingCfg;
    show(`
      ${topbar('👑 King')}
      <section class="page">
        <ol class="howto">
          <li>แจกไพ่ให้ทุกคน คนละใบ · ไม่ว่าเล่นกี่คน จะมี <b>ไพ่ K แค่ใบเดียว</b> เสมอ</li>
          <li>แจกเสร็จ กด <b>เปิดไพ่ King</b> หรือรอ ${KING_AUTO} วิ ไพ่ K จะเปิดเอง · ไพ่ของคนอื่นคว่ำไว้ <b>แตะถึงจะเปิด</b></li>
          <li>King ออกคำสั่ง 1 ข้อ เช่น “เลข 3 กับเลข 7 ร้องเพลงคู่” แล้วค่อยเปิดไพ่ดูว่าใครโดน</li>
        </ol>
        <p class="lead">ผู้เล่น (${KING_MIN}–${KING_MAX} คน)</p>
        <div class="teams">
          ${names.map((p, i) => `
            <div class="team-row">
              <input data-p="${i}" maxlength="16" value="${esc(p)}" aria-label="ชื่อผู้เล่นคนที่ ${i + 1}">
              ${names.length > KING_MIN ? `<button class="icon-btn" data-del="${i}" aria-label="ลบผู้เล่น">✕</button>` : ''}
            </div>`).join('')}
          ${names.length < KING_MAX ? '<button class="chip" id="addP">＋ เพิ่มผู้เล่น</button>' : ''}
        </div>
        <button class="btn big primary" id="go">แจกไพ่! 🃏</button>
      </section>`, () => {
      bindHome();
      const sync = () => {
        $$('[data-p]').forEach((inp) => { names[inp.dataset.p] = inp.value.trim() || `ผู้เล่น ${Number(inp.dataset.p) + 1}`; });
        store.set('kingNames', names);
      };
      $$('[data-del]').forEach((b) => b.addEventListener('click', () => { sync(); names.splice(Number(b.dataset.del), 1); store.set('kingNames', names); renderKingSetup(); }));
      const add = $('#addP');
      if (add) add.addEventListener('click', () => { sync(); names.push(`ผู้เล่น ${names.length + 1}`); store.set('kingNames', names); renderKingSetup(); });
      $$('[data-p]').forEach((inp) => inp.addEventListener('change', sync)); // พิมพ์แล้วกดกลับเลย ชื่อก็ยังอยู่
      $('#go').addEventListener('click', () => { sync(); Sound.unlock(); playKing(names.slice()); });
    });
  }

  function playKing(names) {
    enterApp();
    const { king, cards } = dealKing(names.length);
    let revealed = false, stopAuto = () => {};
    show(`
      ${topbar('👑 King')}
      <section class="page center">
        <button class="btn big primary king-reveal" id="reveal">👑 เปิดไพ่ King <small id="autoLeft"></small></button>
        <div class="king-banner" id="banner">
          <small>King รอบนี้คือ</small>
          <b>${esc(names[king])}</b>
          <span>มีสิทธิ์ออกคำสั่ง 1 ข้อ 👑</span>
        </div>
        <div class="kgrid">
          ${cards.map((c, i) => `
            <button class="kcard${c.king ? ' king' : ''}" data-i="${i}" aria-label="ไพ่ของ ${esc(names[i])}">
              <div class="kc-inner">
                <div class="kc-face kc-back">?</div>
                <div class="kc-face kc-front${c.s === '♥' || c.s === '♦' ? ' red' : ''}">
                  <i>${c.r}${c.s}</i><b>${c.r}</b><span class="kc-suit">${c.king ? '👑' : c.s}</span>
                </div>
              </div>
              <span class="kc-who">${esc(names[i])}</span>
            </button>`).join('')}
        </div>
        <div class="btn-row">
          <button class="btn big primary" id="redeal">แจกใหม่ 🔄</button>
          <button class="btn" id="openAll">เปิดทุกใบ</button>
        </div>
        <button class="link" id="setup">แก้ชื่อ / จำนวนผู้เล่น</button>
      </section>`, () => {
      bindHome();
      const all = $$('.kcard');
      const syncOpenAll = () => { $('#openAll').disabled = all.every((c) => c.classList.contains('open')); };
      const flip = (el) => {
        if (el.classList.contains('open')) return;
        const c = cards[el.dataset.i];
        el.classList.add('open');
        el.setAttribute('aria-label', `ไพ่ของ ${names[el.dataset.i]}: ${c.r}${c.s}`);
        syncOpenAll();
      };
      const revealKing = () => {
        if (revealed) return;
        revealed = true;
        stopAuto();
        flip(all[king]);
        $('#reveal').classList.add('hidden');
        $('#banner').classList.add('show');
        Sound.correct();
        buzz([60, 40, 120]);
      };
      all.forEach((el, i) => el.addEventListener('click', () => {
        if (i === king) { revealKing(); return; } // แตะไพ่ K ก่อนหมดเวลา = เปิดเลย
        if (el.classList.contains('open')) return;
        flip(el);
        Sound.tick();
        buzz(30);
      }));
      $('#reveal').addEventListener('click', revealKing);
      // ไม่มีใครกดภายใน KING_AUTO วิ → เปิดไพ่ K เอง
      stopAuto = countdownTimer(KING_AUTO, (left) => { $('#autoLeft').textContent = `(เปิดเองใน ${left})`; }, revealKing);
      $('#openAll').addEventListener('click', () => { revealKing(); all.forEach(flip); Sound.tick(); });
      $('#redeal').addEventListener('click', () => playKing(names));
      $('#setup').addEventListener('click', renderKingSetup);
      return () => stopAuto();
    });
  }

  /* =====================================================================
   * Werewolf — มีผู้ดำเนินเกม (Mod) 1 คนถือมือถือ ไม่นับเป็นผู้เล่น
   * แจกบทแบบส่งมือถือวน → คืน (หมาป่า → ผู้หยั่งรู้ → แม่มด) → เช้าประกาศคนตาย → คุย → โหวต → วนจนมีฝ่ายชนะ
   * คืนเดียว = จบหลังโหวตครั้งแรก (โหวตโดนหมาป่า = ชาวบ้านชนะ) · หลายคืน = เล่นจนหมาป่าหมด หรือหมาป่า ≥ ฝั่งชาวบ้าน
   * ===================================================================== */
  const WW_MIN = 4, WW_MAX = 16;
  const WW_ROLES = {
    wolf: {
      emoji: '🐺', name: 'มนุษย์หมาป่า', team: 'wolf',
      night: 'ทุกคืน ลืมตาพร้อมหมาป่าตัวอื่น แล้วชี้เลือกเหยื่อร่วมกัน 1 คน',
      day: 'แกล้งเป็นชาวบ้าน ช่วยคนอื่น “หา” หมาป่า และพยายามโยนความผิดให้คนบริสุทธิ์',
      tip: 'อย่าปกป้องเพื่อนหมาป่าออกนอกหน้า ทุกคนจะจับได้',
    },
    seer: {
      emoji: '🔮', name: 'ผู้หยั่งรู้', team: 'village',
      night: 'ทุกคืน ชี้ 1 คน ผู้ดำเนินเกมจะบอกว่าคนนั้น “เป็นหมาป่า” หรือ “ไม่ใช่”',
      day: 'ใช้ข้อมูลที่รู้ นำเพื่อนไปโหวตหมาป่า',
      tip: 'ถ้าเปิดตัวเร็วไป หมาป่าจะเล็งกัดคุณคืนถัดไป รอจังหวะดี ๆ',
    },
    witch: {
      emoji: '🧪', name: 'แม่มด', team: 'village',
      night: 'รู้ว่าคืนนี้ใครถูกหมาป่ากัด มียา 2 ขวด ใช้ได้อย่างละ 1 ครั้งตลอดเกม: 💚 ยาชุบชีวิต ช่วยคนที่ถูกกัด · ☠️ ยาพิษ กำจัดใครก็ได้ 1 คน',
      day: 'เป็นชาวบ้านคนหนึ่ง ช่วยกันหาหมาป่า',
      tip: 'เก็บยาพิษไว้ใช้ตอนมั่นใจว่าใครเป็นหมาป่า',
    },
    guard: {
      emoji: '🛡️', name: 'บอดี้การ์ด', team: 'village',
      night: 'ทุกคืน ชี้ 1 คนที่จะคุ้มกัน ถ้าหมาป่ากัดคนนั้น เขาจะรอด · คุ้มกันตัวเองได้ แต่ห้ามคุ้มกันคนเดิม 2 คืนติดกัน (กันยาพิษแม่มดไม่ได้)',
      day: 'เป็นชาวบ้านคนหนึ่ง สังเกตว่าใครน่าจะเป็นบทสำคัญที่หมาป่าอยากกัด',
      tip: 'ถ้าเดาได้ว่าใครเป็นผู้หยั่งรู้ คุ้มกันคนนั้นไว้ หมาป่าจะกัดพลาด',
    },
    villager: {
      emoji: '🧑‍🌾', name: 'ชาวบ้าน', team: 'village',
      night: 'ไม่มีพลังพิเศษ หลับตาตลอดคืน',
      day: 'ฟังคำพูด จับพิรุธ แล้วโหวตกำจัดคนที่น่าสงสัย',
      tip: 'สังเกตคนที่พูดวกวน หรือรีบโยนความผิดให้คนอื่น',
    },
  };
  const WW_ORDER = ['wolf', 'seer', 'witch', 'guard', 'villager'];
  const WW_GUARD_MIN = 6; // คนน้อยกว่านี้ มีบอดี้การ์ดแล้วหมาป่ากัดใครไม่ค่อยตาย เกมยืด
  const wwTeamName = (t) => (t === 'wolf' ? '🐺 ฝ่ายหมาป่า' : '🏡 ฝ่ายชาวบ้าน');
  const wwWinText = (mode, team) => (team === 'wolf'
    ? (mode === 'one' ? 'ชนะถ้าตอนโหวตไม่มีหมาป่าถูกกำจัดเลย' : 'ชนะเมื่อหมาป่าเหลือเท่ากับหรือมากกว่าฝั่งชาวบ้าน')
    : (mode === 'one' ? 'ชนะถ้าโหวตกำจัดหมาป่าได้อย่างน้อย 1 ตัว' : 'ชนะเมื่อกำจัดหมาป่าได้ครบทุกตัว'));
  const wwMaxWolves = (n) => Math.max(1, Math.floor((n - 1) / 3));
  const wwDefWolves = (n) => Math.min(wwMaxWolves(n), n <= 6 ? 1 : n <= 10 ? 2 : n <= 14 ? 3 : 4);
  const wwRecMode = (n) => (n <= 6 ? 'one' : 'multi'); // คนน้อยเล่นหลายคืนจะจบไวและเงียบเกิน · คนเยอะคืนเดียวหาไม่ทัน
  /** หลายคืน: ทุกรอบตายราว 2 คน (กลางคืน 1 + โหวต 1) → หมาป่าชนะช้าสุดเมื่อชาวบ้านลดเหลือเท่าหมาป่า */
  const wwMaxNights = (n, w) => Math.max(1, Math.ceil((n - 2 * w) / 2));
  const loadedWW = store.get('wwCfg', null) || {};
  const wwCfg = {
    names: Array.isArray(loadedWW.names) && loadedWW.names.length >= WW_MIN && loadedWW.names.length <= WW_MAX
      && loadedWW.names.every((x) => typeof x === 'string')
      ? loadedWW.names.map((x) => x.slice(0, 16))
      : Array.from({ length: 6 }, (_, i) => `ผู้เล่น ${i + 1}`),
    mode: loadedWW.mode === 'one' || loadedWW.mode === 'multi' ? loadedWW.mode : null,
    wolves: Number.isInteger(loadedWW.wolves) ? loadedWW.wolves : null,
    seer: loadedWW.seer !== false,
    witch: loadedWW.witch !== false,
    guard: typeof loadedWW.guard === 'boolean' ? loadedWW.guard : null,
    minutes: [2, 3, 5, 8].includes(loadedWW.minutes) ? loadedWW.minutes : 3,
  };
  const saveWW = () => store.set('wwCfg', wwCfg);
  const wwFix = () => { // ค่าที่ไม่ได้เลือกเอง (null) = ตามที่แนะนำสำหรับจำนวนคนตอนนี้
    const n = wwCfg.names.length;
    if (!wwCfg.mode) wwCfg.mode = wwRecMode(n);
    wwCfg.wolves = Math.min(wwMaxWolves(n), Math.max(1, wwCfg.wolves || wwDefWolves(n)));
    if (wwCfg.guard == null) wwCfg.guard = n >= WW_GUARD_MIN;
  };
  const wwDeck = () => {
    const n = wwCfg.names.length;
    const deck = Array(wwCfg.wolves).fill('wolf');
    if (wwCfg.seer) deck.push('seer');
    if (wwCfg.witch) deck.push('witch');
    if (wwCfg.guard) deck.push('guard');
    while (deck.length < n) deck.push('villager');
    return deck;
  };
  const wwCount = (roles) => WW_ORDER.filter((r) => roles.includes(r))
    .map((r) => `<span class="ww-tag ${WW_ROLES[r].team}">${WW_ROLES[r].emoji} ${WW_ROLES[r].name} × ${roles.filter((x) => x === r).length}</span>`).join('');

  /* ---------- อ่านออกเสียงบทของ Mod (ถ้าเครื่องมีเสียงภาษาไทย) ---------- */
  const canSpeak = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  // เลือกเสียงไทยไว้ก่อน เอาเสียงในเครื่องก่อนเสียงจากเน็ต (บาง Android โหลดรายชื่อเสียงช้า ต้องรอ voiceschanged)
  let thVoice = null;
  const pickThVoice = () => {
    const th = speechSynthesis.getVoices().filter((v) => /^th/i.test(v.lang));
    thVoice = th.find((v) => v.localService) || th[0] || null;
  };
  // ใช้ property ไม่ใช้ addEventListener — Safari เก่าไม่ใช่ EventTarget จะ throw ตอนบูตแอป
  if (canSpeak) { pickThVoice(); speechSynthesis.onvoiceschanged = pickThVoice; }
  const speak = (text) => {
    if (!canSpeak) return;
    // cancel() แล้ว speak() ทันทีทำให้บาง Android ทิ้งประโยคใหม่หรือพูดช้า → cancel เฉพาะตอนมีเสียงค้าง
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/<[^>]+>/g, '').replace(/…/g, ' '));
    u.lang = 'th-TH';
    if (thVoice) u.voice = thVoice;
    u.rate = 0.9;
    speechSynthesis.speak(u);
  };
  const hush = () => { if (canSpeak) speechSynthesis.cancel(); };
  /** กล่องบทพูดของ Mod · close = บทปิดท้ายขั้นนี้ */
  const sayBox = (text, cls = '') => `
    <div class="ww-say ${cls}">
      <small>${cls === 'close' ? '✅ เสร็จแล้ว พูดว่า' : '📢 อ่านออกเสียง'}</small>
      <div>${text}</div>
      ${canSpeak ? `<button class="icon-btn ww-speak" data-say="${esc(text)}" aria-label="ให้มือถืออ่านให้">🔊</button>` : ''}
    </div>`;

  /* ---------- หน้าต่างลอย: คู่มือบทบาท / บทพูดทั้งหมด / บทบาททุกคน ---------- */
  const wwModal = (title, body) => {
    const el = document.createElement('div');
    el.className = 'sq-card ww-modal';
    el.innerHTML = `<div class="sq-card-in" role="dialog" aria-label="${esc(title)}">
      <div class="ww-modal-head"><b>${title}</b><button class="icon-btn" data-x aria-label="ปิด">✕</button></div>
      ${body}</div>`;
    app.appendChild(el);
    const close = () => el.remove();
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-x]')) close(); });
    $$('[data-say]', el).forEach((b) => b.addEventListener('click', () => speak(b.dataset.say)));
  };
  const wwGuideHTML = (mode) => `
    <p class="muted small">กดดูได้ทุกเมื่อ ไม่เปิดเผยว่าใครได้บทอะไร</p>
    <ul class="ww-guide">${WW_ORDER.map((r) => {
      const R = WW_ROLES[r];
      return `<li>
        <div class="ww-guide-top"><span class="ww-guide-emoji">${R.emoji}</span><div><b>${R.name}</b><span class="ww-tag ${R.team}">${wwTeamName(R.team)}</span></div></div>
        <p>🌙 <b>กลางคืน:</b> ${R.night}</p>
        <p>☀️ <b>กลางวัน:</b> ${R.day}</p>
        <p>🏆 <b>ชนะเมื่อ:</b> ${wwWinText(mode, R.team)}</p>
        <p class="muted">💡 ${R.tip}</p>
      </li>`;
    }).join('')}</ul>
    <div class="ww-note">⚖️ <b>ผู้ดำเนินเกม (Mod)</b> — ไม่อยู่ฝ่ายไหน คุมจังหวะ อ่านบทให้ทุกคนหลับ/ตื่น และตัดสินผลตามแอป ห้ามใบ้ด้วยสีหน้าหรือน้ำเสียง</div>`;
  const wwScriptHTML = (g) => {
    const has = (r) => g.roles.includes(r);
    const rows = [
      ['🌙 เริ่มคืน', 'ทุกคน… หลับตา ก้มหน้าลง', 'ขอให้ทุกคนเคาะโต๊ะเบา ๆ ตลอดคืน จะได้กลบเสียงคนที่ขยับ'],
      has('guard') && ['🛡️ บอดี้การ์ด', 'บอดี้การ์ด… ลืมตา ชี้คนที่จะคุ้มกันคืนนี้ 1 คน', 'Mod กดชื่อ (ห้ามคนเดิมกับคืนก่อน) แล้วพูด “บอดี้การ์ด หลับตา”'],
      ['🐺 หมาป่า', 'มนุษย์หมาป่า… ลืมตา แล้วชี้เลือกเหยื่อ 1 คน', 'Mod กดชื่อเหยื่อ แล้วพูด “หมาป่า หลับตา”'],
      has('seer') && ['🔮 ผู้หยั่งรู้', 'ผู้หยั่งรู้… ลืมตา ชี้คนที่อยากรู้ว่าเป็นหมาป่าไหม', 'Mod กดชื่อ แล้วหันจอให้ผู้หยั่งรู้ดูผล → “ผู้หยั่งรู้ หลับตา”'],
      has('witch') && ['🧪 แม่มด', 'แม่มด… ลืมตา คืนนี้คนนี้ถูกกัด จะใช้ยาชุบชีวิตไหม แล้วจะใช้ยาพิษกับใครไหม', 'Mod ชี้ไปที่เหยื่อ ให้แม่มดพยักหน้า/ส่ายหน้า แล้วชี้คนที่จะวางยา → “แม่มด หลับตา”'],
      ['☀️ เช้า', 'ทุกคน… ลืมตาได้ เช้าแล้ว!', 'ประกาศคนที่ตายเมื่อคืน (แอปบอกให้) และเปิดบทของคนตาย'],
      ['🗣️ กลางวัน', 'ทุกคนคุยกัน ใครน่าสงสัยที่สุด?', 'จับเวลา คนตายแล้วห้ามพูดช่วย'],
      ['🗳️ โหวต', 'นับ 1 2 3 แล้วชี้คนที่จะกำจัดพร้อมกัน!', 'คนถูกชี้มากสุดถูกกำจัด · เสมอให้ชี้ใหม่เฉพาะคนที่เสมอ ยังเสมออีกไม่มีใครตาย'],
    ].filter(Boolean);
    return `
      <p class="muted small">บทบาทที่ตายแล้ว Mod <b>ยังต้องเรียกตามปกติ</b> แล้วรอสักครู่ ไม่งั้นทุกคนจะรู้ว่าบทนั้นตายแล้ว</p>
      <ol class="ww-script">${rows.map(([h, say, how]) => `
        <li><b>${h}</b>
          <div class="ww-say mini"><div>“${say}”</div>${canSpeak ? `<button class="icon-btn ww-speak" data-say="${esc(say)}" aria-label="อ่านออกเสียง">🔊</button>` : ''}</div>
          <small>${how}</small></li>`).join('')}
      </ol>
      <p class="muted small">${g.mode === 'one' ? '🌓 คืนเดียว: โหวตครั้งเดียวแล้วจบเกม' : '🌗 หลายคืน: วนคืน → เช้า → โหวต จนกว่าจะมีฝ่ายชนะ'}</p>`;
  };
  const wwAllHTML = (g) => `
    <p class="muted small">🤫 สำหรับ Mod เท่านั้น อย่าให้ผู้เล่นเห็นจอ</p>
    <ul class="ww-all">${g.names.map((nm, i) => {
      const R = WW_ROLES[g.roles[i]];
      return `<li class="${g.alive[i] ? '' : 'dead'}"><span>${R.emoji}</span><b>${esc(nm)}</b><small>${R.name}${g.alive[i] ? '' : ' · ตายแล้ว'}</small></li>`;
    }).join('')}</ul>
    ${g.roles.includes('witch') ? `<p class="small">🧪 ยาแม่มด: 💚 ชุบชีวิต ${g.heal ? 'ยังมี' : 'ใช้แล้ว'} · ☠️ ยาพิษ ${g.poison ? 'ยังมี' : 'ใช้แล้ว'}</p>` : ''}`;

  /** หัวจอระหว่างเกม: ปุ่มกลับหน้าแรกต้องยืนยัน + แถบเครื่องมือ Mod (mod=false ตอนส่งมือถือให้ผู้เล่น) */
  const wwBar = (title, mod = true) => `
    <header class="topbar">
      <button class="icon-btn" data-wwhome aria-label="ออกจากเกม">←</button>
      <h1>${title}</h1>
      <span class="icon-btn ghost"></span>
    </header>
    <div class="ww-tools">
      <button class="chip" data-tool="guide">📖 บทบาท</button>
      ${mod ? '<button class="chip" data-tool="script">📜 บทพูด Mod</button><button class="chip" data-tool="all">👁 ดูบททุกคน</button>' : ''}
    </div>`;
  const bindWW = (g) => {
    $$('[data-wwhome]').forEach((b) => b.addEventListener('click', () => { if (confirm('ออกจากเกมนี้? ความคืบหน้าจะหายนะ')) goHome(); }));
    $$('[data-tool]').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.tool;
      if (t === 'guide') wwModal('📖 บทบาทตัวละคร', wwGuideHTML(g.mode));
      else if (t === 'script') wwModal('📜 บทพูดผู้ดำเนินเกม', wwScriptHTML(g));
      else if (confirm('หน้านี้เปิดบทของทุกคน — Mod ดูคนเดียวนะ')) wwModal('👁 บทบาททุกคน', wwAllHTML(g));
    }));
    $$('[data-say]').forEach((b) => b.addEventListener('click', () => speak(b.dataset.say)));
  };
  const wwPick = (g, ok, sel) => `<div class="ww-pick">${g.names.map((nm, i) => (g.alive[i]
    ? `<button data-pick="${i}" class="${i === sel ? 'on' : ''}" ${ok(i) ? '' : 'disabled'}>${esc(nm)}</button>`
    : `<button disabled class="dead">💀 ${esc(nm)}</button>`)).join('')}</div>`;
  const wwJudge = (g) => {
    const alive = g.names.map((_, i) => i).filter((i) => g.alive[i]);
    const wolves = alive.filter((i) => g.roles[i] === 'wolf').length;
    if (!wolves) return 'village';
    if (wolves >= alive.length - wolves) return 'wolf';
    return null;
  };

  function renderWWSetup() {
    enterApp();
    wwFix();
    const { names } = wwCfg;
    const n = names.length, rec = wwRecMode(n), deck = wwDeck();
    const modeBtn = (m, t, d) => `
      <button class="ww-mode${wwCfg.mode === m ? ' on' : ''}" data-mode-ww="${m}">
        <b>${t}${rec === m ? ' <span class="ww-rec">แนะนำ</span>' : ''}</b><small>${d}</small>
      </button>`;
    show(`
      ${topbar('🐺 Werewolf')}
      <section class="page">
        <ol class="howto">
          <li>เลือก <b>ผู้ดำเนินเกม (Mod)</b> 1 คน ถือมือถือ ไม่นับเป็นผู้เล่น</li>
          <li>ส่งมือถือวนให้ผู้เล่นแอบดูบทตัวเอง แล้วคืนให้ Mod</li>
          <li><b>กลางคืน</b> ทุกคนหลับตา Mod อ่านบทบนจอ ปลุกทีละบทบาท · <b>กลางวัน</b> คุยกันแล้วโหวตกำจัดคนที่น่าสงสัย</li>
        </ol>
        <button class="chip" id="guide">📖 อ่านบทบาทตัวละครก่อนเล่น</button>
        <p class="lead">ผู้เล่น (${WW_MIN}–${WW_MAX} คน ไม่รวม Mod)</p>
        <div class="teams">
          ${names.map((p, i) => `
            <div class="team-row">
              <input data-p="${i}" maxlength="16" value="${esc(p)}" aria-label="ชื่อผู้เล่นคนที่ ${i + 1}">
              ${n > WW_MIN ? `<button class="icon-btn" data-del="${i}" aria-label="ลบผู้เล่น">✕</button>` : ''}
            </div>`).join('')}
          ${n < WW_MAX ? '<button class="chip" id="addP">＋ เพิ่มผู้เล่น</button>' : ''}
        </div>
        <p class="lead">รูปแบบเกม</p>
        <div class="ww-modes">
          ${modeBtn('one', '🌓 คืนเดียว', 'กลางคืน 1 ครั้ง → โหวต 1 ครั้งแล้วจบ · ราว 10 นาที เหมาะกับ 4–6 คน หรือมือใหม่')}
          ${modeBtn('multi', '🌗 หลายคืน', `วนคืน–วันจนมีฝ่ายชนะ · ${n} คนนี้เล่นได้ราว ${wwMaxNights(n, wwCfg.wolves)} คืน เหมาะกับ 7 คนขึ้นไป`)}
        </div>
        <p class="lead">บทบาทในเกม</p>
        <div class="stepper">
          <span>🐺 หมาป่า <small class="muted">(แนะนำ ${wwDefWolves(n)})</small></span>
          <button class="icon-btn" data-w="-1" aria-label="ลดหมาป่า">−</button>
          <b>${wwCfg.wolves}</b>
          <button class="icon-btn" data-w="1" aria-label="เพิ่มหมาป่า">＋</button>
        </div>
        <label class="toggle"><span><b>🔮 ผู้หยั่งรู้</b><small>ส่องได้คืนละ 1 คนว่าเป็นหมาป่าไหม</small></span><input type="checkbox" data-role="seer" ${wwCfg.seer ? 'checked' : ''}><i></i></label>
        <label class="toggle"><span><b>🧪 แม่มด</b><small>ยาชุบชีวิต 1 ขวด + ยาพิษ 1 ขวด</small></span><input type="checkbox" data-role="witch" ${wwCfg.witch ? 'checked' : ''}><i></i></label>
        <label class="toggle"><span><b>🛡️ บอดี้การ์ด</b><small>คุ้มกันคืนละ 1 คนจากหมาป่า · แนะนำ ${WW_GUARD_MIN} คนขึ้นไป</small></span><input type="checkbox" data-role="guard" ${wwCfg.guard ? 'checked' : ''}><i></i></label>
        <div class="ww-count">${wwCount(deck)}</div>
        <p class="lead">เวลาคุยกันตอนกลางวัน</p>
        <div class="seg" id="minSeg">
          ${[2, 3, 5, 8].map((m) => `<button data-m="${m}" class="${m === wwCfg.minutes ? 'on' : ''}">${m} นาที</button>`).join('')}
        </div>
        <button class="btn big primary" id="go">แจกบทบาท 🃏</button>
      </section>`, () => {
      bindHome();
      const sync = () => {
        $$('[data-p]').forEach((inp) => { names[inp.dataset.p] = inp.value.trim() || `ผู้เล่น ${Number(inp.dataset.p) + 1}`; });
        saveWW();
      };
      // เปลี่ยนจำนวนคน → รูปแบบ/จำนวนหมาป่า/บอดี้การ์ด กลับไปตามที่แนะนำ
      const resize = (fn) => { sync(); fn(); wwCfg.mode = null; wwCfg.wolves = null; wwCfg.guard = null; wwFix(); saveWW(); renderWWSetup(); };
      $$('[data-del]').forEach((b) => b.addEventListener('click', () => resize(() => names.splice(Number(b.dataset.del), 1))));
      const add = $('#addP');
      if (add) add.addEventListener('click', () => resize(() => names.push(`ผู้เล่น ${names.length + 1}`)));
      $$('[data-p]').forEach((inp) => inp.addEventListener('change', sync));
      $('#guide').addEventListener('click', () => wwModal('📖 บทบาทตัวละคร', wwGuideHTML(wwCfg.mode)));
      $$('[data-mode-ww]').forEach((b) => b.addEventListener('click', () => { sync(); wwCfg.mode = b.dataset.modeWw; saveWW(); renderWWSetup(); }));
      $$('[data-w]').forEach((b) => b.addEventListener('click', () => {
        sync();
        wwCfg.wolves = Math.min(wwMaxWolves(n), Math.max(1, wwCfg.wolves + Number(b.dataset.w)));
        saveWW();
        renderWWSetup();
      }));
      $$('[data-role]').forEach((inp) => inp.addEventListener('change', () => { sync(); wwCfg[inp.dataset.role] = inp.checked; saveWW(); renderWWSetup(); }));
      $$('#minSeg button').forEach((b) => b.addEventListener('click', () => { sync(); wwCfg.minutes = Number(b.dataset.m); saveWW(); renderWWSetup(); }));
      $('#go').addEventListener('click', () => { sync(); Sound.unlock(); wwStart(); });
    });
  }

  function wwStart() {
    const roles = shuffle(wwDeck());
    const g = {
      names: wwCfg.names.slice(), roles, alive: roles.map(() => true),
      mode: wwCfg.mode, minutes: wwCfg.minutes, night: 0, heal: true, poison: true, lastGuard: null, log: [],
    };
    wwReveal(g, 0);
  }

  function wwReveal(g, i) {
    if (i >= g.names.length) { wwHandBack(g); return; }
    const R = WW_ROLES[g.roles[i]];
    const mates = g.roles[i] === 'wolf' ? g.names.filter((_, j) => j !== i && g.roles[j] === 'wolf') : [];
    show(`
      ${wwBar('🐺 แจกบทบาท', false)}
      <section class="page center">
        <p class="muted">คนที่ ${i + 1} / ${g.names.length}</p>
        <h2 class="big-title">ส่งมือถือให้<br><span>${esc(g.names[i])}</span></h2>
        <div class="role-card" id="card">
          <div class="role-hidden">แตะเพื่อดูบทบาท<br><small>อย่าให้คนอื่นเห็นนะ 🤫</small></div>
          <div class="role-shown ww-role">
            <div class="role-emoji">${R.emoji}</div>
            <small>คุณคือ</small><b>${R.name}</b>
            <span class="ww-tag ${R.team}">${wwTeamName(R.team)}</span>
            <p>🌙 ${R.night}</p>
            <p>🏆 ${wwWinText(g.mode, R.team)}</p>
            ${mates.length ? `<p class="ww-mates">เพื่อนหมาป่า: <b>${mates.map(esc).join(', ')}</b></p>` : ''}
          </div>
        </div>
        <button class="btn big primary hidden" id="next">${i + 1 < g.names.length ? 'ซ่อน แล้วส่งต่อ' : 'ซ่อน แล้วคืนมือถือให้ Mod'}</button>
      </section>`, () => {
      bindWW(g);
      $('#card').addEventListener('click', () => {
        $('#card').classList.add('open');
        $('#next').classList.remove('hidden');
        buzz(30);
      });
      $('#next').addEventListener('click', () => wwReveal(g, i + 1));
    });
  }

  function wwHandBack(g) {
    show(`
      ${wwBar('🐺 Werewolf')}
      <section class="page center">
        <div class="trophy">🌕</div>
        <h2 class="big-title">ทุกคนรู้บทตัวเองแล้ว<br><span>คืนมือถือให้ Mod</span></h2>
        <div class="ww-count">${wwCount(g.roles)}</div>
        <p class="muted small">Mod: ลองกด 📜 บทพูด Mod ดูภาพรวมก่อนก็ได้ · ระหว่างคืน จอจะบอกทุกอย่างที่ต้องพูดและกด</p>
        <button class="btn big primary" id="go">🌙 เริ่มคืนแรก</button>
      </section>`, () => {
      bindWW(g);
      $('#go').addEventListener('click', () => { g.night = 1; wwNight(g, 0, {}); });
      return hush;
    });
  }

  /** ขั้นตอนกลางคืน — บทพิเศษที่ตายแล้วก็ยังเรียก (กันคนรู้ว่าตายแล้ว) แต่ข้ามการกด */
  function wwNight(g, k, act) {
    const has = (r) => g.roles.includes(r);
    const steps = ['sleep', ...(has('guard') ? ['guard'] : []), 'wolf', ...['seer', 'witch'].filter(has), 'dawn'];
    const step = steps[k];
    if (step === 'dawn') { wwDawn(g, act); return; }
    const who = g.roles.indexOf(step), alive = who >= 0 && g.alive[who];
    const head = `<p class="muted">🌙 คืนที่ ${g.night} · ขั้น ${k + 1}/${steps.length - 1}</p>`;
    const next = (label = 'ถัดไป →', dis = false) => `<button class="btn big primary" id="next" ${dis ? 'disabled' : ''}>${label}</button>`;
    let body = '';
    if (step === 'sleep') {
      body = `${sayBox(`คืนที่ ${g.night} มาถึงแล้ว… ทุกคน หลับตา ก้มหน้าลง`)}
        <div class="ww-note">👀 รอจนทุกคนหลับตาจริง ๆ ค่อยกดถัดไป · ให้ทุกคนเคาะโต๊ะเบา ๆ จะได้กลบเสียงตอนบางคนลืมตา</div>
        ${next('ทุกคนหลับแล้ว →')}`;
    } else if (step === 'guard') {
      const last = g.lastGuard;
      body = `${sayBox('บอดี้การ์ด… ลืมตา ชี้คนที่จะคุ้มกันคืนนี้ 1 คน')}
        ${alive
          ? `${last != null && g.alive[last] ? `<div class="ww-note">🚫 คืนก่อนคุ้มกัน <b>${esc(g.names[last])}</b> ไปแล้ว คืนนี้เลือกคนนี้ไม่ได้</div>` : ''}
             <p class="lead">กดชื่อคนที่บอดี้การ์ดชี้</p>${wwPick(g, (i) => i !== last, act.guard)}
             <div id="closeLine" class="${act.guard == null ? 'hidden' : ''}">${sayBox('บอดี้การ์ด… หลับตา', 'close')}</div>
             ${next('ถัดไป →', act.guard == null)}`
          : `<div class="ww-note">💀 บอดี้การ์ดตายแล้ว — <b>พูดบทนี้ตามปกติ</b> รอ 3–5 วิ แล้วพูดว่า “บอดี้การ์ด หลับตา”</div>${next()}`}`;
    } else if (step === 'wolf') {
      body = `${sayBox(g.night === 1 ? 'มนุษย์หมาป่า… ลืมตา มองหน้าเพื่อนหมาป่าให้จำได้ แล้วชี้เลือกเหยื่อ 1 คน' : 'มนุษย์หมาป่า… ลืมตา แล้วชี้เลือกเหยื่อ 1 คน')}
        <p class="lead">กดชื่อคนที่หมาป่าชี้</p>
        ${wwPick(g, (i) => g.roles[i] !== 'wolf', act.victim)}
        <div id="closeLine" class="${act.victim == null ? 'hidden' : ''}">${sayBox('มนุษย์หมาป่า… หลับตา', 'close')}</div>
        ${next('ถัดไป →', act.victim == null)}`;
    } else if (step === 'seer') {
      body = `${sayBox('ผู้หยั่งรู้… ลืมตา ชี้คนที่อยากรู้ว่าเป็นหมาป่าไหม')}
        ${alive
          ? `<p class="lead">กดชื่อคนที่ผู้หยั่งรู้ชี้</p>${wwPick(g, (i) => i !== who, act.seen)}
             <div id="closeLine" class="${act.seen == null ? 'hidden' : ''}">${sayBox('ผู้หยั่งรู้… หลับตา', 'close')}</div>
             ${next('ถัดไป →', act.seen == null)}`
          : `<div class="ww-note">💀 ผู้หยั่งรู้ตายแล้ว — <b>พูดบทนี้ตามปกติ</b> รอ 3–5 วิ แล้วพูดว่า “ผู้หยั่งรู้ หลับตา” ไม่งั้นคนอื่นจะรู้</div>${next()}`}`;
    } else if (step === 'witch') {
      const v = act.victim, canHeal = g.heal && alive, canPoison = g.poison && alive;
      body = `${sayBox('แม่มด… ลืมตา คืนนี้คนที่ถูกหมาป่ากัดคือคนนี้ (ชี้ไปที่เหยื่อ) จะใช้ยาชุบชีวิตไหม? แล้วจะใช้ยาพิษกับใครไหม?')}
        ${alive ? `
          <div class="ww-note">🩸 คืนนี้หมาป่ากัด <b>${esc(g.names[v])}</b> — ชี้ไปที่คนนี้ให้แม่มดเห็น</div>
          <p class="lead">💚 ยาชุบชีวิต ${g.heal ? '' : '<small class="muted">(ใช้ไปแล้ว)</small>'}</p>
          <div class="seg"><button data-heal="1" class="${act.heal ? 'on' : ''}" ${canHeal ? '' : 'disabled'}>ช่วย ${esc(g.names[v])}</button><button data-heal="0" class="${act.heal ? '' : 'on'}">ไม่ใช้</button></div>
          <p class="lead">☠️ ยาพิษ ${g.poison ? '' : '<small class="muted">(ใช้ไปแล้ว)</small>'}</p>
          ${canPoison ? `${wwPick(g, (i) => i !== who, act.poison)}<button class="link" id="noPoison">${act.poison == null ? 'ไม่ใช้ยาพิษคืนนี้ ✓' : 'ยกเลิกยาพิษ'}</button>` : '<p class="muted small">ไม่มียาพิษเหลือ</p>'}
          ${sayBox('แม่มด… หลับตา', 'close')}`
          : `<div class="ww-note">💀 แม่มดตายแล้ว — <b>พูดบทนี้ตามปกติ</b> รอ 3–5 วิ แล้วพูดว่า “แม่มด หลับตา”</div>`}
        ${next()}`;
    }
    show(`
      <div class="ww night">
        ${wwBar('🌙 กลางคืน')}
        <section class="page center">${head}${body}</section>
      </div>`, () => {
      bindWW(g);
      // กดเลือกในขั้นเดิม = วาดจอใหม่ แต่ห้ามตัดเสียงที่ Mod เพิ่งกดให้อ่าน
      let stay = false;
      const again = (a) => { stay = true; wwNight(g, k, a); };
      $$('[data-pick]').forEach((b) => b.addEventListener('click', () => {
        const i = Number(b.dataset.pick);
        Sound.tick();
        if (step === 'guard') again({ ...act, guard: i });
        else if (step === 'wolf') again({ ...act, victim: i });
        else if (step === 'seer') { again({ ...act, seen: i }); wwSeerCard(g, i); }
        else again({ ...act, poison: i });
      }));
      $$('[data-heal]').forEach((b) => b.addEventListener('click', () => again({ ...act, heal: b.dataset.heal === '1' })));
      const np = $('#noPoison');
      if (np) np.addEventListener('click', () => again({ ...act, poison: null }));
      $('#next').addEventListener('click', () => wwNight(g, k + 1, act));
      return () => { if (!stay) hush(); };
    });
  }

  /** ผลการส่อง: จอเต็มให้หันไปให้ผู้หยั่งรู้ดู (ไม่มีชื่อบทอื่นบนจอ) */
  function wwSeerCard(g, i) {
    const bad = g.roles[i] === 'wolf';
    wwModal('🔮 หันจอให้ผู้หยั่งรู้ดู', `
      <div class="ww-seer ${bad ? 'bad' : 'good'}">
        <div>${bad ? '🐺' : '😇'}</div>
        <b>${esc(g.names[i])}</b>
        <span>${bad ? 'เป็นหมาป่า!' : 'ไม่ใช่หมาป่า'}</span>
      </div>
      <p class="muted small">หรือทำมือแทน: 👍 = ไม่ใช่หมาป่า · 👎 = หมาป่า</p>
      <button class="btn big primary" data-x>ปิด</button>`);
    buzz(40);
  }

  function wwDawn(g, act) {
    const dead = [], guarded = act.victim != null && act.victim === act.guard;
    if (act.victim != null && !act.heal && !guarded) dead.push(act.victim);
    if (act.poison != null && !dead.includes(act.poison)) dead.push(act.poison);
    if (act.heal) g.heal = false;
    if (act.poison != null) g.poison = false;
    g.lastGuard = act.guard ?? null; // บอดี้การ์ดตาย/ไม่มี = ไม่มีข้อห้ามคืนถัดไป
    dead.forEach((i) => { g.alive[i] = false; });
    const parts = [`หมาป่ากัด ${g.names[act.victim]}${guarded ? ' (บอดี้การ์ดคุ้มกันไว้ 🛡️)' : ''}${act.heal ? ' (แม่มดช่วยไว้ 💚)' : ''}`];
    if (act.guard != null && !guarded) parts.push(`บอดี้การ์ดคุ้มกัน ${g.names[act.guard]}`);
    if (act.seen != null) parts.push(`ผู้หยั่งรู้ส่อง ${g.names[act.seen]}`);
    if (act.poison != null) parts.push(`แม่มดวางยาพิษ ${g.names[act.poison]}`);
    g.log.push(`🌙 คืนที่ ${g.night}: ${parts.join(' · ')}`);
    // คืนเดียว: ตอนเช้าจบได้แค่กรณีหมาป่าหมดแล้ว ที่เหลือต้องไปให้ถึงโหวตก่อนเสมอ
    const win = g.mode === 'one' ? (wwJudge(g) === 'village' ? 'village' : null) : wwJudge(g);
    show(`
      ${wwBar('☀️ เช้าแล้ว')}
      <section class="page center">
        ${sayBox('ทุกคน… ลืมตาได้ เช้าแล้ว!')}
        <div class="trophy">${dead.length ? '🪦' : '🌅'}</div>
        ${dead.length
          ? `<h2 class="big-title">เมื่อคืนมีคนตาย ${dead.length} คน</h2>
             <ul class="ww-all">${dead.map((i) => `<li class="dead"><span>${WW_ROLES[g.roles[i]].emoji}</span><b>${esc(g.names[i])}</b><small>เป็น${WW_ROLES[g.roles[i]].name}</small></li>`).join('')}</ul>
             <p class="muted small">คนตายแล้ว: ห้ามพูด ห้ามใบ้ จนจบเกม</p>`
          : '<h2 class="big-title">เมื่อคืน<br><span>ไม่มีใครตาย!</span></h2>'}
        <button class="btn big primary" id="next">${win ? 'ดูผลเกม 🏆' : '🗣️ เริ่มคุยกัน'}</button>
      </section>`, () => {
      bindWW(g);
      Sound.end();
      $('#next').addEventListener('click', () => (win ? wwEnd(g, win) : wwDay(g)));
      return hush;
    });
  }

  const wwAliveList = (g) => `<div class="ww-alive">${g.names.map((nm, i) => (g.alive[i]
    ? `<span class="pchip">${esc(nm)}</span>`
    : `<span class="pchip dead">${WW_ROLES[g.roles[i]].emoji} ${esc(nm)}</span>`)).join('')}</div>`;

  function wwDay(g) {
    let stop = () => {};
    show(`
      ${wwBar(`☀️ วันที่ ${g.night}`)}
      <section class="page center">
        ${sayBox('ทุกคนคุยกัน ใครน่าสงสัยที่สุด? เล่าว่าเมื่อคืนคิดว่าเกิดอะไรขึ้น')}
        <div class="big-timer" id="timer">${mmss(g.minutes * 60)}</div>
        ${wwAliveList(g)}
        <p class="muted small">ยังเหลือ ${g.alive.filter(Boolean).length} คน${g.mode === 'one' ? ' · 🌓 คืนเดียว: โหวตครั้งนี้ครั้งเดียว จับหมาป่าให้ได้!' : ''}</p>
        <button class="btn big primary" id="vote">🗳️ ไปโหวต</button>
      </section>`, () => {
      bindWW(g);
      Wake.on();
      stop = countdownTimer(g.minutes * 60, (left) => {
        $('#timer').textContent = mmss(left);
        $('#timer').classList.toggle('hurry', left <= 10);
        if (left <= 5 && left > 0) Sound.warn();
      }, () => { Sound.end(); buzz(400); $('#timer').textContent = 'หมดเวลา!'; });
      $('#vote').addEventListener('click', () => wwVote(g, null));
      return () => { stop(); Wake.off(); hush(); };
    });
  }

  function wwVote(g, sel) {
    show(`
      ${wwBar('🗳️ โหวต')}
      <section class="page center">
        ${sayBox('นับ 1… 2… 3… แล้วทุกคนชี้คนที่อยากกำจัดพร้อมกัน!')}
        <div class="ww-note">คนที่ถูกชี้ <b>มากที่สุด</b> ถูกกำจัด · ถ้าเสมอ ให้ชี้ใหม่เฉพาะคนที่เสมอ · ยังเสมออีก = ไม่มีใครถูกกำจัด</div>
        <p class="lead">กดชื่อคนที่ถูกโหวตออก</p>
        ${wwPick(g, () => true, sel)}
        <div class="btn-row">
          <button class="btn big primary" id="ok" ${sel == null ? 'disabled' : ''}>${sel == null ? 'เลือกคนก่อน' : `กำจัด ${esc(g.names[sel])}`}</button>
          <button class="btn" id="none">ไม่มีใครถูกกำจัด</button>
        </div>
      </section>`, () => {
      bindWW(g);
      let stay = false; // เลือกชื่อ = วาดจอเดิมใหม่ ไม่ตัดเสียงนับ 1… 2… 3…
      $$('[data-pick]').forEach((b) => b.addEventListener('click', () => { Sound.tick(); stay = true; wwVote(g, Number(b.dataset.pick)); }));
      $('#ok').addEventListener('click', () => wwOut(g, sel));
      $('#none').addEventListener('click', () => { if (confirm('ยืนยันว่ารอบนี้ไม่มีใครถูกกำจัด?')) wwOut(g, null); });
      return () => { if (!stay) hush(); };
    });
  }

  function wwOut(g, i) {
    if (i != null) g.alive[i] = false;
    g.log.push(`☀️ วันที่ ${g.night}: ${i == null ? 'ไม่มีใครถูกโหวตออก' : `โหวตออก ${g.names[i]} (${WW_ROLES[g.roles[i]].emoji} ${WW_ROLES[g.roles[i]].name})`}`);
    // คืนเดียว: จบตรงนี้เสมอ · โหวตโดนหมาป่า = ชาวบ้านชนะ
    const win = g.mode === 'one'
      ? (wwJudge(g) === 'village' || (i != null && g.roles[i] === 'wolf') ? 'village' : 'wolf')
      : wwJudge(g);
    const R = i == null ? null : WW_ROLES[g.roles[i]];
    show(`
      ${wwBar('🗳️ ผลโหวต')}
      <section class="page center">
        ${i == null
          ? '<div class="trophy">🤷</div><h2 class="big-title">วันนี้<br><span>ไม่มีใครถูกกำจัด</span></h2>'
          : `<div class="trophy">${R.emoji}</div>
             <h2 class="big-title">${esc(g.names[i])} ถูกกำจัด<br><span>${R.team === 'wolf' ? 'เป็นหมาป่าจริง! 🎯' : `เป็น${R.name}… 😱`}</span></h2>`}
        <button class="btn big primary" id="next">${win ? 'ดูผลเกม 🏆' : `🌙 เข้าสู่คืนที่ ${g.night + 1}`}</button>
      </section>`, () => {
      bindWW(g);
      if (R && R.team === 'wolf') Sound.correct(); else Sound.pass();
      $('#next').addEventListener('click', () => {
        if (win) { wwEnd(g, win); return; }
        g.night += 1;
        wwNight(g, 0, {});
      });
      return hush;
    });
  }

  function wwEnd(g, team) {
    const wolf = team === 'wolf';
    show(`
      ${topbar('🏆 จบเกม')}
      <section class="page center">
        <div class="result-hero" style="--c:${wolf ? '#A61E4D' : '#2BB673'}">
          <div class="trophy">${wolf ? '🐺' : '🏡'}</div>
          <div>${wolf ? 'หมาป่ายึดหมู่บ้านได้!' : 'ชาวบ้านไล่หมาป่าสำเร็จ!'}</div>
          <div class="result-score">${wolf ? 'หมาป่าชนะ' : 'ชาวบ้านชนะ'}</div>
        </div>
        <p class="lead">เฉลยบทบาท</p>
        <ul class="ww-all">${g.names.map((nm, i) => {
          const R = WW_ROLES[g.roles[i]];
          return `<li class="${g.alive[i] ? '' : 'dead'}${R.team === team ? ' win' : ''}"><span>${R.emoji}</span><b>${esc(nm)}</b><small>${R.name}${g.alive[i] ? '' : ' · ตาย'}</small></li>`;
        }).join('')}</ul>
        <details class="board-list"><summary>📜 เกิดอะไรขึ้นบ้าง</summary><ol>${g.log.map((l) => `<li>${esc(l)}</li>`).join('')}</ol></details>
        <div class="btn-row">
          <button class="btn big primary" id="again">เล่นอีกตา (สุ่มบทใหม่)</button>
          <button class="btn" id="setup">ตั้งค่าใหม่</button>
        </div>
      </section>`, () => {
      bindHome();
      Sound.end();
      buzz([60, 40, 160]);
      $('#again').addEventListener('click', wwStart);
      $('#setup').addEventListener('click', renderWWSetup);
    });
  }

  /* =====================================================================
   * หมวดของฉัน (หมวดคำ / หมวดเพลง)
   * ===================================================================== */
  function renderDecks(editId, presetKind) {
    enterApp();
    const editing = typeof editId === 'string' ? customDecks.find((c) => c.id === editId) : null;
    let kind = editing ? editing.kind : (presetKind === 'song' ? 'song' : 'word');
    const HINT = {
      word: 'หนึ่งบรรทัด = หนึ่งคำ (อย่างน้อย 5 คำ)',
      song: 'หนึ่งบรรทัด = หนึ่งเพลง (อย่างน้อย 5 เพลง)\nชื่อเพลง | ศิลปิน | ท่อนเนื้อร้อง\nเช่น  ชื่อเพลง | ชื่อศิลปิน | ท่อนฮุคที่จำได้',
    };
    show(`
      ${topbar('✏️ หมวดของฉัน')}
      <section class="page">
        <p class="muted small">สร้างหมวดเฉพาะแก๊งได้ 2 แบบ · <b>หมวดคำ</b> ใช้กับใบ้คำ/SPY · <b>หมวดเพลง</b> ใช้กับทายชื่อเพลง/E-Melody และใส่ท่อนเนื้อร้องให้ขึ้นจอตอนเล่น E-Melody ได้ · เก็บไว้ในเครื่องนี้เท่านั้น</p>
        <form id="deckForm" class="deck-form">
          <div class="seg" id="kindSeg">
            <button type="button" data-k="word" class="${kind === 'word' ? 'on' : ''}" ${editing ? 'disabled' : ''}>✏️ หมวดคำ</button>
            <button type="button" data-k="song" class="${kind === 'song' ? 'on' : ''}" ${editing ? 'disabled' : ''}>🎼 หมวดเพลง</button>
          </div>
          <input id="dname" maxlength="30" placeholder="ชื่อหมวด เช่น แก๊งมหาลัย" value="${editing ? esc(editing.name) : ''}" required>
          <textarea id="dwords" rows="8" placeholder="${esc(HINT[kind])}">${editing ? esc(editing.words.join('\n')) : ''}</textarea>
          <div class="btn-row">
            <button class="btn primary" type="submit">${editing ? 'บันทึกการแก้ไข' : 'สร้างหมวด'}</button>
            ${editing ? '<button class="btn" type="button" id="cancel">ยกเลิก</button>' : ''}
          </div>
          <p class="error" id="err"></p>
        </form>
        <ul class="deck-list">
          ${customDecks.map((c) => `
            <li>
              <div><b>${c.kind === 'song' ? '🎼' : '✏️'} ${esc(c.name)}</b><small>${c.words.length} ${c.kind === 'song' ? 'เพลง' : 'คำ'}</small></div>
              <button class="chip" data-play="${esc(c.id)}">▶ เล่น</button>
              <button class="icon-btn" data-edit="${esc(c.id)}" aria-label="แก้ไข">✎</button>
              <button class="icon-btn" data-remove="${esc(c.id)}" aria-label="ลบ">🗑</button>
            </li>`).join('') || '<li class="muted">ยังไม่มีหมวดของตัวเอง</li>'}
        </ul>
      </section>`, () => {
      bindHome();
      $$('#kindSeg button').forEach((b) => b.addEventListener('click', () => {
        kind = b.dataset.k;
        $$('#kindSeg button').forEach((x) => x.classList.toggle('on', x === b));
        $('#dwords').placeholder = HINT[kind];
      }));
      $('#deckForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('#dname').value.trim();
        const max = kind === 'song' ? 300 : 40;
        const words = [...new Set($('#dwords').value.split('\n').map((w) => w.trim()).filter(Boolean))];
        const unit = kind === 'song' ? 'เพลง' : 'คำ';
        const tooLong = words.find((w) => w.length > max);
        if (!name) { $('#err').textContent = 'ตั้งชื่อหมวดก่อนนะ'; return; }
        if (tooLong) { $('#err').textContent = `บรรทัดนี้ยาวเกินไป (เกิน ${max} ตัวอักษร): ${tooLong.slice(0, 20)}…`; return; }
        if (words.length < 5) { $('#err').textContent = `ใส่อย่างน้อย 5 ${unit} (ตอนนี้ ${words.length})`; return; }
        if (editing) Object.assign(editing, { name, words });
        else customDecks.push({ id: 'c-' + Date.now().toString(36), name, kind, words });
        saveCustom();
        renderDecks();
      });
      const cancel = $('#cancel');
      if (cancel) cancel.addEventListener('click', () => renderDecks());
      $$('[data-play]').forEach((b) => b.addEventListener('click', () => {
        const c = customDecks.find((x) => x.id === b.dataset.play);
        renderReady(findDeck(c.id), c.kind === 'song' ? 'song' : 'headsup');
      }));
      $$('[data-edit]').forEach((b) => b.addEventListener('click', () => renderDecks(b.dataset.edit)));
      $$('[data-remove]').forEach((b) => b.addEventListener('click', () => {
        const c = customDecks.find((x) => x.id === b.dataset.remove);
        if (c && confirm(`ลบหมวด "${c.name}"?`)) {
          customDecks = customDecks.filter((x) => x !== c);
          saveCustom();
          renderDecks();
        }
      }));
    });
  }

  /* =====================================================================
   * ตั้งค่า
   * ===================================================================== */
  /* ลิงก์แชร์: เปิดจากเว็บที่ deploy แล้วใช้ที่อยู่ปัจจุบัน (รองรับ repo ชื่ออื่น) ·
   * เปิดจาก localhost/ไฟล์ในเครื่อง → ลิงก์นั้นเพื่อนเปิดไม่ได้ เลยใช้ลิงก์ GitHub Pages แทน */
  const SHARE_URL_DEFAULT = 'https://chitpisut-hash.github.io/tiitaek/';
  const shareUrl = () => {
    const { protocol, hostname, origin, pathname } = location;
    const local = protocol !== 'https:' || hostname === 'localhost' || /^[\d.]+$/.test(hostname);
    return local ? SHARE_URL_DEFAULT : origin + pathname.replace(/index\.html$/, '');
  };
  const copyText = async (text, el) => {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* ไม่ใช่ HTTPS / ไม่ได้รับสิทธิ์ */ }
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    try { return document.execCommand('copy'); } catch { return false; }
  };

  function renderSettings() {
    enterApp();
    const url = shareUrl();
    const toggle = (key, label, desc) => `
      <label class="toggle">
        <span><b>${label}</b><small>${desc}</small></span>
        <input type="checkbox" data-key="${key}" ${settings[key] ? 'checked' : ''}>
        <i></i>
      </label>`;
    show(`
      ${topbar('⚙️ ตั้งค่า')}
      <section class="page">
        <p class="lead">เวลาเริ่มต้นต่อรอบ</p>
        <div class="seg" id="timeSeg">
          ${TIMES.map((s) => `<button data-s="${s}" class="${s === settings.time ? 'on' : ''}">${timeLabel(s)}</button>`).join('')}
        </div>
        ${toggle('tilt', 'เอียงหัวเพื่อตอบ', 'ก้ม = ถูก · เงย = ผ่าน (โหมดใบ้คำ/ทายเพลง)')}
        ${toggle('sound', 'เสียง', 'เสียงนับถอยหลัง ถูก ผ่าน หมดเวลา')}
        ${toggle('vibrate', 'สั่น', 'สั่นตอนตอบและหมดเวลา (Android)')}
        <p class="lead">แชร์ให้เพื่อน</p>
        <div class="share-box">
          <span class="share-url" id="shareUrl">${esc(url)}</span>
          <button class="btn primary" id="copyUrl">📋 คัดลอกลิงก์</button>
        </div>
        <p class="muted small">ทิป: กด "แชร์ → เพิ่มลงหน้าจอโฮม" (iPhone) หรือ "ติดตั้งแอป" (Android) จะได้เปิดเต็มจอเหมือนแอปจริง และเล่นได้แม้ไม่มีเน็ต</p>
      </section>`, () => {
      bindHome();
      const copyBtn = $('#copyUrl');
      let copyTimer = 0;
      copyBtn.addEventListener('click', async () => {
        const ok = await copyText(url, $('#shareUrl'));
        copyBtn.textContent = ok ? '✅ คัดลอกแล้ว' : '⚠️ คัดลอกไม่ได้ — กดค้างที่ลิงก์แทน';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => { copyBtn.textContent = '📋 คัดลอกลิงก์'; }, 2500);
      });
      $$('#timeSeg button').forEach((b) => b.addEventListener('click', () => {
        settings.time = Number(b.dataset.s);
        saveSettings();
        $$('#timeSeg button').forEach((x) => x.classList.toggle('on', x === b));
      }));
      $$('[data-key]').forEach((inp) => inp.addEventListener('change', () => {
        settings[inp.dataset.key] = inp.checked;
        saveSettings();
        if (inp.dataset.key === 'sound' && inp.checked) { Sound.unlock(); Sound.correct(); }
      }));
    });
  }

  /* ---------- boot ---------- */
  renderHome();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
