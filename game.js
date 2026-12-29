'use strict';

/**
 * Uciekające klawisze — gra kalkulator.
 *
 * Klawisze kalkulatora dostają nóżki i rozbiegają się po polu gry.
 * Zadaniem gracza jest wyklikać (w kolejności) działanie pokazane
 * na wyświetlaczu: np. "7 + 5 =" i zatwierdzić je klawiszem "=".
 */
(() => {
  /* ----------------------------- Konfiguracja ----------------------------- */

  // Kolejność odpowiada układowi 4x4, w jakim klawisze startują:
  //  C  7  8  9
  //  ÷  4  5  6
  //  ×  1  2  3
  //  -  0  +  =
  const KEY_CHARS = ['C', '7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '-', '0', '+', '='];
  const OPERATORS = ['+', '-', '×', '÷'];

  const TASK_BASE_TIME = 8; // sekundy bazowe na działanie
  const TASK_TIME_PER_KEY = 1.6; // dodatkowy czas za każdy klawisz w sekwencji
  const WRONG_KEY_TIME_PENALTY = 2; // ile sekund zabiera pomyłka

  const BEST_KEY = 'uciekajace-klawisze:best';

  const SPEED_LABELS = [
    '',
    'sennie',
    'spokojnie',
    'spokojnie',
    'żwawo',
    'żwawo',
    'żwawo',
    'raźnie',
    'szybko',
    'bardzo szybko',
    'wściekle',
  ];

  const CHAOS_LABELS = [
    '',
    'łagodny',
    'łagodny',
    'kręty',
    'kręty',
    'kręty',
    'szalony',
    'szalony',
    'obłędny',
    'obłędny',
    'totalny',
  ];

  /* --------------------------------- DOM ---------------------------------- */

  const el = {
    calc: document.getElementById('calc'),
    field: document.getElementById('field'),
    seq: document.getElementById('seq'),
    result: document.getElementById('result'),
    score: document.getElementById('score'),
    streak: document.getElementById('streak'),
    best: document.getElementById('best'),
    timerBar: document.getElementById('timerBar'),
    overlay: document.getElementById('overlay'),
    overlayTitle: document.getElementById('overlayTitle'),
    overlayText: document.getElementById('overlayText'),
    overlayBtn: document.getElementById('overlayBtn'),
    speed: document.getElementById('speed'),
    chaos: document.getElementById('chaos'),
    speedLabel: document.getElementById('speedLabel'),
    chaosLabel: document.getElementById('chaosLabel'),
    pauseBtn: document.getElementById('pauseBtn'),
    soundBtn: document.getElementById('soundBtn'),
    resetBtn: document.getElementById('resetBtn'),
  };

  /* -------------------------------- Stan ---------------------------------- */

  const state = {
    phase: 'intro', // intro | playing | paused | resolved
    score: 0,
    streak: 0,
    best: readBest(),
    task: null,
    typedCount: 0,
    timeLeft: 0,
    timeMax: 1,
  };

  /** @type {Array<object>} */
  const keys = [];
  const keyMap = new Map();

  let fieldW = 0;
  let fieldH = 0;
  let keySize = 64;
  let lastTime = 0;
  let frameCount = 0;
  let shakeTimer = 0;

  let soundOn = true;
  let audioCtx = null;

  /* ------------------------------- Narzędzia ------------------------------ */

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const rand = (min, max) => min + Math.random() * (max - min);
  const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function readBest() {
    try {
      return Number(window.localStorage.getItem(BEST_KEY)) || 0;
    } catch (error) {
      return 0;
    }
  }

  function writeBest(value) {
    try {
      window.localStorage.setItem(BEST_KEY, String(value));
    } catch (error) {
      /* localStorage może być zablokowane — gra działa dalej */
    }
  }

  /* -------------------------------- Dźwięk -------------------------------- */

  function ensureAudio() {
    if (audioCtx) return audioCtx;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    audioCtx = new AudioCtor();
    return audioCtx;
  }

  function tone(freq, duration, type = 'sine', gain = 0.06, delay = 0) {
    if (!soundOn) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const volume = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(volume).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  const sfx = {
    tap(step) {
      tone(520 + Math.min(step, 8) * 55, 0.09, 'triangle', 0.05);
    },
    bad() {
      tone(150, 0.22, 'sawtooth', 0.06);
      tone(110, 0.28, 'sawtooth', 0.045, 0.06);
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
        tone(freq, 0.22, 'triangle', 0.05, index * 0.07);
      });
    },
    fail() {
      [392, 329.63, 261.63].forEach((freq, index) => {
        tone(freq, 0.26, 'sine', 0.055, index * 0.1);
      });
    },
    scare() {
      tone(880, 0.08, 'square', 0.035);
      tone(1320, 0.07, 'square', 0.028, 0.05);
    },
  };

  /* --------------------------- Tworzenie klawiszy ------------------------- */

  const PAD = 5;
  const LEG_ROOM = 0.24; // klawisz ma nóżki wystające poniżej "twarzy"

  const maxX = (key) => Math.max(PAD, fieldW - key.w - PAD);
  const maxY = (key) => Math.max(PAD, fieldH - key.h - keySize * LEG_ROOM - PAD);

  function keyClass(char) {
    if (char === 'C') return ' key--clear';
    if (char === '=') return ' key--eq';
    if ('+-×÷'.includes(char)) return ' key--op';
    return '';
  }

  function buildKeys() {
    const fragment = document.createDocumentFragment();

    KEY_CHARS.forEach((char, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `key${keyClass(char)}`;
      button.dataset.key = char;
      button.setAttribute(
        'aria-label',
        char === 'C' ? 'Klawisz C — przestrasz klawisze' : `Klawisz ${char}`,
      );
      button.innerHTML =
        '<span class="key__face">' +
        '<span class="key__eyes">' +
        '<span class="eye"><span class="pupil"></span></span>' +
        '<span class="eye"><span class="pupil"></span></span>' +
        '</span>' +
        `<span class="key__char">${char}</span>` +
        '</span>' +
        '<span class="leg leg--l"></span>' +
        '<span class="leg leg--r"></span>';

      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        onKeyPress(char, button);
      });

      fragment.appendChild(button);

      const key = {
        char,
        index,
        el: button,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        w: keySize,
        h: keySize,
        desiredX: 0,
        desiredY: 0,
        wanderTimer: 0,
        speedMul: rand(0.8, 1.3),
        tilt: 0,
        lastZ: 0,
      };

      keys.push(key);
      keyMap.set(char, key);
    });

    el.field.appendChild(fragment);
  }

  /* ------------------------- Wymiary i rozmieszczenie --------------------- */

  function measure() {
    const rect = el.field.getBoundingClientRect();
    const prevW = fieldW;
    const prevH = fieldH;

    fieldW = rect.width;
    fieldH = rect.height;
    keySize = clamp(Math.min(fieldW / 6.2, fieldH / 5.1), 40, 78);
    el.field.style.setProperty('--key-size', `${keySize.toFixed(2)}px`);

    keys.forEach((key) => {
      key.w = keySize;
      key.h = keySize;
    });

    if (prevW > 0 && prevH > 0) {
      const scaleX = fieldW / prevW;
      const scaleY = fieldH / prevH;

      keys.forEach((key) => {
        key.x = clamp(key.x * scaleX, PAD, maxX(key));
        key.y = clamp(key.y * scaleY, PAD, maxY(key));
        drawKey(key);
      });
    }
  }

  /** Ustawia klawisze w startowy blok 4x4 na środku pola gry. */
  function arrangeCluster() {
    const cols = 4;
    const rows = 4;
    const gap = Math.max(7, keySize * 0.16);
    const totalW = cols * keySize + (cols - 1) * gap;
    const totalH = rows * keySize + (rows - 1) * gap;
    const originX = Math.max(PAD, (fieldW - totalW) / 2);
    const originY = Math.max(PAD, (fieldH - totalH) / 2);

    keys.forEach((key, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);

      key.x = clamp(originX + col * (keySize + gap), PAD, maxX(key));
      key.y = clamp(originY + row * (keySize + gap), PAD, maxY(key));
      key.vx = 0;
      key.vy = 0;
      key.desiredX = 0;
      key.desiredY = 0;
      key.tilt = 0;
      key.wanderTimer = rand(0.1, 0.5);

      drawKey(key);
      setPupils(key, 0, 0);
    });
  }

  function drawKey(key) {
    key.el.style.transform =
      `translate3d(${key.x.toFixed(2)}px, ${key.y.toFixed(2)}px, 0) ` +
      `rotate(${key.tilt.toFixed(2)}deg)`;

    const zIndex = 1 + Math.round(key.y);
    if (zIndex !== key.lastZ) {
      key.el.style.zIndex = String(zIndex);
      key.lastZ = zIndex;
    }
  }

  function setPupils(key, dx, dy) {
    key.el.style.setProperty('--px', `${dx.toFixed(2)}px`);
    key.el.style.setProperty('--py', `${dy.toFixed(2)}px`);
  }

  /**
   * Rozpycha klawisze na boki.
   * @param {{x:number, y:number}|null} origin punkt, od którego liczymy kierunek
   * @param {number} strength mnożnik prędkości
   */
  function burst(origin, strength = 1) {
    const baseSpeed = 30 + Number(el.speed.value) * 38;
    const centerX = origin ? origin.x : fieldW / 2;
    const centerY = origin ? origin.y : fieldH / 2;

    keys.forEach((key) => {
      const keyX = key.x + key.w / 2;
      const keyY = key.y + key.h / 2;
      let dx = keyX - centerX;
      let dy = keyY - centerY;
      let distance = Math.hypot(dx, dy);

      if (distance < 1) {
        const angle = rand(0, Math.PI * 2);
        dx = Math.cos(angle);
        dy = Math.sin(angle);
        distance = 1;
      }

      dx /= distance;
      dy /= distance;

      const speed = baseSpeed * rand(0.8, 1.7) * strength;
      key.vx = dx * speed + rand(-0.25, 0.25) * baseSpeed;
      key.vy = dy * speed + rand(-0.25, 0.25) * baseSpeed;
      key.desiredX = key.vx;
      key.desiredY = key.vy;
      key.wanderTimer = rand(0.2, 0.8);
    });
  }

  /* -------------------------------- Fizyka -------------------------------- */

  function updatePhysics(dt) {
    const speedValue = Number(el.speed.value);
    const chaosValue = Number(el.chaos.value);
    const baseSpeed = 30 + speedValue * 38; // 68 - 410 px/s
    const chaos = 0.08 + (chaosValue / 10) * 0.92;
    const turn = Math.min(1, (1.5 + chaos * 5) * dt);

    keys.forEach((key) => {
      key.wanderTimer -= dt;

      if (key.wanderTimer <= 0) {
        // Nowy kierunek "włóczęgi" — im większy chaos, tym częstsze zmiany.
        const angle = rand(0, Math.PI * 2);
        let magnitude = baseSpeed * key.speedMul * rand(0.55, 1.4);
        if (Math.random() < chaos * 0.3) magnitude *= 1.9; // nagłe szarpnięcie

        key.desiredX = Math.cos(angle) * magnitude;
        key.desiredY = Math.sin(angle) * magnitude;
        key.wanderTimer = rand(0.5, 2) * Math.max(0.35, 1.6 - chaos);
      }

      key.vx += (key.desiredX - key.vx) * turn;
      key.vy += (key.desiredY - key.vy) * turn;

      key.x += key.vx * dt;
      key.y += key.vy * dt;

      // Odbicia od ścian pola gry.
      if (key.x < PAD) {
        key.x = PAD;
        key.vx = Math.abs(key.vx) * 0.94;
        key.desiredX = Math.abs(key.desiredX);
        key.vy += rand(-1, 1) * 200 * chaos;
      } else if (key.x > maxX(key)) {
        key.x = maxX(key);
        key.vx = -Math.abs(key.vx) * 0.94;
        key.desiredX = -Math.abs(key.desiredX);
        key.vy += rand(-1, 1) * 200 * chaos;
      }

      if (key.y < PAD) {
        key.y = PAD;
        key.vy = Math.abs(key.vy) * 0.94;
        key.desiredY = Math.abs(key.desiredY);
        key.vx += rand(-1, 1) * 200 * chaos;
      } else if (key.y > maxY(key)) {
        key.y = maxY(key);
        key.vy = -Math.abs(key.vy) * 0.94;
        key.desiredY = -Math.abs(key.desiredY);
        key.vx += rand(-1, 1) * 200 * chaos;
      }

      key.tilt = clamp(key.vx * 0.018, -9, 9);
    });

    resolveKeyCollisions(chaos);

    keys.forEach((key) => {
      key.x = clamp(key.x, PAD, maxX(key));
      key.y = clamp(key.y, PAD, maxY(key));
      drawKey(key);
    });
  }

  /** Proste zderzenia klawisz–klawisz (przybliżenie prostokątami). */
  function resolveKeyCollisions(chaos) {
    const collideGap = Math.max(3, keySize * 0.06);

    for (let i = 0; i < keys.length; i += 1) {
      const a = keys[i];

      for (let j = i + 1; j < keys.length; j += 1) {
        const b = keys[j];
        const dx = b.x + b.w / 2 - (a.x + a.w / 2);
        const dy = b.y + b.h / 2 - (a.y + a.h / 2);
        const overlapX = (a.w + b.w) / 2 + collideGap - Math.abs(dx);
        const overlapY = (a.h + b.h) / 2 + collideGap - Math.abs(dy);

        if (overlapX <= 0 || overlapY <= 0) continue;

        if (overlapX < overlapY) {
          const direction = dx >= 0 ? 1 : -1;
          const push = overlapX / 2 + 0.2;

          a.x -= push * direction;
          b.x += push * direction;

          const velocityA = a.vx;
          a.vx = b.vx * 0.85;
          b.vx = velocityA * 0.85;
          a.desiredX = a.vx;
          b.desiredX = b.vx;
          a.vy += rand(-1, 1) * 90 * chaos;
          b.vy += rand(-1, 1) * 90 * chaos;
        } else {
          const direction = dy >= 0 ? 1 : -1;
          const push = overlapY / 2 + 0.2;

          a.y -= push * direction;
          b.y += push * direction;

          const velocityA = a.vy;
          a.vy = b.vy * 0.85;
          b.vy = velocityA * 0.85;
          a.desiredY = a.vy;
          b.desiredY = b.vy;
          a.vx += rand(-1, 1) * 90 * chaos;
          b.vx += rand(-1, 1) * 90 * chaos;
        }

        a.wanderTimer = Math.max(a.wanderTimer, 0.2);
        b.wanderTimer = Math.max(b.wanderTimer, 0.2);
      }
    }
  }

  function updateEyes() {
    keys.forEach((key) => {
      const speed = Math.hypot(key.vx, key.vy);

      if (speed < 4) {
        setPupils(key, 0, 0);
        return;
      }

      setPupils(key, (key.vx / speed) * 1.7, (key.vy / speed) * 1.4);
    });
  }

  /* ------------------------------- Działania ------------------------------ */

  function makeTask() {
    const op = pick(OPERATORS);
    let a = 1;
    let b = 1;
    let answer = 0;

    if (op === '+') {
      a = randInt(2, 9);
      b = randInt(2, 9);
      answer = a + b;
    } else if (op === '-') {
      a = randInt(4, 9);
      b = randInt(1, a - 1);
      answer = a - b;
    } else if (op === '×') {
      a = randInt(2, 9);
      b = randInt(2, 9);
      answer = a * b;
    } else {
      b = randInt(2, 6);
      const quotient = randInt(2, 9);
      a = b * quotient;
      answer = quotient;
    }

    // Gracz musi wcisnąć dokładnie te klawisze, w tej kolejności.
    const seq = [...String(a), op, ...String(b), '='];

    return {
      a,
      b,
      op,
      answer,
      seq,
      timeMax: TASK_BASE_TIME + seq.length * TASK_TIME_PER_KEY,
    };
  }

  function renderSeq() {
    if (!state.task) {
      el.seq.innerHTML = '<span class="token token--ghost">gotowi?</span>';
      return;
    }

    el.seq.innerHTML = state.task.seq
      .map((char, index) => {
        const classes = ['token'];

        if (index < state.typedCount) classes.push('token--done');
        else if (index === state.typedCount && state.phase !== 'resolved') {
          classes.push('token--next');
        }

        return `<span class="${classes.join(' ')}">${char}</span>`;
      })
      .join('');
  }

  function renderStats() {
    el.score.textContent = String(state.score);
    el.streak.textContent = String(state.streak);
    el.best.textContent = String(state.best);
  }

  function updateTimerBar() {
    const ratio = state.timeMax > 0 ? clamp(state.timeLeft / state.timeMax, 0, 1) : 0;

    el.timerBar.style.width = `${(ratio * 100).toFixed(2)}%`;
    el.timerBar.classList.toggle('is-warn', ratio <= 0.4 && ratio > 0.18);
    el.timerBar.classList.toggle('is-danger', ratio <= 0.18);
  }

  /* ------------------------------ Przebieg gry ---------------------------- */

  let pendingTimer = 0;
  let pendingToken = 0;

  function newTask() {
    state.task = makeTask();
    state.typedCount = 0;
    state.timeMax = state.task.timeMax;
    state.timeLeft = state.task.timeMax;

    el.result.textContent = '';
    el.result.classList.remove('is-visible', 'is-late');

    renderSeq();
    updateTimerBar();
  }

  function startGame() {
    state.phase = 'playing';
    hideOverlay();
    setPaused(false);

    lastTime = performance.now();
    newTask();
    burst(null, 1.2);
  }

  function resetGame() {
    pendingToken += 1;
    window.clearTimeout(pendingTimer);

    state.phase = 'intro';
    state.score = 0;
    state.streak = 0;
    state.task = null;
    state.typedCount = 0;
    state.timeLeft = 0;
    state.timeMax = 1;

    el.result.textContent = '';
    el.result.classList.remove('is-visible', 'is-late');
    el.timerBar.style.width = '100%';
    el.timerBar.classList.remove('is-warn', 'is-danger');
    setPaused(false);

    renderStats();
    renderSeq();
    arrangeCluster();
    updateOverlay('intro');
  }

  function finishTask() {
    const task = state.task;
    if (!task) return;

    state.phase = 'resolved';
    state.streak += 1;

    const timeBonus = Math.round(state.timeLeft * 8);
    const streakBonus = (state.streak - 1) * 15;
    const gained = 100 + timeBonus + streakBonus;

    state.score += gained;
    if (state.score > state.best) {
      state.best = state.score;
      writeBest(state.best);
    }

    renderStats();
    renderSeq();

    el.result.textContent = `= ${task.answer}`;
    el.result.classList.add('is-visible');

    popup(`+${gained}`);
    sfx.win();
    scheduleNextTask(850);
  }

  function failTask() {
    if (state.phase !== 'playing') return;

    const task = state.task;
    state.phase = 'resolved';
    state.streak = 0;
    state.score = Math.max(0, state.score - 25);

    renderStats();

    el.result.textContent = task ? `Koniec czasu · wynik ${task.answer}` : 'Koniec czasu';
    el.result.classList.add('is-visible', 'is-late');

    shakeCalc();
    sfx.fail();
    scheduleNextTask(1100);
  }

  function scheduleNextTask(delay) {
    pendingToken += 1;
    const token = pendingToken;

    window.clearTimeout(pendingTimer);
    pendingTimer = window.setTimeout(() => {
      if (token !== pendingToken || state.phase !== 'resolved') return;

      el.result.textContent = '';
      el.result.classList.remove('is-visible', 'is-late');

      state.phase = 'playing';
      newTask();
      burst(null, 0.8);
    }, delay);
  }

  function penalty(button) {
    state.streak = 0;
    state.score = Math.max(0, state.score - 10);
    state.timeLeft = Math.max(0.5, state.timeLeft - WRONG_KEY_TIME_PENALTY);

    renderStats();
    updateTimerBar();
    pulse(button, 'is-bad');
    shakeCalc();
    sfx.bad();
  }

  function onKeyPress(char, button) {
    if (state.phase !== 'playing' || !state.task) return;

    ensureAudio();

    if (char === 'C') {
      // Klawisz C nie jest częścią działań — straszy pozostałe klawisze.
      const cKey = keyMap.get('C');
      const origin = cKey ? { x: cKey.x + cKey.w / 2, y: cKey.y + cKey.h / 2 } : null;
      burst(origin, 1.25 + Number(el.chaos.value) * 0.06);
      pulse(button, 'is-special');
      sfx.scare();
      return;
    }

    const expected = state.task.seq[state.typedCount];

    if (char === expected) {
      state.typedCount += 1;
      pulse(button, 'is-good');
      sfx.tap(state.typedCount);

      if (state.typedCount >= state.task.seq.length) finishTask();
      else renderSeq();

      return;
    }

    penalty(button);
  }

  /* -------------------------------- Efekty --------------------------------- */

  function pulse(element, className) {
    element.classList.remove('is-good', 'is-bad', 'is-special');
    void element.offsetWidth;
    element.classList.add(className);

    window.clearTimeout(element._pulseTimer);
    element._pulseTimer = window.setTimeout(() => {
      element.classList.remove(className);
    }, 340);
  }

  function shakeCalc() {
    el.calc.classList.remove('is-shake');
    void el.calc.offsetWidth;
    el.calc.classList.add('is-shake');

    window.clearTimeout(shakeTimer);
    shakeTimer = window.setTimeout(() => el.calc.classList.remove('is-shake'), 320);
  }

  function popup(text) {
    const node = document.createElement('div');
    node.className = 'popup';
    node.textContent = text;
    el.field.appendChild(node);

    window.setTimeout(() => node.remove(), 950);
  }

  /* ------------------------------- Nakładki -------------------------------- */

  function updateOverlay(mode) {
    if (mode === 'intro') {
      el.overlayTitle.textContent = 'Klawisze uciekły!';
      el.overlayText.textContent =
        'Klawisze kalkulatora dostały nóżki i rozbiegły się po ekranie. ' +
        'Wyklikaj działanie z wyświetlacza — klawisze wciskaj w kolejności i na końcu zatwierdź „=”. ' +
        'Suwakami ustaw tempo oraz chaos rozbiegania. Klawisz C straszy uciekinierów.';
      el.overlayBtn.textContent = 'Zaczynamy';
      el.overlay.hidden = false;
      return;
    }

    if (mode === 'pause') {
      el.overlayTitle.textContent = 'Pauza';
      el.overlayText.textContent = 'Klawisze przysiadły na chwilę. Wróć, kiedy będziesz gotów.';
      el.overlayBtn.textContent = 'Wznów';
      el.overlay.hidden = false;
      return;
    }

    el.overlay.hidden = true;
  }

  function hideOverlay() {
    el.overlay.hidden = true;
  }

  function setPaused(paused) {
    el.pauseBtn.classList.toggle('is-paused', paused);
    el.pauseBtn.setAttribute('aria-label', paused ? 'Wznów' : 'Pauza');
    el.pauseBtn.title = paused ? 'Wznów' : 'Pauza';
  }

  function togglePause() {
    if (state.phase === 'playing') {
      state.phase = 'paused';
      setPaused(true);
      updateOverlay('pause');
    } else if (state.phase === 'paused') {
      state.phase = 'playing';
      setPaused(false);
      hideOverlay();
      lastTime = performance.now();
    }
  }

  /* ------------------------------- Sterowanie ------------------------------ */

  function setStepDuration() {
    const value = Number(el.speed.value);
    const duration = clamp(0.72 - value * 0.05, 0.2, 0.7);
    el.field.style.setProperty('--step', `${duration.toFixed(2)}s`);
  }

  function handleSpeedInput() {
    const value = Number(el.speed.value);
    el.speedLabel.textContent = `${value} · ${SPEED_LABELS[value]}`;
    setStepDuration();
  }

  function handleChaosInput() {
    const value = Number(el.chaos.value);
    el.chaosLabel.textContent = `${value} · ${CHAOS_LABELS[value]}`;
  }

  function toggleSound() {
    soundOn = !soundOn;
    el.soundBtn.classList.toggle('is-off', !soundOn);
    el.soundBtn.setAttribute('aria-pressed', String(soundOn));
    el.soundBtn.setAttribute('aria-label', soundOn ? 'Wycisz dźwięk' : 'Włącz dźwięk');
    el.soundBtn.title = soundOn ? 'Wycisz dźwięk' : 'Włącz dźwięk';
  }

  function handleOverlayAction() {
    ensureAudio();

    if (state.phase === 'intro') startGame();
    else if (state.phase === 'paused') togglePause();
  }

  let resizeQueued = false;

  function handleResize() {
    if (resizeQueued) return;
    resizeQueued = true;

    window.requestAnimationFrame(() => {
      resizeQueued = false;
      measure();
      if (state.phase === 'intro') arrangeCluster();
    });
  }

  function bindEvents() {
    el.speed.addEventListener('input', handleSpeedInput);
    el.chaos.addEventListener('input', handleChaosInput);
    el.pauseBtn.addEventListener('click', togglePause);
    el.resetBtn.addEventListener('click', resetGame);
    el.soundBtn.addEventListener('click', toggleSound);
    el.overlayBtn.addEventListener('click', handleOverlayAction);

    window.addEventListener('resize', handleResize);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.phase === 'playing') togglePause();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') togglePause();
    });
  }

  /* --------------------------------- Pętla --------------------------------- */

  function tickTimer(dt) {
    state.timeLeft = Math.max(0, state.timeLeft - dt);
    updateTimerBar();

    if (state.timeLeft <= 0) failTask();
  }

  function loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    frameCount += 1;

    if (state.phase === 'playing') {
      updatePhysics(dt);
      tickTimer(dt);

      if (frameCount % 6 === 0) updateEyes();
    }

    window.requestAnimationFrame(loop);
  }

  /* --------------------------------- Start --------------------------------- */

  function init() {
    buildKeys();
    measure();
    arrangeCluster();

    renderStats();
    handleSpeedInput();
    handleChaosInput();
    renderSeq();
    updateOverlay('intro');

    el.timerBar.style.width = '100%';
    bindEvents();

    lastTime = performance.now();
    window.requestAnimationFrame(loop);
  }

  init();
})();
