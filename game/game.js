'use strict';
/* Dockside Strikers — a 5v5 top-down arcade soccer game.
   Original game written for make.fun's "Make the best soccer game" bounty.
   No libraries, no network: one canvas, WebAudio bleeps, plain JS. */

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 960, H = 600;

// ---- pitch geometry -------------------------------------------------------
const PITCH = { x: 46, y: 84, w: 868, h: 432 };
const GOAL_MOUTH = 118;          // height of the goal opening
const GOAL_DEPTH = 30;           // how deep the net sits behind the line
const MID_Y = PITCH.y + PITCH.h / 2;
const MATCH_LEN = 120;           // seconds on the clock

// ---- teams ---------------------------------------------------------------
const FOXES = { name: 'Harbor Foxes', short: 'FOX', color: '#0fb5a3', dark: '#0a7d71', trim: '#e8fff9' };
const ROVERS = { name: 'Ember Rovers', short: 'EMB', color: '#f97316', dark: '#b45309', trim: '#fff3e6' };

// ---- match state ----------------------------------------------------------
let state = 'title';             // title | kickoff | play | goal | fulltime | paused
let stateT = 0;                  // seconds spent in the current state
let clock = MATCH_LEN;
let score = { fox: 0, rov: 0 };
let goalScorer = null;           // 'fox' | 'rov' while the goal banner shows
let pausedFrom = 'play';
let muted = false;
let shotMode = null;             // ?shot=kickoff|play|goal|end (deterministic scenes)
let shake = 0;

const ball = { x: 480, y: 300, vx: 0, vy: 0, r: 8, carrier: null, looseT: 0 };
let players = [];
let particles = [];
let crowd = [];                  // static crowd dots in the stands
let controlled = null;           // the Fox the human drives
let shootCharge = 0;             // seconds Space has been held
let tackleCd = 0;

function mkPlayer(team, role, num, hx, hy) {
  return {
    team, role, num,
    x: hx, y: hy, vx: 0, vy: 0,
    home: { x: hx, y: hy },
    face: team === FOXES ? 1 : -1,   // Foxes attack right, Rovers attack left
    stamina: 100, speed: 168,
    kickCd: 0, hasBall: false,
  };
}

function buildTeams() {
  players = [];
  const cy = MID_Y;
  // Foxes (left, attack right): GK, 2 defenders, 1 mid, 1 striker.
  players.push(mkPlayer(FOXES, 'GK', 1, PITCH.x + 26, cy));
  players.push(mkPlayer(FOXES, 'DEF', 2, PITCH.x + 150, cy - 110));
  players.push(mkPlayer(FOXES, 'DEF', 3, PITCH.x + 150, cy + 110));
  players.push(mkPlayer(FOXES, 'MID', 8, PITCH.x + 330, cy));
  players.push(mkPlayer(FOXES, 'STK', 9, PITCH.x + 470, cy));
  // Rovers (right, attack left), mirrored.
  players.push(mkPlayer(ROVERS, 'GK', 1, PITCH.x + PITCH.w - 26, cy));
  players.push(mkPlayer(ROVERS, 'DEF', 2, PITCH.x + PITCH.w - 150, cy - 110));
  players.push(mkPlayer(ROVERS, 'DEF', 3, PITCH.x + PITCH.w - 150, cy + 110));
  players.push(mkPlayer(ROVERS, 'MID', 8, PITCH.x + PITCH.w - 330, cy));
  players.push(mkPlayer(ROVERS, 'STK', 9, PITCH.x + PITCH.w - 470, cy));
  controlled = players[4];
}

function resetPositions(kickoffTeam) {
  buildTeams();
  ball.x = PITCH.x + PITCH.w / 2; ball.y = MID_Y; ball.vx = 0; ball.vy = 0;
  ball.carrier = null; ball.looseT = 0;
  particles = [];
  const kicker = kickoffTeam === FOXES ? players[4] : players[9];
  ball.x = kicker.x + (kickoffTeam === FOXES ? 16 : -16);
  ball.y = kicker.y;
  controlled = players[4];
}

// ---- crowd ----------------------------------------------------------------
(function seedCrowd() {
  let s = 20261207;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const palette = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#e5e7eb', '#a78bfa'];
  for (let i = 0; i < 520; i++) {
    const top = rnd() < 0.5;
    crowd.push({
      x: 20 + rnd() * (W - 40),
      y: top ? 8 + rnd() * 52 : H - 58 + rnd() * 50,
      c: palette[(rnd() * palette.length) | 0],
      ph: rnd() * Math.PI * 2,
      amp: 1 + rnd() * 2.5,
    });
  }
})();

// ---- input ----------------------------------------------------------------
const keys = {};
const mouse = { x: 0, y: 0, down: false };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ') shootCharge = 0.0001;           // start charging a shot
  if (e.key === 'Enter' && state === 'title') startMatch();
  if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape') && (state === 'play' || state === 'paused')) togglePause();
  if ((e.key === 'r' || e.key === 'R') && state === 'fulltime') startMatch();
  if (e.key === 'm' || e.key === 'M') muted = !muted;
  if (e.key === 'Tab' && state === 'play') { e.preventDefault(); cycleControl(); }
});
addEventListener('keyup', (e) => {
  keys[e.key.toLowerCase()] = false;
  if (e.key === ' ' && shootCharge > 0) { shoot(); shootCharge = 0; }
});
cv.addEventListener('mousemove', (e) => {
  const r = cv.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (W / r.width);
  mouse.y = (e.clientY - r.top) * (H / r.height);
});
cv.addEventListener('mousedown', (e) => {
  mouse.down = true;
  ensureAudio();
  if (state === 'title') { startMatch(); return; }
  if (state === 'fulltime') { startMatch(); return; }
  if (state !== 'play') return;
  const r = cv.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (W / r.width);
  mouse.y = (e.clientY - r.top) * (H / r.height);
  if (ball.carrier && ball.carrier.team === FOXES) passToward(mouse.x, mouse.y);
  else switchToNearest(mouse.x, mouse.y);   // click to take control near the ball
});
addEventListener('mouseup', () => { mouse.down = false; });

// ---- sound (WebAudio, synthesized — no audio files) -------------------------
let AC = null;
function ensureAudio() {
  try {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') void AC.resume();
  } catch (_) { AC = null; }
}
function tone(freq, dur, type, vol, slideTo) {
  if (!AC || muted) return;
  try {
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, AC.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, AC.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.12, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination);
    o.start(); o.stop(AC.currentTime + dur);
  } catch (_) { /* audio is decoration; never break the game */ }
}
function noiseBurst(dur, vol) {
  if (!AC || muted) return;
  try {
    const len = Math.floor(AC.sampleRate * dur);
    const buf = AC.createBuffer(1, len, AC.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = AC.createBufferSource(); src.buffer = buf;
    const g = AC.createGain(); g.gain.value = vol || 0.15;
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900;
    src.connect(f).connect(g).connect(AC.destination); src.start();
  } catch (_) { /* ignore */ }
}
const sfx = {
  kick() { tone(150, 0.09, 'triangle', 0.2, 60); noiseBurst(0.05, 0.08); },
  whistle(n) {
    if (!AC || muted) return;
    for (let i = 0; i < (n || 1); i++) setTimeout(() => tone(2350, 0.22, 'square', 0.05), i * 260);
  },
  goal() {
    noiseBurst(0.9, 0.22);
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.12), i * 110));
  },
  click() { tone(660, 0.05, 'sine', 0.08); },
};

// ---- helpers ---------------------------------------------------------------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const oppGoalX = (team) => (team === FOXES ? PITCH.x + PITCH.w : PITCH.x);
const ownGoalX = (team) => (team === FOXES ? PITCH.x : PITCH.x + PITCH.w);
function goalCenter(team) { return { x: oppGoalX(team), y: MID_Y }; }

function burst(x, y, n, colors, speed, life) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.3 + Math.random() * 0.7) * (speed || 160);
    particles.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60,
      life: (life || 0.9) * (0.6 + Math.random() * 0.8), max: 1,
      c: colors[(Math.random() * colors.length) | 0], size: 2 + Math.random() * 4, grav: 320,
    });
  }
}
function confetti() {
  const colors = ['#fbbf24', '#f472b6', '#34d399', '#60a5fa', '#f87171', '#e5e7eb'];
  for (let i = 0; i < 26; i++) {
    particles.push({
      x: 60 + Math.random() * (W - 120), y: -10 - Math.random() * 60,
      vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 90,
      life: 2.2 + Math.random(), max: 2.2,
      c: colors[(Math.random() * colors.length) | 0], size: 3 + Math.random() * 4, grav: 26,
    });
  }
}

// ---- player control ---------------------------------------------------------
function cycleControl() {
  const foxes = players.filter((p) => p.team === FOXES && p.role !== 'GK');
  const i = foxes.indexOf(controlled);
  controlled = foxes[(i + 1) % foxes.length];
  sfx.click();
}
function switchToNearest(x, y) {
  let best = null, bd = 1e9;
  for (const p of players) {
    if (p.team !== FOXES || p.role === 'GK') continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) { bd = d; best = p; }
  }
  if (best) { controlled = best; sfx.click(); }
}

function shoot() {
  const p = controlled;
  if (state !== 'play' || !p || ball.carrier !== p) return;
  const g = goalCenter(FOXES);
  // Aim at the far post from the keeper: up if the keeper is low, down if high.
  const gk = players.find((q) => q.team === ROVERS && q.role === 'GK');
  const aimY = g.y + (gk.y > MID_Y ? -GOAL_MOUTH * 0.32 : GOAL_MOUTH * 0.32);
  const dx = g.x - p.x, dy = aimY - p.y, d = Math.hypot(dx, dy) || 1;
  const power = 430 + Math.min(shootCharge, 0.45) * 1500;
  ball.vx = (dx / d) * power; ball.vy = (dy / d) * power;
  ball.carrier = null; p.hasBall = false; p.kickCd = 0.35;
  ball.looseT = 0.15;
  sfx.kick(); shake = 4;
  burst(ball.x, ball.y, 6, ['#ffffff', '#d1fae5'], 90, 0.4);
}

function passToward(tx, ty) {
  const p = controlled;
  if (state !== 'play' || !p || ball.carrier !== p) return;
  // Best team-mate roughly in the clicked direction.
  let best = null, bestScore = -1e9;
  const dx = tx - p.x, dy = ty - p.y, dl = Math.hypot(dx, dy) || 1;
  for (const q of players) {
    if (q.team !== FOXES || q === p) continue;
    const qx = q.x - p.x, qy = q.y - p.y, ql = Math.hypot(qx, qy) || 1;
    const align = (dx * qx + dy * qy) / (dl * ql);
    const s = align * 2 - ql / 700;
    if (s > bestScore) { bestScore = s; best = q; }
  }
  if (!best || bestScore < -0.4) { // no good option: knock it toward the click point
    ball.vx = (dx / dl) * 300; ball.vy = (dy / dl) * 300;
  } else {
    const lead = 0.28;
    const px = best.x + best.vx * lead, py = best.y + best.vy * lead;
    const ddx = px - ball.x, ddy = py - ball.y, ddl = Math.hypot(ddx, ddy) || 1;
    const power = clamp(ddl * 2.6, 260, 640);
    ball.vx = (ddx / ddl) * power; ball.vy = (ddy / ddl) * power;
  }
  ball.carrier = null; p.hasBall = false; p.kickCd = 0.3;
  ball.looseT = 0.12;
  sfx.kick();
}

// ---- match flow -------------------------------------------------------------
function startMatch() {
  score = { fox: 0, rov: 0 };
  clock = MATCH_LEN;
  resetPositions(FOXES);
  state = 'kickoff'; stateT = 0;
  ensureAudio(); sfx.whistle(1);
}
function startKickoff(team) {
  resetPositions(team);
  state = 'kickoff'; stateT = 0;
  sfx.whistle(1);
}
function onGoal(team) {
  if (team === FOXES) score.fox++; else score.rov++;
  goalScorer = team === FOXES ? 'fox' : 'rov';
  state = 'goal'; stateT = 0;
  ball.vx = 0; ball.vy = 0; ball.carrier = null;
  confetti(); sfx.goal(); sfx.whistle(1); shake = 7;
  burst(ball.x, ball.y, 30, ['#fbbf24', '#ffffff', '#f472b6'], 260, 1.1);
}
function fullTime() {
  state = 'fulltime'; stateT = 0;
  sfx.whistle(3);
  if (score.fox !== score.rov) confetti();
}
function togglePause() {
  if (state === 'play') { pausedFrom = 'play'; state = 'paused'; }
  else if (state === 'paused') { state = pausedFrom; }
}

// ---- physics ----------------------------------------------------------------
function stepBall(dt) {
  if (ball.carrier) {
    const c = ball.carrier;
    ball.x = c.x + c.face * 15;
    ball.y = c.y + 4;
    ball.vx = c.vx; ball.vy = c.vy;
    return;
  }
  ball.x += ball.vx * dt; ball.y += ball.vy * dt;
  const fr = Math.pow(0.42, dt);            // rolling friction
  ball.vx *= fr; ball.vy *= fr;
  if (Math.hypot(ball.vx, ball.vy) < 6) { ball.vx = 0; ball.vy = 0; }

  const top = PITCH.y, bot = PITCH.y + PITCH.h, left = PITCH.x, right = PITCH.x + PITCH.w;
  // Top / bottom walls always bounce.
  if (ball.y - ball.r < top) { ball.y = top + ball.r; ball.vy = Math.abs(ball.vy) * 0.62; }
  if (ball.y + ball.r > bot) { ball.y = bot - ball.r; ball.vy = -Math.abs(ball.vy) * 0.62; }
  // Goal lines: bounce unless the ball is inside the mouth — then it is a goal.
  const inMouth = Math.abs(ball.y - MID_Y) < GOAL_MOUTH / 2 - 2;
  if (ball.x - ball.r < left) {
    if (inMouth && ball.x < left - 2) return onGoal(ROVERS);
    ball.x = left + ball.r; ball.vx = Math.abs(ball.vx) * 0.62;
  }
  if (ball.x + ball.r > right) {
    if (inMouth && ball.x > right + 2) return onGoal(FOXES);
    ball.x = right - ball.r; ball.vx = -Math.abs(ball.vx) * 0.62;
  }
  // Inside the net: trap the ball so it does not bounce back out.
  if (ball.x < left - 2 || ball.x > right + 2) { ball.vx *= 0.9; ball.vy *= 0.9; }
}

function nearestToBall(team, exclude) {
  let best = null, bd = 1e9;
  for (const p of players) {
    if (p.team !== team || p === exclude) continue;
    const d = dist(p, ball);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

function stepPlayers(dt) {
  const carrier = ball.carrier;
  const foxHas = carrier && carrier.team === FOXES;
  const rovHas = carrier && carrier.team === ROVERS;
  for (const p of players) {
    p.kickCd = Math.max(0, p.kickCd - dt);
    let tx = p.home.x, ty = p.home.y, sp = p.speed;
    const isControlled = p === controlled && state === 'play';

    if (isControlled) {
      // Human: arrows / WASD, Shift to sprint on stamina.
      let ix = 0, iy = 0;
      if (keys['arrowleft'] || keys['a']) ix -= 1;
      if (keys['arrowright'] || keys['d']) ix += 1;
      if (keys['arrowup'] || keys['w']) iy -= 1;
      if (keys['arrowdown'] || keys['s']) iy += 1;
      const l = Math.hypot(ix, iy) || 1;
      const sprint = (keys['shift']) && p.stamina > 1 && (ix || iy);
      sp = sprint ? p.speed * 1.45 : p.speed;
      if (sprint) p.stamina = Math.max(0, p.stamina - 34 * dt);
      else p.stamina = Math.min(100, p.stamina + 16 * dt);
      if (carrier === p) sp *= 0.86;          // dribbling is slower than running
      p.vx = (ix / l) * sp; p.vy = (iy / l) * sp;
      if (ix || iy) p.face = ix !== 0 ? Math.sign(ix) : p.face;
    } else if (p.role === 'GK') {
      // Keeper: shuffle along the goal line tracking the ball, rush out when it is close.
      const gx = ownGoalX(p.team) + (p.team === FOXES ? 14 : -14);
      const dBall = dist(p, ball);
      if (dBall < 150 && Math.abs(ball.x - gx) < 170) { tx = ball.x; ty = ball.y; sp = p.speed * 1.15; }
      else { tx = gx; ty = clamp(ball.y, MID_Y - 62, MID_Y + 62); sp = p.speed * 0.9; }
      steer(p, tx, ty, sp, dt);
    } else if (carrier === p) {
      // Dribble at the goal; shoot when close, pass when crowded.
      const g = goalCenter(p.team);
      const dGoal = Math.hypot(g.x - p.x, g.y - p.y);
      const gk = players.find((q) => q.team !== p.team && q.role === 'GK');
      const aimY = g.y + (gk.y > MID_Y ? -GOAL_MOUTH * 0.3 : GOAL_MOUTH * 0.3);
      if (dGoal < 250 && p.kickCd <= 0) {
        const dx = g.x - p.x, dy = aimY - p.y, d = Math.hypot(dx, dy) || 1;
        const power = 520 + Math.random() * 220;
        ball.vx = (dx / d) * power; ball.vy = (dy / d) * power;
        ball.carrier = null; p.hasBall = false; p.kickCd = 0.6; ball.looseT = 0.15;
        sfx.kick();
      } else {
        tx = g.x; ty = aimY; sp = p.speed * 0.92;
        steer(p, tx, ty, sp, dt);
        // Crowded carrier sometimes lays it off to a team-mate.
        const near = players.filter((q) => q.team !== p.team && dist(q, p) < 46).length;
        if (near >= 2 && Math.random() < dt * 1.4) aiPass(p);
      }
    } else if ((foxHas && p.team === FOXES) || (rovHas && p.team === ROVERS)) {
      // Attacking support: push up-field, spread out from the carrier.
      const fwd = p.team === FOXES ? 1 : -1;
      tx = p.home.x + fwd * 150 + (ball.x - (PITCH.x + PITCH.w / 2)) * 0.22;
      ty = clamp(p.home.y + (ball.y - MID_Y) * 0.3, PITCH.y + 30, PITCH.y + PITCH.h - 30);
      steer(p, tx, ty, sp * 0.85, dt);
    } else if ((rovHas && p.team === FOXES) || (foxHas && p.team === ROVERS)) {
      // Defending: nearest two press the ball, the rest drop goal-side.
      const chaser = nearestToBall(p.team);
      const second = [...players].filter((q) => q.team === p.team && q !== chaser && q.role !== 'GK')
        .sort((a, b) => dist(a, ball) - dist(b, ball))[0];
      if (p === chaser || p === second) { tx = ball.x; ty = ball.y; sp = p.speed * 1.02; }
      else {
        const fwd = p.team === FOXES ? -1 : 1;
        tx = p.home.x + fwd * 60; ty = clamp(p.home.y * 0.7 + ball.y * 0.3, PITCH.y + 30, PITCH.y + PITCH.h - 30);
      }
      steer(p, tx, ty, sp, dt);
    } else {
      // Loose ball: nearest player on each side chases it.
      const chaser = nearestToBall(p.team);
      if (p === chaser && ball.looseT <= 0) { tx = ball.x + ball.vx * 0.12; ty = ball.y + ball.vy * 0.12; sp = p.speed * 1.05; }
      steer(p, tx, ty, sp, dt);
    }

    p.x += p.vx * dt; p.y += p.vy * dt;   // AI steering set vx/vy above; the human's keys did too.
    // Keep players on the pitch (keepers may step a little into their net).
    const m = p.role === 'GK' ? 26 : 12;
    p.x = clamp(p.x, PITCH.x - m, PITCH.x + PITCH.w + m);
    p.y = clamp(p.y, PITCH.y + 10, PITCH.y + PITCH.h - 10);
  }

  // Ball pickup / tackle.
  if (!ball.carrier && ball.looseT <= 0) {
    for (const p of players) {
      if (p.kickCd > 0) continue;
      if (dist(p, ball) < 17) {
        ball.carrier = p; p.hasBall = true;
        if (Math.hypot(ball.vx, ball.vy) > 240) { sfx.kick(); burst(ball.x, ball.y, 4, ['#ffffff'], 70, 0.3); }
        break;
      }
    }
  } else if (ball.carrier) {
    tackleCd -= dt;
    const c = ball.carrier;
    for (const p of players) {
      if (p.team === c.team || p === c) continue;
      if (dist(p, c) < 15 && tackleCd <= 0) {
        tackleCd = 0.55;
        if (Math.random() < 0.45) {   // poke it loose
          ball.carrier = null; c.hasBall = false;
          const a = Math.atan2(ball.y - p.y, ball.x - p.x);
          ball.vx = Math.cos(a) * 190; ball.vy = Math.sin(a) * 190;
          ball.looseT = 0.2;
          burst(ball.x, ball.y, 5, ['#fef08a'], 80, 0.35);
        }
        break;
      }
    }
  }
  ball.looseT = Math.max(0, ball.looseT - dt);
}

function steer(p, tx, ty, sp, dt) {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d < 6) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const want = Math.min(sp, d * 4);
  p.vx = (dx / d) * want; p.vy = (dy / d) * want;
  if (Math.abs(dx) > 4) p.face = Math.sign(dx);
}

function aiPass(p) {
  // Lay it off to the most open team-mate up-field.
  const fwd = p.team === FOXES ? 1 : -1;
  let best = null, bs = -1e9;
  for (const q of players) {
    if (q.team !== p.team || q === p) continue;
    const open = Math.min(...players.filter((o) => o.team !== p.team).map((o) => dist(o, q)));
    const s = open + (q.x - p.x) * fwd * 0.4;
    if (s > bs) { bs = s; best = q; }
  }
  if (!best) return;
  const dx = best.x - ball.x, dy = best.y - ball.y, d = Math.hypot(dx, dy) || 1;
  const power = clamp(d * 2.4, 240, 560);
  ball.vx = (dx / d) * power; ball.vy = (dy / d) * power;
  ball.carrier = null; p.hasBall = false; p.kickCd = 0.4; ball.looseT = 0.12;
}

// ---- rendering --------------------------------------------------------------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCrowd(t) {
  for (const c of crowd) {
    const bounce = state === 'goal' ? Math.abs(Math.sin(t * 6 + c.ph)) * c.amp * 2.4 : Math.sin(t * 2 + c.ph) * 0.6;
    ctx.fillStyle = c.c;
    ctx.fillRect(c.x, c.y - bounce, 5, 5);
  }
}

function drawPitch() {
  // Grass with mowing stripes.
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 ? '#2f9e44' : '#2b8f3e';
    ctx.fillRect(PITCH.x + (i * PITCH.w) / 10, PITCH.y, PITCH.w / 10 + 1, PITCH.h);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  // Halfway line + centre circle + spot.
  ctx.beginPath();
  ctx.moveTo(PITCH.x + PITCH.w / 2, PITCH.y);
  ctx.lineTo(PITCH.x + PITCH.w / 2, PITCH.y + PITCH.h);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(PITCH.x + PITCH.w / 2, MID_Y, 62, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(PITCH.x + PITCH.w / 2, MID_Y, 4, 0, Math.PI * 2); ctx.fill();
  // Penalty boxes + six-yard boxes + penalty spots.
  for (const side of [0, 1]) {
    const x0 = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(Math.min(x0, x0 + dir * 130), MID_Y - 110, 130, 220);
    ctx.strokeRect(Math.min(x0, x0 + dir * 52), MID_Y - 62, 52, 124);
    ctx.beginPath();
    ctx.arc(x0 + dir * 92, MID_Y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.arc(x0 + dir * 130, MID_Y - 78, 46, side === 0 ? -0.93 : Math.PI - 0.93, side === 0 ? 0.93 : Math.PI + 0.93);
    ctx.stroke();
    // Corner arcs.
    const cx = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    ctx.beginPath();
    ctx.arc(cx, PITCH.y, 14, side === 0 ? 0 : Math.PI / 2, side === 0 ? Math.PI / 2 : Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, PITCH.y + PITCH.h, 14, side === 0 ? -Math.PI / 2 : Math.PI, side === 0 ? 0 : -Math.PI / 2);
    ctx.stroke();
  }
  // Goals: posts + net mesh behind each line.
  for (const side of [0, 1]) {
    const x0 = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? -1 : 1;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x0 + (dir < 0 ? -GOAL_DEPTH : 0), MID_Y - GOAL_MOUTH / 2, GOAL_DEPTH, GOAL_MOUTH);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x0 + dir * (GOAL_DEPTH * i) / 4, MID_Y - GOAL_MOUTH / 2);
      ctx.lineTo(x0 + dir * (GOAL_DEPTH * i) / 4, MID_Y + GOAL_MOUTH / 2);
      ctx.stroke();
    }
    for (let i = 1; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(x0, MID_Y - GOAL_MOUTH / 2 + (GOAL_MOUTH * i) / 6);
      ctx.lineTo(x0 + dir * GOAL_DEPTH, MID_Y - GOAL_MOUTH / 2 + (GOAL_MOUTH * i) / 6);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.fillRect(x0 - 3, MID_Y - GOAL_MOUTH / 2 - 4, 6, 8);
    ctx.fillRect(x0 - 3, MID_Y + GOAL_MOUTH / 2 - 4, 6, 8);
  }
}

function drawPlayers(t) {
  const order = [...players].sort((a, b) => a.y - b.y);
  for (const p of order) {
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 11, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
    // Body.
    ctx.fillStyle = p.team.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = p.team.dark;
    ctx.stroke();
    // Shirt number.
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), p.x, p.y + 0.5);
    // Facing tick.
    ctx.fillStyle = p.team.trim;
    ctx.beginPath(); ctx.arc(p.x + p.face * 10, p.y - 4, 2.6, 0, Math.PI * 2); ctx.fill();
    // Controlled marker: ring + YOU tag + stamina bar.
    if (p === controlled && (state === 'play' || state === 'kickoff')) {
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 18 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.fillText('YOU', p.x, p.y - 27);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRect(p.x - 18, p.y + 20, 36, 5, 2.5); ctx.fill();
      ctx.fillStyle = p.stamina > 25 ? '#4ade80' : '#f87171';
      roundRect(p.x - 18, p.y + 20, 36 * (p.stamina / 100), 5, 2.5); ctx.fill();
    }
  }
}

function drawBall() {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(ball.x + 2, ball.y + 7, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath(); ctx.arc(ball.x, ball.y, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x - 5, ball.y - 4, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x + 5, ball.y - 4, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x - 5, ball.y + 4, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x + 5, ball.y + 4, 1.4, 0, Math.PI * 2); ctx.fill();
}

function drawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) { particles.splice(i, 1); continue; }
    pt.vy += pt.grav * dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    ctx.globalAlpha = clamp(pt.life / pt.max, 0, 1);
    ctx.fillStyle = pt.c;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;
}

function fmtClock(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function drawScoreboard() {
  ctx.fillStyle = '#0f172a';
  roundRect(W / 2 - 300, 8, 600, 52, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
  // Team chips.
  ctx.fillStyle = FOXES.color; roundRect(W / 2 - 288, 18, 150, 32, 7); ctx.fill();
  ctx.fillStyle = ROVERS.color; roundRect(W / 2 + 138, 18, 150, 32, 7); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('HARBOR FOXES', W / 2 - 213, 34);
  ctx.fillText('EMBER ROVERS', W / 2 + 213, 34);
  // Score + clock.
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(`${score.fox}  –  ${score.rov}`, W / 2, 30);
  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(state === 'fulltime' ? 'FULL-TIME' : fmtClock(Math.max(0, clock)), W / 2, 51);
  // Sound state, tucked under the bar so it never collides with the team chips.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(muted ? 'M — sound off' : 'M — sound on', W - 14, 72);
}

function drawHint() {
  if (state !== 'play') return;
  const hint = 'WASD / arrows — move · SHIFT — sprint · SPACE (hold) — shoot · CLICK — pass / switch player · TAB — switch · P — pause';
  ctx.font = '12px system-ui, sans-serif';
  const w = ctx.measureText(hint).width;
  ctx.fillStyle = 'rgba(2,6,23,0.62)';
  roundRect(W / 2 - w / 2 - 12, H - 26, w + 24, 20, 10); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(hint, W / 2, H - 15);
}

function banner(title, sub, color) {
  ctx.fillStyle = 'rgba(2,6,23,0.72)';
  ctx.fillRect(0, H / 2 - 74, W, 148);
  ctx.fillStyle = color || '#fde047';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(title, W / 2, H / 2 - 22);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(sub, W / 2, H / 2 + 26);
}

function drawOverlay(t) {
  if (state === 'title') {
    ctx.fillStyle = 'rgba(2,6,23,0.66)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 58px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DOCKSIDE STRIKERS', W / 2, 178);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('5-a-side arcade soccer under the harbour lights', W / 2, 222);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText('Harbor Foxes  vs  Ember Rovers  ·  2-minute match  ·  most goals wins', W / 2, 258);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('Move — WASD or arrow keys      Sprint — SHIFT (uses stamina)', W / 2, 316);
    ctx.fillText('Shoot — hold SPACE, release to strike      Pass — CLICK toward a team-mate', W / 2, 342);
    ctx.fillText('Switch player — TAB or CLICK near a team-mate      Pause — P      Mute — M', W / 2, 368);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 22px system-ui, sans-serif';
    const pulse = 0.65 + Math.sin(t * 4) * 0.35;
    ctx.globalAlpha = pulse;
    ctx.fillText('Press ENTER or CLICK to kick off', W / 2, 436);
    ctx.globalAlpha = 1;
  } else if (state === 'kickoff') {
    banner('KICK-OFF', stateT < 0.6 ? 'Harbor Foxes to start' : 'First to the ball wins it', '#f8fafc');
  } else if (state === 'goal') {
    const name = goalScorer === 'fox' ? 'HARBOR FOXES SCORE!' : 'EMBER ROVERS SCORE!';
    banner('GOAL!', `${name}   ·   Foxes ${score.fox} – ${score.rov} Rovers`, goalScorer === 'fox' ? '#2dd4bf' : '#fb923c');
  } else if (state === 'paused') {
    banner('PAUSED', 'Press P or ESC to resume', '#f8fafc');
  } else if (state === 'fulltime') {
    const winner = score.fox > score.rov ? 'HARBOR FOXES WIN!'
      : score.rov > score.fox ? 'EMBER ROVERS WIN!' : 'IT’S A DRAW!';
    banner('FULL-TIME', `${winner}   Foxes ${score.fox} – ${score.rov} Rovers`, '#fde047');
    ctx.fillStyle = '#f8fafc';
    ctx.font = '16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const pulse = 0.65 + Math.sin(t * 4) * 0.35;
    ctx.globalAlpha = pulse;
    ctx.fillText('Press R or CLICK to play again', W / 2, H / 2 + 58);
    ctx.globalAlpha = 1;
  }
  if (state === 'play' && shootCharge > 0 && ball.carrier === controlled) {
    // Shot-power meter above the striker.
    const p = controlled, pw = clamp(shootCharge / 0.45, 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(p.x - 26, p.y - 44, 52, 8, 4); ctx.fill();
    ctx.fillStyle = pw > 0.66 ? '#f87171' : pw > 0.33 ? '#fbbf24' : '#4ade80';
    roundRect(p.x - 26, p.y - 44, 52 * pw, 8, 4); ctx.fill();
  }
}

function render(t, dt) {
  ctx.save();
  if (shake > 0.3) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  // Stands.
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, W, H);
  drawCrowd(t);
  drawPitch();
  drawPlayers(t);
  drawBall();
  drawParticles(dt);
  ctx.restore();
  drawScoreboard();
  drawHint();
  drawOverlay(t);
}

// ---- deterministic screenshot scenes ----------------------------------------
function setupShot(name) {
  shotMode = name;
  ensureAudio();
  if (name === 'kickoff') {
    score = { fox: 0, rov: 0 }; clock = MATCH_LEN;
    resetPositions(FOXES);
    state = 'kickoff'; stateT = 99;          // hold the banner for the shot
  } else if (name === 'play') {
    score = { fox: 1, rov: 0 }; clock = 72;
    resetPositions(FOXES);
    state = 'play'; stateT = 0;
    // A live mid-match moment: Foxes striker carrying it up the right wing.
    const st = players[4], md = players[3];
    st.x = 640; st.y = 210; ball.carrier = st; st.hasBall = true;
    md.x = 560; md.y = 330;
    players[9].x = 700; players[9].y = 250;
    players[6].x = 610; players[6].y = 180;
    players[7].x = 660; players[7].y = 380;
    ball.x = st.x + 15; ball.y = st.y + 4;
  } else if (name === 'goal') {
    score = { fox: 2, rov: 1 }; clock = 41;
    resetPositions(FOXES);
    state = 'goal'; stateT = 99; goalScorer = 'fox';
    ball.x = PITCH.x + PITCH.w - 8; ball.y = MID_Y - 12; ball.vx = 0; ball.vy = 0;
    players[4].x = PITCH.x + PITCH.w - 120; players[4].y = MID_Y - 30;
    confetti();
  } else if (name === 'end') {
    score = { fox: 3, rov: 2 }; clock = 0;
    resetPositions(FOXES);
    state = 'fulltime'; stateT = 99;
    ball.x = PITCH.x + PITCH.w / 2; ball.y = MID_Y;
    confetti();
  }
}

// ---- main loop ----------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  const t = now / 1000;
  stateT += dt;
  shake = Math.max(0, shake - dt * 22);

  if (state === 'kickoff' && stateT > 1.1 && shotMode !== 'kickoff') { state = 'play'; stateT = 0; }
  if (state === 'play') {
    clock -= dt;
    if (shootCharge > 0) shootCharge += dt;
    if (clock <= 0) { clock = 0; fullTime(); }
  }
  if (state === 'goal') {
    if (stateT < 1.2) confetti();
    // The team that conceded kicks off: Rovers restart after a Foxes goal, and vice versa.
    if (stateT > 2.6 && shotMode !== 'goal') startKickoff(goalScorer === 'fox' ? ROVERS : FOXES);
  }
  // Players hold their kickoff formation until the whistle; only live play moves them.
  // (The goal screenshot scene stays frozen on its celebration banner.)
  if (state === 'play') {
    stepPlayers(dt);
    stepBall(dt);
  }
  render(t, dt);
  requestAnimationFrame(frame);
}

// Expose a little state for play-testing from the console.
window.__game = {
  get state() { return state; },
  get score() { return { ...score }; },
  get clock() { return clock; },
  get ball() { return { x: ball.x, y: ball.y }; },
  start: startMatch,
};

// Boot.
(function boot() {
  const q = new URLSearchParams(location.search);
  const shot = q.get('shot');
  buildTeams();
  resetPositions(FOXES);
  if (shot) setupShot(shot);
  requestAnimationFrame(frame);
})();
