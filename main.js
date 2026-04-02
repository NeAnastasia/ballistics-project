// g — ускорение свободного падения (м/с²), Стандартная константа Земли
const G = 9.81;

// Cd — коэффициент аэродинамического сопротивления (безразмерный, калиброван
// под макс. дальность ~72 км при v0=980 м/с, что соответствует ТТХ 2С35).
// Формула drag-силы: F_drag = Cd * ρ * |v| * v (пропорциональна квадрату скорости)
const DRAG_COEFF = findGameDragCoeff(70000);

// Модификатор плотности воздуха — влажность 70% слегка увеличивает плотность,
// что усиливает сопротивление. Формула: 1 + (влажность - 50) / 1000
const HUMIDITY_FACTOR = 1 + (70 - 50) / 1000; // = 1.02

// Скорость ветра в м/с. Ветер дует влево, создавая боковую силу на снаряд.
const WIND_SPEED = 2;

// Итоговый множитель плотности воздуха (влажность)
const AIR_DENSITY_MOD = HUMIDITY_FACTOR;

let state = {
  phase: State.TARGETING,
  selectedTarget: null,
  targets: [
    {
      id: 0,
      name: "ЦЕЛЬ-1 «Караван»",
      type: TargetType.MOVING,
      baseX: 20000,
      baseY: 0,
      x: 20000,
      y: 0,
      speed: (20 * 1000) / 3600,
      heading: Math.PI / 2, // Движется перпендикулярно (вбок)
      distance: 20,
      destroyed: false,
      desc: "Подвижная · 20 км · 20 км/ч",
    },
    {
      id: 1,
      name: "ЦЕЛЬ-2 «Бастион»",
      type: TargetType.STATIC,
      baseX: 50000,
      baseY: 2000,
      x: 50000,
      y: 2000,
      speed: 0,
      heading: 0,
      distance: 50,
      destroyed: false,
      desc: "Неподвижная · 50 км",
    },
    {
      id: 2,
      name: "ЦЕЛЬ-3 «Редут»",
      type: TargetType.STATIC,
      baseX: 30000,
      baseY: -3000,
      x: 30000,
      y: -3000,
      speed: 0,
      heading: 0,
      distance: 30,
      destroyed: false,
      desc: "Неподвижная · 30 км",
    },
  ],

  ammo: 12, // Боекомплект
  shots: 0,
  hits: 0,
  calcResult: null,
  trajectory: [],
  projectile: null,
  animFrame: null,
};

const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");
let W, H, scale, offsetX, offsetY;

function resizeCanvas() {
  const r = canvas.parentElement.getBoundingClientRect(),
    d = window.devicePixelRatio;
  canvas.width = r.width * d;
  canvas.height = r.height * d;
  canvas.style.width = r.width + "px";
  canvas.style.height = r.height + "px";
  ctx.setTransform(d, 0, 0, d, 0, 0);
  W = r.width;
  H = r.height;
  scale = Math.min(W, H) / 80000;
  offsetX = 80;
  offsetY = H / 2;
}

function toScreen(xm, ym) {
  return [offsetX + xm * scale, offsetY - ym * scale];
}

// РИСОВАНИЕ ВСЕГО
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMap() {
  // Трава
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#7a9e58");
  grad.addColorStop(0.5, "#6e9050");
  grad.addColorStop(1, "#608048");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Grid
  ctx.strokeStyle = "rgba(96, 42, 71, 0.12)";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 12]);
  for (let d = 0; d <= 70000; d += 10000) {
    const [sx] = toScreen(d, 0);
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, H);
    ctx.stroke();
  }
  for (let d = -40000; d <= 40000; d += 10000) {
    const [, sy] = toScreen(0, d);
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(W, sy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Подписи
  ctx.font = "700 12px Nunito";
  ctx.fillStyle = "rgba(96, 42, 71, 0.4)";
  for (let d = 10000; d <= 70000; d += 10000) {
    const [sx] = toScreen(d, 0);
    ctx.fillText(d / 1000 + " км", sx - 14, offsetY + 20);
  }

  drawTrees();

  const [gx, gy] = toScreen(0, 0);
  drawTank(gx, gy);
  drawWindBadge();

  state.targets.forEach((t, i) => {
    const [tx, ty] = toScreen(t.x, t.y);
    if (i === state.selectedTarget && !t.destroyed) {
      const hitR = t.type === TargetType.MOVING ? 600 : 500;
      const zoneR = hitR * scale;
      const pulse = 0.5 + 0.3 * Math.sin((Date.now() / 1000) * 2);
      ctx.strokeStyle = `rgba(90,180,60,${pulse})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(zoneR, 8), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(90,180,60,${pulse * 0.15})`;
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(zoneR, 8), 0, Math.PI * 2);
      ctx.fill();
    }
    if (t.destroyed) drawDestroyed(tx, ty, t);
    else drawTarget(tx, ty, t, i === state.selectedTarget);
  });

  if (state.trajectory.length > 0 && state.phase !== "firing")
    drawTrajectoryPreview();
  if (state.projectile) drawProjectile();
}

function drawTrees() {
  const positions = [
    [0.15, 0.2],
    [0.25, 0.8],
    [0.4, 0.15],
    [0.55, 0.85],
    [0.7, 0.1],
    [0.8, 0.9],
    [0.35, 0.45],
    [0.65, 0.6],
    [0.9, 0.3],
    [0.12, 0.65],
  ];
  positions.forEach(([px, py], i) => {
    const x = px * W,
      y = py * H;
    const s = 0.6 + (i % 3) * 0.2;

    ctx.fillStyle = "rgba(0,0,0,0.08)";
    ctx.beginPath();
    ctx.ellipse(x, y + 10 * s, 10 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#8b6f52";
    ctx.strokeStyle = "#5a3e28";
    ctx.lineWidth = 2;
    roundRect(x - 3 * s, y - 4 * s, 6 * s, 14 * s, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ba5fa8";
    ctx.strokeStyle = "#8a346c";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y - 10 * s, 11 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,200,0.15)";
    ctx.beginPath();
    ctx.arc(x - 3 * s, y - 13 * s, 5 * s, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawTank(x, y) {
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 20, 30, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Гусеницы
  ctx.fillStyle = "#4a4a3a";
  ctx.strokeStyle = "#2a2a1a";
  ctx.lineWidth = 3;
  roundRect(x - 24, y - 2, 48, 22, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#5a5a4a";
  roundRect(x - 20, y + 2, 40, 14, 6);
  ctx.fill();
  // Колёса
  ctx.fillStyle = "#3a3a2a";
  [-14, -4, 6, 14].forEach((ox) => {
    ctx.beginPath();
    ctx.arc(x + ox, y + 9, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Основа
  ctx.fillStyle = "#6b8040";
  ctx.strokeStyle = "#3a4820";
  ctx.lineWidth = 3;
  roundRect(x - 18, y - 16, 36, 20, 7);
  ctx.fill();
  ctx.stroke();
  // Camo stripe
  ctx.fillStyle = "rgba(90,110,50,0.5)";
  roundRect(x - 14, y - 10, 28, 6, 3);
  ctx.fill();

  // Turret
  ctx.fillStyle = "#7a9050";
  ctx.strokeStyle = "#3a4820";
  ctx.lineWidth = 3;
  roundRect(x - 12, y - 26, 24, 16, 8);
  ctx.fill();
  ctx.stroke();

  // Barrel
  ctx.fillStyle = "#5a6830";
  ctx.strokeStyle = "#3a4820";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 12, y - 22);
  ctx.lineTo(x + 42, y - 28);
  ctx.lineTo(x + 42, y - 20);
  ctx.lineTo(x + 12, y - 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Muzzle brake
  ctx.fillStyle = "#4a5828";
  ctx.strokeStyle = "#3a4820";
  ctx.lineWidth = 3;
  roundRect(x + 39, y - 30, 10, 14, 4);
  ctx.fill();
  ctx.stroke();

  // Label
  ctx.font = "800 13px Nunito";
  ctx.strokeStyle = "rgba(255,255,220,0.7)";
  ctx.lineWidth = 3;
  ctx.strokeText("2С35", x - 16, y + 38);
  ctx.fillStyle = "#3a4820";
  ctx.fillText("2С35", x - 16, y + 38);
}

function drawTarget(x, y, target, selected) {
  const t = Date.now() / 1000;
  const bounce = Math.sin(t * 2.5) * 3;

  ctx.fillStyle = "rgba(0,0,0,0.1)";
  ctx.beginPath();
  ctx.ellipse(x, y + 24, 22, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  const ty = y + bounce;

  if (selected) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    ctx.strokeStyle = `rgba(232,160,32,${0.4 + pulse * 0.4})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, ty, 28 + pulse * 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (target.type === TargetType.MOVING) {
    // Truck
    ctx.fillStyle = "#c89040";
    ctx.strokeStyle = "#6b4c30";
    ctx.lineWidth = 3;
    roundRect(x - 18, ty - 14, 36, 22, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#b07830";
    roundRect(x + 6, ty - 22, 14, 14, 5);
    ctx.fill();
    ctx.strokeStyle = "#6b4c30";
    ctx.lineWidth = 3;
    roundRect(x + 6, ty - 22, 14, 14, 5);
    ctx.stroke();
    ctx.fillStyle = "#88c8e8";
    roundRect(x + 9, ty - 18, 8, 6, 2);
    ctx.fill();
    // Wheels
    ctx.fillStyle = "#3a3a2a";
    ctx.strokeStyle = "#2a2a1a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x - 10, ty + 10, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 10, ty + 10, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Arrow
    ctx.fillStyle = "#e8a020";
    ctx.strokeStyle = "#6b4c30";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 32, ty);
    ctx.lineTo(x + 22, ty - 7);
    ctx.lineTo(x + 22, ty + 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Bunker
    ctx.fillStyle = "#888078";
    ctx.strokeStyle = "#4a4240";
    ctx.lineWidth = 3;
    roundRect(x - 20, ty - 6, 40, 22, 5);
    ctx.fill();
    ctx.stroke();
    // Roof
    ctx.fillStyle = "#989088";
    ctx.beginPath();
    ctx.moveTo(x - 22, ty - 6);
    ctx.lineTo(x, ty - 24);
    ctx.lineTo(x + 22, ty - 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#4a4240";
    ctx.lineWidth = 3;
    ctx.stroke();
    // Window
    ctx.fillStyle = "#ffc842";
    roundRect(x - 5, ty, 10, 8, 2);
    ctx.fill();
    ctx.strokeStyle = "#4a4240";
    ctx.lineWidth = 2;
    roundRect(x - 5, ty, 10, 8, 2);
    ctx.stroke();
    // Flag
    ctx.strokeStyle = "#6b4c30";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, ty - 24);
    ctx.lineTo(x, ty - 38);
    ctx.stroke();
    ctx.fillStyle = "#d94040";
    ctx.strokeStyle = "#a02020";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, ty - 38);
    ctx.lineTo(x + 14, ty - 34);
    ctx.lineTo(x, ty - 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Label badge
  const dist = Math.sqrt(target.x * target.x + target.y * target.y) / 1000;
  const lbl = `${(target.name.split("«")[1] || "").replace("»", "")} ${dist.toFixed(1)} км`;
  ctx.font = "700 11px Nunito";
  const tw = ctx.measureText(lbl).width;
  roundRect(x - tw / 2 - 8, ty - 50, tw + 16, 20, 10);
  ctx.fillStyle = "rgba(60, 10, 49, 0.8)";
  ctx.fill();
  ctx.strokeStyle = target.type === TargetType.MOVING ? "#e8208e" : "#d94040";
  ctx.lineWidth = 2;
  roundRect(x - tw / 2 - 8, ty - 50, tw + 16, 20, 10);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.fillText(lbl, x, ty - 36);
  ctx.textAlign = "start";
}

function drawDestroyed(x, y, target) {
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.beginPath();
  ctx.ellipse(x, y + 12, 24, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  const cols = ["#888078", "#6a6258", "#4a4240"];
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = cols[i % 3];
    ctx.strokeStyle = "#3a3230";
    ctx.lineWidth = 2;
    roundRect(x - 14 + i * 6, y - 4 + Math.sin(i) * 4, 8, 6, 2);
    ctx.fill();
    ctx.stroke();
  }
  const t = Date.now() / 1000;
  for (let i = 0; i < 3; i++) {
    const py = y - 10 - ((t * 8 + i * 12) % 30),
      px = x + Math.sin(t + i * 2) * 6,
      alpha = 0.15 - ((t * 8 + i * 12) % 30) / 200;
    if (alpha > 0) {
      ctx.fillStyle = `rgba(100,90,80,${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, 6 + i * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = "#d94040";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - 10, y - 10);
  ctx.lineTo(x + 10, y + 10);
  ctx.moveTo(x + 10, y - 10);
  ctx.lineTo(x - 10, y + 10);
  ctx.stroke();
  ctx.lineCap = "butt";
  ctx.font = "800 11px Nunito";
  ctx.fillStyle = "#d94040";
  ctx.textAlign = "center";
  ctx.fillText("ПОРАЖЕНА", x, y + 30);
  ctx.textAlign = "start";
}

function drawWindBadge() {
  const wx = W - 140,
    wy = 14;
  roundRect(wx - 10, wy - 6, 140, 46, 14);
  ctx.fillStyle = "rgba(60,30,10,0.65)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,200,100,0.3)";
  ctx.lineWidth = 2;
  roundRect(wx - 10, wy - 6, 140, 46, 14);
  ctx.stroke();
  ctx.font = "800 12px Nunito";
  ctx.fillStyle = "#ffc842";
  ctx.fillText("ВЕТЕР", wx + 4, wy + 14);
  ctx.strokeStyle = "#ffc842";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(wx + 100, wy + 28);
  ctx.lineTo(wx + 20, wy + 28);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(wx + 20, wy + 28);
  ctx.lineTo(wx + 30, wy + 22);
  ctx.moveTo(wx + 20, wy + 28);
  ctx.lineTo(wx + 30, wy + 34);
  ctx.stroke();
  ctx.lineCap = "butt";
  ctx.fillStyle = "#fff";
  ctx.font = "700 11px Nunito";
  ctx.fillText("2 м/с", wx + 46, wy + 32);
}

function drawTrajectoryPreview() {
  if (!state.calcResult) return;
  const pts = state.trajectory;
  ctx.strokeStyle = "rgba(255,200,66,0.5)";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 5) {
    const [sx, sy] = toScreen(pts[i].x, pts[i].z);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  const last = pts[pts.length - 1];
  const [ix, iy] = toScreen(last.x, last.z);
  ctx.strokeStyle = "#ffc842";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ix, iy, 10, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ix - 14, iy);
  ctx.lineTo(ix + 14, iy);
  ctx.moveTo(ix, iy - 14);
  ctx.lineTo(ix, iy + 14);
  ctx.stroke();

  const il = `${(last.x / 1000).toFixed(1)} км`;
  ctx.font = "700 11px Nunito";
  const iw = ctx.measureText(il).width;
  roundRect(ix - iw / 2 - 6, iy + 14, iw + 12, 18, 6);
  ctx.fillStyle = "rgba(60,30,10,0.75)";
  ctx.fill();
  ctx.fillStyle = "#ffc842";
  ctx.textAlign = "center";
  ctx.fillText(il, ix, iy + 28);
  ctx.textAlign = "start";
}

function drawProjectile() {
  const p = state.projectile;
  if (!p) return;
  const [px, py] = toScreen(p.x, p.z);
  ctx.fillStyle = "rgba(255,160,40,0.3)";
  for (let i = 1; i <= 5; i++) {
    ctx.beginPath();
    ctx.arc(px - i * 4, py + i, 6 - i, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#ffc842";
  ctx.strokeStyle = "#8b6f52";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(px, py, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const gr = ctx.createRadialGradient(px, py, 0, px, py, 18);
  gr.addColorStop(0, "rgba(255,200,66,0.4)");
  gr.addColorStop(1, "rgba(255,200,66,0)");
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(px, py, 18, 0, Math.PI * 2);
  ctx.fill();
}
// РИСОВАНИЕ ВСЕГО

// БАЛЛИСТИЧЕСКАЯ МОДЕЛЬ
// Численное интегрирование методом Эйлера.
// Моделируем полёт снаряда как материальной точки в 3D:
//   X — дальность (горизонтально, в направлении выстрела)
//   Y — высота (вертикально)
//   Z — боковое отклонение (перпендикулярно направлению выстрела)
//
// Силы, действующие на снаряд:
//   1. Гравитация: a_y = -g (только по Y)
//   2. Аэродинамическое сопротивление: F = -Cd * ρ * |v| * v (против вектора скорости)
//   3. Ветер: постоянная боковая сила по Z
//
function computeTrajectory(v0, elevDeg, azimDeg) {
  // Переводим углы в радианы
  const elev = (elevDeg * Math.PI) / 180; // Угол возвышения
  const azim = (azimDeg * Math.PI) / 180; // Азимут (боковая коррекция)
  const dt = 0.1; // Шаг интегрирования: 0.1 секунды

  // Начальные компоненты скорости (разложение v0 по осям):
  let vx = v0 * Math.cos(elev); // Горизонтальная (дальность)
  let vy = v0 * Math.sin(elev); // Вертикальная (высота)
  let vz = v0 * Math.cos(elev) * Math.sin(azim); // Боковая (азимутальная коррекция)

  let x = 0,
    y = 0,
    z = 0;
  let t = 0,
    maxY = 0;
  const points = [];

  while (y >= 0 || t < 1) {
    points.push({ x, y, z, t });
    if (y > maxY) maxY = y;

    // Полная скорость (модуль вектора)
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);

    // Коэффициент drag-силы (пропорционален скорости → сила ~ v²)
    const drag = DRAG_COEFF * AIR_DENSITY_MOD * speed;

    // Обновляем скорости (метод Эйлера: v_new = v + a*dt)
    vx += -drag * vx * dt; // Торможение по X
    vy += (-G - drag * vy) * dt; // Гравитация + торможение по Y
    vz += (-drag * vz + WIND_SPEED * 0.03) * dt; // Торможение по Z + ветровой снос

    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    t += dt;

    if (t > 300) break;

    if (y < 0 && t > 1) {
      const prev = points[points.length - 1];
      const ratio = prev.y / (prev.y - y);
      x = prev.x + (x - prev.x) * ratio;
      z = prev.z + (z - prev.z) * ratio;
      y = 0;
      t = prev.t + dt * ratio;
      points.push({ x, y, z, t });
      break;
    }
  }

  return {
    points,
    maxY,
    flightTime: t,
    range: x,
    drift: z,
  };
}

// UI
function updateControls() {
  const e = parseFloat(document.getElementById("elevSlider").value);
  const a = parseFloat(document.getElementById("azimSlider").value);
  const c = parseFloat(document.getElementById("chargeSlider").value);
  document.getElementById("elevVal").textContent = e.toFixed(1) + "°";
  document.getElementById("azimVal").textContent =
    (a >= 0 ? "+" : "") + a.toFixed(2) + "°";
  document.getElementById("chargeVal").textContent = c + " м/с";
  state.calcResult = null;
  state.trajectory = [];
  document.getElementById("fireBtn").disabled = true;
  clearBallistic();
}
function clearBallistic() {
  ["bcRange", "bcTime", "bcApex", "bcDrift"].forEach(
    (id) => (document.getElementById(id).textContent = "—"),
  );
  document.getElementById("trajOverlay").classList.remove("show");
}
function renderTargetList() {
  const list = document.getElementById("targetList");
  list.innerHTML = "";
  state.targets.forEach((t, i) => {
    const div = document.createElement("div");
    div.className =
      "target-item" +
      (i === state.selectedTarget ? " selected" : "") +
      (t.destroyed ? " destroyed" : "");
    div.innerHTML = `<div><div class="tgt-name">${t.name}</div><div class="tgt-info">${t.desc}</div></div>
      <div class="tgt-status ${t.destroyed ? "hit" : "active"}">${t.destroyed ? "ПОРАЖЕНА" : "● АКТИВНА"}</div>`;
    if (!t.destroyed) div.onclick = () => selectTarget(i);
    list.appendChild(div);
  });
}
function selectTarget(i) {
  if (state.phase === State.FIRING) return;
  state.selectedTarget = i;
  state.calcResult = null;
  state.trajectory = [];
  clearBallistic();
  document.getElementById("fireBtn").disabled = true;
  renderTargetList();
  setPhase(State.TARGETING);
  log(`Цель выбрана: ${state.targets[i].name}`);
}
function setPhase(p) {
  state.phase = p;
  document.getElementById("phaseText").textContent = p;
}
function log(m) {
  document.getElementById("logText").textContent = m;
}

//РАСЧЁТ ТРАЕКТОРИИ
function calculate() {
  if (state.selectedTarget === null) {
    log("Сначала выберите цель!");
    return;
  }
  const e = parseFloat(document.getElementById("elevSlider").value); // Угол
  const a = parseFloat(document.getElementById("azimSlider").value); // Азимут
  const v = parseFloat(document.getElementById("chargeSlider").value); // Скорость
  setPhase(State.CALCULATING);

  const r = computeTrajectory(v, e, a);
  state.calcResult = r;
  state.trajectory = r.points;

  document.getElementById("bcRange").textContent =
    (r.range / 1000).toFixed(2) + " км";
  document.getElementById("bcTime").textContent =
    r.flightTime.toFixed(1) + " с";
  document.getElementById("bcApex").textContent =
    (r.maxY / 1000).toFixed(2) + " км";
  document.getElementById("bcDrift").textContent = r.drift.toFixed(0) + " м";

  const tgt = state.targets[state.selectedTarget];
  const rangeDev = r.range - tgt.x,
    latDev = r.drift - tgt.y;
  const totalDev = Math.sqrt(rangeDev * rangeDev + latDev * latDev);
  const hitR = tgt.type === TargetType.MOVING ? 600 : 500; // Радиус поражения (м)
  document.getElementById("bcRange").classList.toggle("warn", totalDev > hitR);

  document.getElementById("trajData").innerHTML = `
    <div class="traj-line"><span class="tl">Угол</span><span class="tv">${e.toFixed(1)}°</span></div>
    <div class="traj-line"><span class="tl">Азимут</span><span class="tv">${a >= 0 ? "+" : ""}${a.toFixed(2)}°</span></div>
    <div class="traj-line"><span class="tl">Скорость</span><span class="tv">${v} м/с</span></div>
    <div class="traj-line"><span class="tl">Дальность</span><span class="tv">${(r.range / 1000).toFixed(2)} км</span></div>
    <div class="traj-line"><span class="tl">Полёт</span><span class="tv">${r.flightTime.toFixed(1)} с</span></div>
    <div class="traj-line"><span class="tl">Апогей</span><span class="tv">${(r.maxY / 1000).toFixed(2)} км</span></div>
    <div class="traj-line"><span class="tl">Откл. дальн.</span><span class="tv ${Math.abs(rangeDev) > hitR ? "warn" : ""}">${rangeDev > 0 ? "+" : ""}${rangeDev.toFixed(0)} м</span></div>
    <div class="traj-line"><span class="tl">Откл. бок.</span><span class="tv ${Math.abs(latDev) > hitR ? "warn" : ""}">${latDev > 0 ? "+" : ""}${latDev.toFixed(0)} м</span></div>
    <div class="traj-line"><span class="tl">ИТОГО</span><span class="tv ${totalDev > hitR ? "warn" : ""}">${totalDev.toFixed(0)} м ${totalDev <= hitR ? "✅" : "❌"}</span></div>`;
  document.getElementById("trajOverlay").classList.add("show");
  document.getElementById("fireBtn").disabled = false;
  log(
    `Расчёт OK! Отклонение: ${totalDev.toFixed(0)} м ${totalDev <= hitR ? "— можно стрелять!" : "— корректируй!"}`,
  );
}

//ВЫСТРЕЛ
function fire() {
  if (!state.calcResult || state.selectedTarget === null) return;
  if (state.ammo <= 0) {
    log("⚠ БК пуст!");
    return;
  }
  state.ammo--;
  state.shots++;
  document.getElementById("ammoCount").textContent = state.ammo;
  document.getElementById("shotsCount").textContent = state.shots;
  setPhase(State.FIRING);
  log("ВЫСТРЕЛ!");
  document.getElementById("fireBtn").disabled = true;
  document.getElementById("calcBtn").disabled = true;
  document.getElementById("trajOverlay").classList.remove("show");

  const pts = state.trajectory;
  let idx = 0;
  const spd = Math.max(1, Math.floor(pts.length / 120));

  const tgt = state.targets[state.selectedTarget];
  if (tgt.type === TargetType.MOVING) {
    tgt.x =
      tgt.baseX +
      tgt.speed * Math.cos(tgt.heading) * state.calcResult.flightTime;
    tgt.y =
      tgt.y + tgt.speed * Math.sin(tgt.heading) * state.calcResult.flightTime;
  }

  state.projectile = { x: 0, y: 0, z: 0 };
  function step() {
    idx += spd;
    if (idx >= pts.length) {
      state.projectile = null;
      checkHit();
      return;
    }
    state.projectile = { x: pts[idx].x, y: pts[idx].y, z: pts[idx].z };
    state.animFrame = requestAnimationFrame(step);
  }
  state.animFrame = requestAnimationFrame(step);
}

//ПРОВЕРКА ПОПАДАНИЯ
// miss = √((Xfall - Xtgt)² + (Zfall - Ztgt)²)
function checkHit() {
  const r = state.calcResult,
    tgt = state.targets[state.selectedTarget];
  const miss = Math.sqrt((r.range - tgt.x) ** 2 + (r.drift - tgt.y) ** 2);
  const hitR = tgt.type === TargetType.MOVING ? 600 : 500;
  setPhase(State.RESULT);
  const ov = document.getElementById("msgOverlay"),
    ti = document.getElementById("msgTitle"),
    tx = document.getElementById("msgText");
  if (miss <= hitR) {
    tgt.destroyed = true;
    state.hits++;
    document.getElementById("hitScore").textContent = state.hits;
    ov.className = "message-overlay show hit-msg";
    ti.textContent = "ЦЕЛЬ ПОРАЖЕНА!";
    tx.textContent = `${tgt.name} уничтожена!\nОтклонение: ${miss.toFixed(0)} м`;
    log(`ПОПАДАНИЕ! ${tgt.name} поражена!`);
    explode(tgt.x, tgt.y);
    renderTargetList();
    if (state.hits >= 3) {
      setTimeout(showWin, 1500);
      return;
    }
  } else {
    ov.className = "message-overlay show miss-msg";
    ti.textContent = "ПРОМАХ!";
    tx.textContent = `Отклонение: ${miss.toFixed(0)} м\nДальность: ${(r.range / 1000).toFixed(2)} км | Снос: ${r.drift.toFixed(0)} м`;
    log(`Промах! Отклонение: ${miss.toFixed(0)} м`);
  }
  document.getElementById("calcBtn").disabled = false;
}

function explode(ex, ey) {
  const [sx, sy] = toScreen(ex, ey);
  let f = 0;
  (function ef() {
    f++;
    const r = f * 4,
      a = 1 - f / 25;
    if (a <= 0) return;
    ctx.strokeStyle = `rgba(255,140,20,${a})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255,220,60,${a * 0.5})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    requestAnimationFrame(ef);
  })();
}

function dismissMessage() {
  document.getElementById("msgOverlay").classList.remove("show");
  state.selectedTarget = null;
  state.calcResult = null;
  state.trajectory = [];
  clearBallistic();
  setPhase("targeting");
  log("Выберите следующую цель");
  renderTargetList();
}

function showWin() {
  document.getElementById("msgOverlay").classList.remove("show");
  const w = document.getElementById("winOverlay");
  w.style.display = "flex";
  w.classList.add("show");
  document.getElementById("winStats").innerHTML =
    `Все цели поражены! <br>Выстрелов: ${state.shots}<br>Попаданий: ${state.hits}<br>Точность: ${((state.hits / state.shots) * 100).toFixed(0)}%<br>БК: ${state.ammo}`;
}

//ИГРОВОЙ ЦИКЛ
function gameLoop() {
  state.targets.forEach((t) => {
    if (
      t.type === TargetType.MOVING &&
      !t.destroyed &&
      state.phase !== "firing"
    ) {
      t.x = t.baseX;
      t.y = Math.sin((Date.now() / 1000) * 0.3) * 3000;
    }
  });
  drawMap();
  requestAnimationFrame(gameLoop);
}

function startGame() {
  document.getElementById("introOverlay").classList.add("hidden");
  setTimeout(
    () => (document.getElementById("introOverlay").style.display = "none"),
    500,
  );
}

//СБРОС
function resetGame() {
  if (state.animFrame) cancelAnimationFrame(state.animFrame);
  Object.assign(state, {
    selectedTarget: null,
    ammo: 12,
    shots: 0,
    hits: 0,
    calcResult: null,
    trajectory: [],
    projectile: null,
    phase: "targeting",
  });
  state.targets.forEach((t) => {
    t.destroyed = false;
    t.x = t.baseX;
    t.y = t.baseY || 0;
  });
  document.getElementById("ammoCount").textContent = 12;
  document.getElementById("shotsCount").textContent = 0;
  document.getElementById("hitScore").textContent = 0;
  document.getElementById("fireBtn").disabled = true;
  document.getElementById("calcBtn").disabled = false;
  document.getElementById("winOverlay").style.display = "none";
  document.getElementById("winOverlay").classList.remove("show");
  document.getElementById("msgOverlay").classList.remove("show");
  clearBallistic();
  setPhase("targeting");
  log("Выберите цель для поражения");
  renderTargetList();
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
renderTargetList();
gameLoop();
