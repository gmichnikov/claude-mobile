// ============================================================
// SARDINE EXPRESS - Crowded Train Survival Game
// ============================================================

(() => {
  "use strict";

  // ---- Constants ----
  const TOTAL_STOPS = 10;
  const STOP_DURATION = 12000;       // ms between stops
  const DOOR_OPEN_TIME = 3000;       // ms doors stay open
  const PLAYER_SPEED = 3.2;
  const PLAYER_RADIUS = 14;
  const PUSH_RADIUS = 60;
  const PUSH_FORCE = 8;
  const PUSH_COOLDOWN = 3000;
  const COMFORT_MAX = 100;
  const COMFORT_DRAIN_BASE = 0.12;   // per frame per nearby passenger
  const PROXIMITY_THRESHOLD = 50;    // distance to start draining comfort
  const SQUEEZE_THRESHOLD = 30;      // very close = faster drain
  const NPC_SPEED_BASE = 0.6;
  const ITEM_SPAWN_INTERVAL = 8000;
  const EVENT_INTERVAL = 10000;
  const LURCH_FORCE = 5;

  // Passenger types
  const PASSENGER_TYPES = {
    normal: {
      label: "Commuter",
      color: "#7a8ba0",
      radius: 13,
      discomfortMult: 1,
      speed: 0.6,
      emoji: "😐"
    },
    sneezer: {
      label: "Sneezer",
      color: "#8BC34A",
      radius: 13,
      discomfortMult: 1.8,
      speed: 0.4,
      emoji: "🤧",
      auraRadius: 55,
      auraColor: "rgba(139,195,74,0.12)"
    },
    backpacker: {
      label: "Backpacker",
      color: "#FF9800",
      radius: 18,
      discomfortMult: 1.5,
      speed: 0.8,
      emoji: "🎒"
    },
    phoneTalker: {
      label: "Loud Talker",
      color: "#E91E63",
      radius: 13,
      discomfortMult: 1.3,
      speed: 0.3,
      emoji: "📱",
      auraRadius: 65,
      auraColor: "rgba(233,30,99,0.08)"
    },
    poleHogger: {
      label: "Pole Hogger",
      color: "#9C27B0",
      radius: 15,
      discomfortMult: 1.2,
      speed: 0,
      emoji: "🧍",
      stationary: true
    },
    sleeper: {
      label: "Sleeper",
      color: "#3F51B5",
      radius: 16,
      discomfortMult: 0.8,
      speed: 0.2,
      emoji: "😴",
      spread: true
    }
  };

  // Item types
  const ITEM_TYPES = {
    coffee: {
      emoji: "☕",
      label: "Coffee",
      color: "#8B4513",
      effect: "speed",
      duration: 5000,
      message: "SPEED BOOST!"
    },
    headphones: {
      emoji: "🎧",
      label: "Headphones",
      color: "#4a9eff",
      effect: "shield",
      duration: 6000,
      message: "COMFORT SHIELD!"
    },
    mint: {
      emoji: "🍬",
      label: "Mint",
      color: "#00cc66",
      effect: "heal",
      amount: 25,
      message: "+25 COMFORT!"
    },
    newspaper: {
      emoji: "📰",
      label: "Newspaper",
      color: "#daa520",
      effect: "space",
      duration: 7000,
      message: "PERSONAL SPACE!"
    }
  };

  // ---- Game State ----
  let canvas, ctx;
  let gameState = "title"; // title | playing | gameover
  let animFrame;

  // Train car dimensions (set on resize)
  let trainX, trainY, trainW, trainH;
  let doorPositions = []; // [{x, y, w, h}]

  const state = {
    player: null,
    passengers: [],
    items: [],
    particles: [],
    floatingTexts: [],

    comfort: COMFORT_MAX,
    score: 0,
    currentStop: 1,
    doorsOpen: false,
    doorTimer: 0,
    stopTimer: 0,
    itemTimer: 0,
    eventTimer: 0,
    pushCooldown: 0,
    activeEffects: {},

    // Stats
    passengersDodged: 0,
    itemsCollected: 0,
    pushesUsed: 0,

    // Events
    lurching: false,
    lurchDir: { x: 0, y: 0 },
    lurchTimer: 0,
    shakeIntensity: 0,

    // Time
    lastTime: 0,
    deltaTime: 0,

    // Input
    keys: {},
    joystick: { active: false, dx: 0, dy: 0 },
    touchPush: false
  };

  // ---- Initialization ----
  function init() {
    canvas = document.getElementById("game-canvas");
    ctx = canvas.getContext("2d");

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    // Button events
    document.getElementById("start-btn").addEventListener("click", startGame);
    document.getElementById("retry-btn").addEventListener("click", startGame);

    // Keyboard
    window.addEventListener("keydown", (e) => {
      state.keys[e.key.toLowerCase()] = true;
      if (e.key === " " && gameState === "playing") {
        e.preventDefault();
        tryPush();
      }
    });
    window.addEventListener("keyup", (e) => {
      state.keys[e.key.toLowerCase()] = false;
    });

    // Touch / Mobile
    setupMobileControls();

    // Start render loop for title
    requestAnimationFrame(titleLoop);
  }

  function resizeCanvas() {
    canvas.width = canvas.clientWidth * (window.devicePixelRatio || 1);
    canvas.height = canvas.clientHeight * (window.devicePixelRatio || 1);
    ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0);

    calculateTrainDimensions();
  }

  function calculateTrainDimensions() {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;

    const margin = 20;
    const hudHeight = 60;
    trainX = margin;
    trainY = hudHeight + margin;
    trainW = cw - margin * 2;
    trainH = ch - hudHeight - margin * 2;

    // Mobile: account for on-screen controls
    if (isMobile()) {
      trainH -= 140;
    }

    // Door positions (left and right sides)
    doorPositions = [
      { x: trainX, y: trainY + trainH * 0.3, w: 8, h: 50, side: "left" },
      { x: trainX, y: trainY + trainH * 0.7, w: 8, h: 50, side: "left" },
      { x: trainX + trainW - 8, y: trainY + trainH * 0.3, w: 8, h: 50, side: "right" },
      { x: trainX + trainW - 8, y: trainY + trainH * 0.7, w: 8, h: 50, side: "right" }
    ];
  }

  function isMobile() {
    return "ontouchstart" in window || navigator.maxTouchPoints > 0;
  }

  function setupMobileControls() {
    if (!isMobile()) return;

    const mobileControls = document.getElementById("mobile-controls");
    const joystickBase = document.getElementById("joystick-base");
    const joystickThumb = document.getElementById("joystick-thumb");
    const pushBtn = document.getElementById("push-btn");

    const baseRect = () => joystickBase.getBoundingClientRect();
    const baseRadius = 60;
    const thumbRadius = 25;

    const handleJoystickMove = (clientX, clientY) => {
      const rect = baseRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const maxDist = baseRadius - thumbRadius;

      if (dist > maxDist) {
        dx = (dx / dist) * maxDist;
        dy = (dy / dist) * maxDist;
      }

      joystickThumb.style.transform = `translate(${dx}px, ${dy}px)`;
      state.joystick.active = true;
      state.joystick.dx = dx / maxDist;
      state.joystick.dy = dy / maxDist;
    };

    const resetJoystick = () => {
      joystickThumb.style.transform = "translate(0px, 0px)";
      state.joystick.active = false;
      state.joystick.dx = 0;
      state.joystick.dy = 0;
    };

    // Touch events for joystick
    let joystickTouchId = null;
    joystickBase.addEventListener("touchstart", (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      joystickTouchId = t.identifier;
      handleJoystickMove(t.clientX, t.clientY);
    });

    window.addEventListener("touchmove", (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joystickTouchId) {
          handleJoystickMove(t.clientX, t.clientY);
        }
      }
    });

    window.addEventListener("touchend", (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joystickTouchId) {
          joystickTouchId = null;
          resetJoystick();
        }
      }
    });

    // Push button
    pushBtn.addEventListener("touchstart", (e) => {
      e.preventDefault();
      tryPush();
    });
  }

  // ---- Start / Reset ----
  function startGame() {
    showScreen("game-screen");
    gameState = "playing";

    if (isMobile()) {
      document.getElementById("mobile-controls").classList.remove("hidden");
    }

    // Reset state
    state.comfort = COMFORT_MAX;
    state.score = 0;
    state.currentStop = 1;
    state.doorsOpen = false;
    state.doorTimer = 0;
    state.stopTimer = 0;
    state.itemTimer = 0;
    state.eventTimer = 5000;
    state.pushCooldown = 0;
    state.activeEffects = {};
    state.passengersDodged = 0;
    state.itemsCollected = 0;
    state.pushesUsed = 0;
    state.lurching = false;
    state.shakeIntensity = 0;
    state.passengers = [];
    state.items = [];
    state.particles = [];
    state.floatingTexts = [];
    state.keys = {};
    state.joystick = { active: false, dx: 0, dy: 0 };
    state.lastTime = performance.now();

    resizeCanvas();

    // Player starts in the center
    state.player = {
      x: trainX + trainW / 2,
      y: trainY + trainH / 2,
      vx: 0,
      vy: 0,
      radius: PLAYER_RADIUS
    };

    // Initial passengers
    spawnPassengers(8);

    // Add some poles
    spawnPoleHoggers(2);

    updateHUD();

    if (animFrame) cancelAnimationFrame(animFrame);
    animFrame = requestAnimationFrame(gameLoop);
  }

  // ---- Spawning ----
  function spawnPassengers(count) {
    const types = ["normal", "normal", "normal", "sneezer", "backpacker", "phoneTalker", "sleeper"];
    for (let i = 0; i < count; i++) {
      const type = types[Math.floor(Math.random() * types.length)];
      const pType = PASSENGER_TYPES[type];
      const p = createPassenger(type, pType);
      if (p) state.passengers.push(p);
    }
  }

  function spawnPoleHoggers(count) {
    for (let i = 0; i < count; i++) {
      const p = createPassenger("poleHogger", PASSENGER_TYPES.poleHogger);
      if (p) state.passengers.push(p);
    }
  }

  function createPassenger(type, pType) {
    // Try to find a valid spawn position
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = trainX + 30 + Math.random() * (trainW - 60);
      const y = trainY + 30 + Math.random() * (trainH - 60);

      // Don't spawn on top of player
      if (state.player) {
        const dx = x - state.player.x;
        const dy = y - state.player.y;
        if (Math.sqrt(dx * dx + dy * dy) < 60) continue;
      }

      // Don't spawn on top of other passengers
      let tooClose = false;
      for (const p of state.passengers) {
        const dx = x - p.x;
        const dy = y - p.y;
        if (Math.sqrt(dx * dx + dy * dy) < 30) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      return {
        x, y,
        vx: 0, vy: 0,
        type,
        ...pType,
        targetX: x,
        targetY: y,
        wanderTimer: Math.random() * 3000,
        sneezeCooldown: type === "sneezer" ? 3000 + Math.random() * 5000 : 0,
        sneezing: false,
        spreadAngle: type === "sleeper" ? Math.random() * Math.PI * 2 : 0,
        bobPhase: Math.random() * Math.PI * 2,
        enterAnim: 1.0 // scale animation
      };
    }
    return null;
  }

  function spawnItem() {
    const typeKeys = Object.keys(ITEM_TYPES);
    const typeKey = typeKeys[Math.floor(Math.random() * typeKeys.length)];
    const itemType = ITEM_TYPES[typeKey];

    const x = trainX + 40 + Math.random() * (trainW - 80);
    const y = trainY + 40 + Math.random() * (trainH - 80);

    state.items.push({
      x, y,
      type: typeKey,
      ...itemType,
      bobPhase: Math.random() * Math.PI * 2,
      lifetime: 10000, // disappears after 10s
      spawnAnim: 0
    });
  }

  // ---- Game Loop ----
  function titleLoop(time) {
    if (gameState !== "title") return;
    requestAnimationFrame(titleLoop);
  }

  function gameLoop(time) {
    if (gameState !== "playing") return;

    state.deltaTime = Math.min(time - state.lastTime, 50); // cap at 50ms
    state.lastTime = time;
    const dt = state.deltaTime;

    update(dt);
    render();

    animFrame = requestAnimationFrame(gameLoop);
  }

  // ---- Update ----
  function update(dt) {
    updatePlayer(dt);
    updatePassengers(dt);
    updateItems(dt);
    updateTimers(dt);
    updateEffects(dt);
    updateParticles(dt);
    updateComfort(dt);
    updateHUD();
    checkGameOver();
  }

  function updatePlayer(dt) {
    const p = state.player;
    let dx = 0, dy = 0;

    // Keyboard input
    if (state.keys["arrowleft"] || state.keys["a"]) dx -= 1;
    if (state.keys["arrowright"] || state.keys["d"]) dx += 1;
    if (state.keys["arrowup"] || state.keys["w"]) dy -= 1;
    if (state.keys["arrowdown"] || state.keys["s"]) dy += 1;

    // Joystick input
    if (state.joystick.active) {
      dx = state.joystick.dx;
      dy = state.joystick.dy;
    }

    // Normalize
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) {
      dx /= len;
      dy /= len;
    }

    const speed = state.activeEffects.speed ? PLAYER_SPEED * 1.6 : PLAYER_SPEED;

    p.vx = dx * speed;
    p.vy = dy * speed;

    // Apply lurch
    if (state.lurching) {
      p.vx += state.lurchDir.x * LURCH_FORCE * 0.5;
      p.vy += state.lurchDir.y * LURCH_FORCE * 0.5;
    }

    p.x += p.vx;
    p.y += p.vy;

    // Clamp to train bounds
    p.x = Math.max(trainX + p.radius + 10, Math.min(trainX + trainW - p.radius - 10, p.x));
    p.y = Math.max(trainY + p.radius + 10, Math.min(trainY + trainH - p.radius - 10, p.y));

    // Collision with passengers (push player out)
    for (const npc of state.passengers) {
      const ddx = p.x - npc.x;
      const ddy = p.y - npc.y;
      const dist = Math.sqrt(ddx * ddx + ddy * ddy);
      const minDist = p.radius + npc.radius;

      if (dist < minDist && dist > 0) {
        const overlap = minDist - dist;
        const nx = ddx / dist;
        const ny = ddy / dist;
        p.x += nx * overlap * 0.6;
        p.y += ny * overlap * 0.6;
        npc.x -= nx * overlap * 0.4;
        npc.y -= ny * overlap * 0.4;

        // Clamp NPC too
        npc.x = Math.max(trainX + npc.radius + 10, Math.min(trainX + trainW - npc.radius - 10, npc.x));
        npc.y = Math.max(trainY + npc.radius + 10, Math.min(trainY + trainH - npc.radius - 10, npc.y));
      }
    }

    // Re-clamp player
    p.x = Math.max(trainX + p.radius + 10, Math.min(trainX + trainW - p.radius - 10, p.x));
    p.y = Math.max(trainY + p.radius + 10, Math.min(trainY + trainH - p.radius - 10, p.y));
  }

  function updatePassengers(dt) {
    for (const npc of state.passengers) {
      npc.bobPhase += dt * 0.003;

      // Entering animation
      if (npc.enterAnim > 0) {
        npc.enterAnim = Math.max(0, npc.enterAnim - dt * 0.002);
      }

      // Wandering
      if (!npc.stationary) {
        npc.wanderTimer -= dt;
        if (npc.wanderTimer <= 0) {
          npc.wanderTimer = 2000 + Math.random() * 4000;
          npc.targetX = trainX + 30 + Math.random() * (trainW - 60);
          npc.targetY = trainY + 30 + Math.random() * (trainH - 60);
        }

        const ddx = npc.targetX - npc.x;
        const ddy = npc.targetY - npc.y;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist > 5) {
          npc.vx = (ddx / dist) * npc.speed;
          npc.vy = (ddy / dist) * npc.speed;
        } else {
          npc.vx *= 0.9;
          npc.vy *= 0.9;
        }
      }

      // Apply lurch
      if (state.lurching) {
        npc.vx += state.lurchDir.x * LURCH_FORCE * 0.3;
        npc.vy += state.lurchDir.y * LURCH_FORCE * 0.3;
      }

      npc.x += npc.vx;
      npc.y += npc.vy;

      // Friction
      npc.vx *= 0.95;
      npc.vy *= 0.95;

      // Clamp
      npc.x = Math.max(trainX + npc.radius + 10, Math.min(trainX + trainW - npc.radius - 10, npc.x));
      npc.y = Math.max(trainY + npc.radius + 10, Math.min(trainY + trainH - npc.radius - 10, npc.y));

      // NPC-NPC collision
      for (const other of state.passengers) {
        if (other === npc) continue;
        const ddx = npc.x - other.x;
        const ddy = npc.y - other.y;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        const minDist = npc.radius + other.radius;
        if (dist < minDist && dist > 0) {
          const overlap = minDist - dist;
          const nx = ddx / dist;
          const ny = ddy / dist;
          npc.x += nx * overlap * 0.3;
          npc.y += ny * overlap * 0.3;
          other.x -= nx * overlap * 0.3;
          other.y -= ny * overlap * 0.3;
        }
      }

      // Sneezing
      if (npc.type === "sneezer") {
        npc.sneezeCooldown -= dt;
        if (npc.sneezeCooldown <= 0) {
          npc.sneezeCooldown = 5000 + Math.random() * 8000;
          npc.sneezing = true;
          setTimeout(() => { npc.sneezing = false; }, 1500);

          // Sneeze particles
          for (let i = 0; i < 8; i++) {
            const angle = Math.random() * Math.PI * 2;
            state.particles.push({
              x: npc.x, y: npc.y,
              vx: Math.cos(angle) * (1 + Math.random() * 2),
              vy: Math.sin(angle) * (1 + Math.random() * 2),
              life: 1.0,
              decay: 0.015 + Math.random() * 0.01,
              color: "#8BC34A",
              radius: 3 + Math.random() * 3
            });
          }

          showBanner("🤧 ACHOO!", 1500);
        }
      }
    }
  }

  function updateItems(dt) {
    for (let i = state.items.length - 1; i >= 0; i--) {
      const item = state.items[i];
      item.bobPhase += dt * 0.004;
      item.lifetime -= dt;
      item.spawnAnim = Math.min(1, item.spawnAnim + dt * 0.003);

      if (item.lifetime <= 0) {
        state.items.splice(i, 1);
        continue;
      }

      // Check collection
      const dx = state.player.x - item.x;
      const dy = state.player.y - item.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < PLAYER_RADIUS + 15) {
        collectItem(item);
        state.items.splice(i, 1);
      }
    }
  }

  function collectItem(item) {
    state.itemsCollected++;
    state.score += 50;

    showFloatingText(item.x, item.y, item.message, item.color);
    showBanner(`${item.emoji} ${item.message}`, 2000);

    // Spawn collection particles
    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      state.particles.push({
        x: item.x, y: item.y,
        vx: Math.cos(angle) * (1 + Math.random() * 3),
        vy: Math.sin(angle) * (1 + Math.random() * 3),
        life: 1.0,
        decay: 0.02 + Math.random() * 0.02,
        color: item.color,
        radius: 2 + Math.random() * 4
      });
    }

    switch (item.effect) {
      case "speed":
        state.activeEffects.speed = item.duration;
        break;
      case "shield":
        state.activeEffects.shield = item.duration;
        break;
      case "heal":
        state.comfort = Math.min(COMFORT_MAX, state.comfort + item.amount);
        break;
      case "space":
        state.activeEffects.space = item.duration;
        break;
    }
  }

  function updateTimers(dt) {
    // Push cooldown
    if (state.pushCooldown > 0) {
      state.pushCooldown = Math.max(0, state.pushCooldown - dt);
    }

    // Item spawn
    state.itemTimer += dt;
    if (state.itemTimer >= ITEM_SPAWN_INTERVAL) {
      state.itemTimer = 0;
      if (state.items.length < 3) {
        spawnItem();
      }
    }

    // Random events
    state.eventTimer -= dt;
    if (state.eventTimer <= 0) {
      state.eventTimer = EVENT_INTERVAL + Math.random() * 5000;
      triggerRandomEvent();
    }

    // Train stops
    state.stopTimer += dt;
    if (state.stopTimer >= STOP_DURATION) {
      state.stopTimer = 0;
      arriveAtStop();
    }

    // Door close timer
    if (state.doorsOpen) {
      state.doorTimer -= dt;
      if (state.doorTimer <= 0) {
        state.doorsOpen = false;
        showBanner("🚃 DOORS CLOSING", 1500);
      }
    }

    // Lurch
    if (state.lurching) {
      state.lurchTimer -= dt;
      if (state.lurchTimer <= 0) {
        state.lurching = false;
      }
    }

    // Screen shake
    if (state.shakeIntensity > 0) {
      state.shakeIntensity *= 0.95;
      if (state.shakeIntensity < 0.1) state.shakeIntensity = 0;
    }
  }

  function updateEffects(dt) {
    for (const key of Object.keys(state.activeEffects)) {
      state.activeEffects[key] -= dt;
      if (state.activeEffects[key] <= 0) {
        delete state.activeEffects[key];
      }
    }
  }

  function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= p.decay;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
      }
    }

    // Floating texts
    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.y -= 0.8;
      ft.life -= 0.015;
      if (ft.life <= 0) {
        state.floatingTexts.splice(i, 1);
      }
    }
  }

  function updateComfort(dt) {
    if (state.activeEffects.shield) return; // Shield active

    const p = state.player;
    let drainRate = 0;

    // Personal space effect
    const spaceRadius = state.activeEffects.space ? 70 : 0;

    for (const npc of state.passengers) {
      const dx = p.x - npc.x;
      const dy = p.y - npc.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Push NPCs away if space effect active
      if (spaceRadius > 0 && dist < spaceRadius) {
        const pushStr = 0.5;
        if (dist > 0) {
          npc.vx += (dx / dist) * pushStr;
          npc.vy += (dy / dist) * pushStr;
        }
      }

      const effectiveRadius = npc.auraRadius || PROXIMITY_THRESHOLD;
      if (dist < effectiveRadius) {
        const closeness = 1 - (dist / effectiveRadius);
        let drain = COMFORT_DRAIN_BASE * closeness * npc.discomfortMult;

        if (dist < SQUEEZE_THRESHOLD) {
          drain *= 2.5; // Very close = much more uncomfortable
        }

        if (npc.sneezing) {
          drain *= 3;
        }

        drainRate += drain;
      } else {
        // Score for keeping distance
        if (dist > effectiveRadius + 20 && Math.random() < 0.001) {
          state.passengersDodged++;
        }
      }
    }

    state.comfort -= drainRate * (dt / 16);
    state.comfort = Math.max(0, Math.min(COMFORT_MAX, state.comfort));

    // Score for surviving
    state.score += dt * 0.01 * (state.comfort / COMFORT_MAX);
  }

  // ---- Events ----
  function arriveAtStop() {
    if (state.currentStop >= TOTAL_STOPS) {
      winGame();
      return;
    }

    state.currentStop++;
    state.doorsOpen = true;
    state.doorTimer = DOOR_OPEN_TIME;
    state.score += 100;

    showBanner(`🚉 STOP ${state.currentStop} / ${TOTAL_STOPS}`, 2500);

    // More passengers board each stop
    const newPassengers = Math.min(3 + Math.floor(state.currentStop * 0.8), 8);
    setTimeout(() => {
      spawnPassengers(newPassengers);
    }, 500);

    // Occasionally someone exits (remove a random NPC)
    if (Math.random() < 0.3 && state.passengers.length > 5) {
      const removeCount = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < removeCount && state.passengers.length > 3; i++) {
        const idx = Math.floor(Math.random() * state.passengers.length);
        if (state.passengers[idx].type !== "poleHogger") {
          state.passengers.splice(idx, 1);
        }
      }
    }

    // Add new pole hogger every 3 stops
    if (state.currentStop % 3 === 0) {
      spawnPoleHoggers(1);
    }
  }

  function triggerRandomEvent() {
    const events = [
      { name: "lurch_left", label: "⚡ TRAIN LURCHES LEFT!", dir: { x: -1, y: 0 } },
      { name: "lurch_right", label: "⚡ TRAIN LURCHES RIGHT!", dir: { x: 1, y: 0 } },
      { name: "lurch_forward", label: "⚡ SUDDEN BRAKE!", dir: { x: 0, y: -1 } },
      { name: "lurch_back", label: "⚡ SUDDEN ACCELERATION!", dir: { x: 0, y: 1 } },
      { name: "shuffle", label: "🔀 EVERYONE SHUFFLES!" },
      { name: "squeeze", label: "😤 RUSH HOUR SURGE!" }
    ];

    const event = events[Math.floor(Math.random() * events.length)];
    showBanner(event.label, 2000);

    if (event.dir) {
      state.lurching = true;
      state.lurchDir = event.dir;
      state.lurchTimer = 800;
      state.shakeIntensity = 5;
    } else if (event.name === "shuffle") {
      // All NPCs pick new random targets
      for (const npc of state.passengers) {
        npc.targetX = trainX + 30 + Math.random() * (trainW - 60);
        npc.targetY = trainY + 30 + Math.random() * (trainH - 60);
        npc.wanderTimer = 0;
        npc.vx += (Math.random() - 0.5) * 3;
        npc.vy += (Math.random() - 0.5) * 3;
      }
      state.shakeIntensity = 3;
    } else if (event.name === "squeeze") {
      // Everyone moves toward center
      const cx = trainX + trainW / 2;
      const cy = trainY + trainH / 2;
      for (const npc of state.passengers) {
        npc.targetX = cx + (Math.random() - 0.5) * trainW * 0.4;
        npc.targetY = cy + (Math.random() - 0.5) * trainH * 0.4;
        npc.wanderTimer = 0;
      }
      state.shakeIntensity = 2;
    }
  }

  function tryPush() {
    if (state.pushCooldown > 0) return;

    state.pushCooldown = PUSH_COOLDOWN;
    state.pushesUsed++;

    // Push all nearby passengers away
    let pushedAny = false;
    for (const npc of state.passengers) {
      const dx = npc.x - state.player.x;
      const dy = npc.y - state.player.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < PUSH_RADIUS && dist > 0) {
        const force = PUSH_FORCE * (1 - dist / PUSH_RADIUS);
        npc.vx += (dx / dist) * force;
        npc.vy += (dy / dist) * force;
        pushedAny = true;
      }
    }

    // Push particles
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      state.particles.push({
        x: state.player.x,
        y: state.player.y,
        vx: Math.cos(angle) * 3,
        vy: Math.sin(angle) * 3,
        life: 1.0,
        decay: 0.04,
        color: "#4a9eff",
        radius: 3
      });
    }

    state.shakeIntensity = 2;

    if (pushedAny) {
      showFloatingText(state.player.x, state.player.y - 20, "PUSH!", "#4a9eff");
    }
  }

  // ---- Rendering ----
  function render() {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;

    ctx.save();

    // Screen shake
    if (state.shakeIntensity > 0) {
      const sx = (Math.random() - 0.5) * state.shakeIntensity;
      const sy = (Math.random() - 0.5) * state.shakeIntensity;
      ctx.translate(sx, sy);
    }

    // Clear
    ctx.fillStyle = "#1a1a2e";
    ctx.fillRect(0, 0, cw, ch);

    drawTrain();
    drawItems();
    drawPassengers();
    drawPlayer();
    drawParticles();
    drawFloatingTexts();
    drawEffectOverlays();

    ctx.restore();
  }

  function drawTrain() {
    // Floor
    ctx.fillStyle = "#2a2a3e";
    ctx.fillRect(trainX, trainY, trainW, trainH);

    // Floor pattern (subtle grid)
    ctx.strokeStyle = "rgba(255,255,255,0.03)";
    ctx.lineWidth = 1;
    const gridSize = 30;
    for (let x = trainX; x < trainX + trainW; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, trainY);
      ctx.lineTo(x, trainY + trainH);
      ctx.stroke();
    }
    for (let y = trainY; y < trainY + trainH; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(trainX, y);
      ctx.lineTo(trainX + trainW, y);
      ctx.stroke();
    }

    // Walls
    ctx.strokeStyle = "#4a4a6a";
    ctx.lineWidth = 4;
    ctx.strokeRect(trainX, trainY, trainW, trainH);

    // Handrails (horizontal bars at top and bottom)
    ctx.strokeStyle = "rgba(150,150,180,0.3)";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 12]);
    ctx.beginPath();
    ctx.moveTo(trainX + 20, trainY + 25);
    ctx.lineTo(trainX + trainW - 20, trainY + 25);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(trainX + 20, trainY + trainH - 25);
    ctx.lineTo(trainX + trainW - 20, trainY + trainH - 25);
    ctx.stroke();
    ctx.setLineDash([]);

    // Poles
    const polePositions = [
      { x: trainX + trainW * 0.25, y: trainY + trainH * 0.5 },
      { x: trainX + trainW * 0.5, y: trainY + trainH * 0.5 },
      { x: trainX + trainW * 0.75, y: trainY + trainH * 0.5 }
    ];
    for (const pole of polePositions) {
      ctx.beginPath();
      ctx.arc(pole.x, pole.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(180,180,200,0.4)";
      ctx.fill();
      ctx.strokeStyle = "rgba(180,180,200,0.6)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Doors
    for (const door of doorPositions) {
      if (state.doorsOpen) {
        ctx.fillStyle = "#2a6a2a";
        ctx.strokeStyle = "#33cc33";
      } else {
        ctx.fillStyle = "#4a4a6a";
        ctx.strokeStyle = "#6a6a8a";
      }
      ctx.fillRect(door.x, door.y, door.w, door.h);
      ctx.strokeStyle = state.doorsOpen ? "#33cc33" : "#6a6a8a";
      ctx.lineWidth = 2;
      ctx.strokeRect(door.x, door.y, door.w, door.h);
    }

    // Seats along walls
    const seatWidth = 20;
    const seatDepth = 12;
    ctx.fillStyle = "rgba(60,60,100,0.4)";
    for (let x = trainX + 40; x < trainX + trainW - 40; x += 35) {
      // Top row
      ctx.fillRect(x, trainY + 4, seatWidth, seatDepth);
      // Bottom row
      ctx.fillRect(x, trainY + trainH - seatDepth - 4, seatWidth, seatDepth);
    }
  }

  function drawPassengers() {
    for (const npc of state.passengers) {
      const scale = 1 - npc.enterAnim * 0.5;
      const bob = Math.sin(npc.bobPhase) * 1.5;

      ctx.save();
      ctx.translate(npc.x, npc.y + bob);
      ctx.scale(scale, scale);

      // Aura (for sneezer, phone talker)
      if (npc.auraRadius) {
        ctx.beginPath();
        ctx.arc(0, 0, npc.auraRadius, 0, Math.PI * 2);
        ctx.fillStyle = npc.auraColor || "rgba(255,255,255,0.05)";
        ctx.fill();
      }

      // Sneeze burst
      if (npc.sneezing) {
        ctx.beginPath();
        ctx.arc(0, 0, npc.auraRadius || 40, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(139,195,74,0.25)";
        ctx.fill();
      }

      // Sleeper spread
      if (npc.spread) {
        ctx.beginPath();
        ctx.arc(0, 0, npc.radius + 8, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(63,81,181,0.15)";
        ctx.fill();
      }

      // Body shadow
      ctx.beginPath();
      ctx.arc(2, 2, npc.radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fill();

      // Body
      ctx.beginPath();
      ctx.arc(0, 0, npc.radius, 0, Math.PI * 2);
      ctx.fillStyle = npc.color;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.2)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Emoji face
      ctx.font = `${npc.radius * 1.2}px serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(npc.emoji, 0, 1);

      ctx.restore();
    }
  }

  function drawPlayer() {
    const p = state.player;
    const bob = Math.sin(performance.now() * 0.005) * 1.5;

    ctx.save();
    ctx.translate(p.x, p.y + bob);

    // Active effects glow
    if (state.activeEffects.shield) {
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 12, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(74,158,255,0.15)";
      ctx.fill();
      ctx.strokeStyle = "rgba(74,158,255,0.5)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (state.activeEffects.space) {
      ctx.beginPath();
      ctx.arc(0, 0, 70, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(218,165,32,0.3)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (state.activeEffects.speed) {
      // Speed trails
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(-p.vx * i * 3, -p.vy * i * 3, p.radius - i * 2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(139,69,19,${0.15 - i * 0.04})`;
        ctx.fill();
      }
    }

    // Shadow
    ctx.beginPath();
    ctx.arc(2, 2, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fill();

    // Body
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    const gradient = ctx.createRadialGradient(-3, -3, 2, 0, 0, p.radius);
    gradient.addColorStop(0, "#ffcc44");
    gradient.addColorStop(1, "#e9a020");
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Face
    ctx.font = `${p.radius * 1.3}px serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const comfortRatio = state.comfort / COMFORT_MAX;
    let face = "😊";
    if (comfortRatio < 0.2) face = "😵";
    else if (comfortRatio < 0.4) face = "😰";
    else if (comfortRatio < 0.6) face = "😟";
    else if (comfortRatio < 0.8) face = "😐";
    ctx.fillText(face, 0, 1);

    // Push ready indicator
    if (state.pushCooldown <= 0) {
      const pulseScale = 1 + Math.sin(performance.now() * 0.008) * 0.1;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 4, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(74,158,255,${0.3 + Math.sin(performance.now() * 0.008) * 0.2})`;
      ctx.lineWidth = 1.5 * pulseScale;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawItems() {
    for (const item of state.items) {
      const bob = Math.sin(item.bobPhase) * 4;
      const scale = item.spawnAnim;
      const fadeOut = item.lifetime < 2000 ? item.lifetime / 2000 : 1;

      ctx.save();
      ctx.translate(item.x, item.y + bob);
      ctx.scale(scale, scale);
      ctx.globalAlpha = fadeOut;

      // Glow
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 18);
      glow.addColorStop(0, item.color + "44");
      glow.addColorStop(1, item.color + "00");
      ctx.fillStyle = glow;
      ctx.fill();

      // Emoji
      ctx.font = "22px serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText(item.emoji, 0, 0);

      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of state.particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * p.life, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.life;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function drawFloatingTexts() {
    for (const ft of state.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = ft.life;
      ctx.font = "bold 14px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function drawEffectOverlays() {
    // Low comfort warning
    if (state.comfort < 25) {
      const pulse = Math.sin(performance.now() * 0.01) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(255, 0, 0, ${0.05 + pulse * 0.08})`;
      ctx.fillRect(trainX, trainY, trainW, trainH);
    }

    // Doors open highlight
    if (state.doorsOpen) {
      for (const door of doorPositions) {
        ctx.fillStyle = "rgba(51, 204, 51, 0.1)";
        ctx.fillRect(door.x - 5, door.y - 5, door.w + 10, door.h + 10);
      }
    }
  }

  // ---- HUD ----
  function updateHUD() {
    document.getElementById("station-num").textContent = state.currentStop;
    document.getElementById("station-total").textContent = TOTAL_STOPS;
    document.getElementById("score").textContent = Math.floor(state.score);

    // Comfort bar
    const comfortBar = document.getElementById("comfort-bar");
    const pct = (state.comfort / COMFORT_MAX) * 100;
    comfortBar.style.width = pct + "%";

    comfortBar.classList.remove("low", "medium", "high");
    if (pct > 60) comfortBar.classList.add("high");
    else if (pct > 30) comfortBar.classList.add("medium");
    else comfortBar.classList.add("low");

    // Push cooldown bar
    const pushBar = document.getElementById("push-cooldown-bar");
    const pushPct = state.pushCooldown > 0
      ? ((PUSH_COOLDOWN - state.pushCooldown) / PUSH_COOLDOWN) * 100
      : 100;
    pushBar.style.width = pushPct + "%";

    // Mobile push button
    const pushBtn = document.getElementById("push-btn");
    if (pushBtn) {
      pushBtn.classList.toggle("on-cooldown", state.pushCooldown > 0);
    }
  }

  // ---- UI Helpers ----
  function showScreen(screenId) {
    document.querySelectorAll(".screen").forEach(s => s.classList.add("hidden"));
    document.getElementById(screenId).classList.remove("hidden");
  }

  function showBanner(text, duration) {
    const banner = document.getElementById("event-banner");
    banner.textContent = text;
    banner.classList.remove("hidden");
    banner.style.animation = "none";
    void banner.offsetHeight; // trigger reflow
    banner.style.animation = "banner-in 0.3s ease";

    clearTimeout(banner._timeout);
    banner._timeout = setTimeout(() => {
      banner.classList.add("hidden");
    }, duration || 2000);
  }

  function showFloatingText(x, y, text, color) {
    state.floatingTexts.push({
      x, y, text, color: color || "#fff",
      life: 1.0
    });
  }

  // ---- Game Over ----
  function checkGameOver() {
    if (state.comfort <= 0) {
      loseGame();
    }
  }

  function loseGame() {
    gameState = "gameover";

    const title = document.getElementById("gameover-title");
    title.textContent = "GAME OVER";
    title.className = "lose";

    const messages = [
      "You couldn't handle the commute!",
      "Personal space is a myth on this train.",
      "The sardines have won.",
      "Maybe try a bicycle next time?",
      "You've been out-commuted.",
      "The train has defeated you.",
      "Next time, work from home."
    ];
    document.getElementById("gameover-message").textContent =
      messages[Math.floor(Math.random() * messages.length)];

    showFinalStats();
    showScreen("gameover-screen");
  }

  function winGame() {
    gameState = "gameover";

    const title = document.getElementById("gameover-title");
    title.textContent = "YOU MADE IT!";
    title.className = "win";

    state.score += state.comfort * 10; // Bonus for remaining comfort

    const messages = [
      "You survived the sardine express!",
      "A true commuter champion!",
      "You earned your personal space badge!",
      "The train bows to your resilience!",
      "Rush hour has nothing on you!"
    ];
    document.getElementById("gameover-message").textContent =
      messages[Math.floor(Math.random() * messages.length)];

    showFinalStats();
    showScreen("gameover-screen");
  }

  function showFinalStats() {
    document.getElementById("final-stops").textContent = state.currentStop;
    document.getElementById("final-dodged").textContent = state.passengersDodged;
    document.getElementById("final-items").textContent = state.itemsCollected;
    document.getElementById("final-pushes").textContent = state.pushesUsed;
    document.getElementById("final-score").textContent = Math.floor(state.score);
  }

  // ---- Boot ----
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
