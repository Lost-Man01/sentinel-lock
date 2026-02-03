// sentinel-lock index.js
// v1-SP10b – Simulation FIXED (state-robust)

const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = 10000;

/* =========================
   SIMULATION SETTINGS
========================= */

// 1 Real-Sekunde = 8 Simulations-Minuten
const SIM_MINUTES_PER_REAL_SECOND = 8;
const SIM_MS_PER_REAL_MS = SIM_MINUTES_PER_REAL_SECOND * 60 * 1000;

/* =========================
   STATE & PERSISTENCE
========================= */

const STATE_FILE = path.join(__dirname, "state.json");

function loadState() {
  let base = {
    timerSeconds: 0,
    frozenUntil: null,
    social: {
      activeSlot: null,
      dailyBudgetSeconds: 7200,
      dailyFreezeAvailable: true,
      activeDaysThisWeek: [],
      currentDay: null
    },
    meta: { mood: 0.0 },
    logs: []
  };

  if (fs.existsSync(STATE_FILE)) {
    const loaded = JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
    base = { ...base, ...loaded };
  }

  // 🔒 Simulation state HARD GUARANTEE
  if (!base.sim || !base.sim.startReal || !base.sim.startSim) {
    base.sim = {
      startReal: Date.now(),
      startSim: Date.now()
    };
    base.logs.push("[SIM INIT] Simulation state initialized");
  }

  return base;
}

let state = loadState();

function saveState() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

/* =========================
   SIMULATED TIME
========================= */

function simNow() {
  const realDelta = Date.now() - state.sim.startReal;
  return state.sim.startSim + realDelta * (SIM_MS_PER_REAL_MS / 1000);
}

function todayKeySim() {
  return new Date(simNow()).toISOString().slice(0, 10);
}

function weekKeySim() {
  const d = new Date(simNow());
  const onejan = new Date(d.getFullYear(), 0, 1);
  return Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
}

/* =========================
   DAILY RESET
========================= */

function dailyResetIfNeeded() {
  const today = todayKeySim();
  if (state.social.currentDay !== today) {
    state.social.currentDay = today;
    state.social.dailyBudgetSeconds = 7200;
    state.social.dailyFreezeAvailable = true;
    state.logs.push(`[SIM RESET] ${today}`);
  }

  const wk = weekKeySim();
  state.social.activeDaysThisWeek =
    state.social.activeDaysThisWeek.filter(d => d.week === wk);

  saveState();
}

/* =========================
   SLOT FINALIZATION
========================= */

function finalizeSlot() {
  const slot = state.social.activeSlot;
  if (!slot) return;

  let freezeApplied = false;

  if (slot.requestedFreeze && state.social.dailyFreezeAvailable) {
    state.frozenUntil = simNow() + 15 * 60 * 1000;
    state.social.dailyFreezeAvailable = false;
    freezeApplied = true;
  }

  state.timerSeconds += slot.effectSeconds;

  state.logs.push(
    `[SLOT END] Δ=${slot.effectSeconds}s freeze=${freezeApplied}`
  );

  state.social.activeSlot = null;
  saveState();
}

/* =========================
   RECOVERY
========================= */

function recoverSlotIfNeeded() {
  const slot = state.social.activeSlot;
  if (slot && slot.plannedEnd <= simNow()) {
    state.logs.push("[SIM RECOVER] Slot finalized after downtime");
    finalizeSlot();
  }
}

/* =========================
   SOCIAL BOT
========================= */

function maybeStartSocialSlot() {
  dailyResetIfNeeded();
  if (state.social.activeSlot) return;
  if (state.social.dailyBudgetSeconds <= 0) return;

  const wk = weekKeySim();
  const today = todayKeySim();
  const activeDays = state.social.activeDaysThisWeek.filter(d => d.week === wk);

  if (activeDays.length < 4) {
    if (!activeDays.find(d => d.day === today)) {
      state.social.activeDaysThisWeek.push({ week: wk, day: today });
    }
  } else {
    if (!activeDays.find(d => d.day === today)) return;
  }

  const duration = Math.min(
    state.social.dailyBudgetSeconds,
    Math.floor(Math.random() * 1800) + 300
  );

  state.social.dailyBudgetSeconds -= duration;

  state.social.activeSlot = {
    start: simNow(),
    plannedEnd: simNow() + duration * 1000,
    effectSeconds: Math.floor((Math.random() - 0.5) * 600),
    requestedFreeze: Math.random() < 0.2
  };

  state.logs.push(`[SLOT START] duration=${duration}s`);
  saveState();
}

/* =========================
   LOOP
========================= */

setInterval(() => {
  recoverSlotIfNeeded();

  if (state.social.activeSlot) {
    if (state.social.activeSlot.plannedEnd <= simNow()) {
      finalizeSlot();
    }
  } else {
    maybeStartSocialSlot();
  }
}, 1000);

/* =========================
   SERVER
========================= */

app.get("/", (req, res) => {
  res.json({
    simTime: new Date(simNow()).toISOString(),
    timerSeconds: state.timerSeconds,
    social: state.social
  });
});

app.listen(PORT, () => {
  console.log("sentinel-lock SIMULATION (fixed) running on port 10000");
});
