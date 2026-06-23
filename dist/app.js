const invoke = window.__TAURI__.core.invoke;

const HISTORY_LENGTH = 60;
const cpuHistory = [];
const ramHistory = [];
const netHistory = [];

const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 52;

function setGauge(cardId, percentElId, percent) {
  const card = document.getElementById(cardId);
  const circle = card.querySelector(".gauge-value");
  const offset = GAUGE_CIRCUMFERENCE * (1 - Math.min(percent, 100) / 100);
  circle.style.strokeDashoffset = offset.toFixed(1);
  document.getElementById(percentElId).textContent = `${percent.toFixed(0)}%`;
}

function formatBytesPerSecond(bytesPerSecond) {
  const kb = bytesPerSecond / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} КБ/с`;
  return `${(kb / 1024).toFixed(1)} МБ/с`;
}

function pushHistory(arr, value) {
  arr.push(value);
  if (arr.length > HISTORY_LENGTH) arr.shift();
}

function drawLineChart(canvas, data, maxValue, color) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (data.length < 2) return;

  const stepX = w / (HISTORY_LENGTH - 1);
  const startIndex = HISTORY_LENGTH - data.length;

  ctx.beginPath();
  data.forEach((value, i) => {
    const x = (startIndex + i) * stepX;
    const y = h - (Math.min(value, maxValue) / maxValue) * (h - 8) - 4;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.stroke();

  ctx.lineTo((startIndex + data.length - 1) * stepX, h);
  ctx.lineTo(startIndex * stepX, h);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, color + "55");
  gradient.addColorStop(1, color + "00");
  ctx.fillStyle = gradient;
  ctx.fill();
}

function renderProcesses(processes) {
  const tbody = document.getElementById("process-body");
  tbody.innerHTML = "";

  const maxCpu = Math.max(1, ...processes.map((p) => p.cpu_percent));

  processes.forEach((p) => {
    const row = document.createElement("tr");

    const nameCell = document.createElement("td");
    nameCell.textContent = p.name;

    const pidCell = document.createElement("td");
    pidCell.textContent = p.pid;

    const cpuCell = document.createElement("td");
    cpuCell.classList.add("bar-cell");
    const bar = document.createElement("div");
    bar.classList.add("bar-fill");
    bar.style.width = `${(p.cpu_percent / maxCpu) * 100}%`;
    const cpuText = document.createElement("span");
    cpuText.textContent = `${p.cpu_percent.toFixed(1)}%`;
    cpuCell.appendChild(bar);
    cpuCell.appendChild(cpuText);

    const memCell = document.createElement("td");
    memCell.textContent = `${(p.memory_bytes / 1024 / 1024).toFixed(0)} МБ`;

    row.appendChild(nameCell);
    row.appendChild(pidCell);
    row.appendChild(cpuCell);
    row.appendChild(memCell);
    tbody.appendChild(row);
  });
}

async function tick() {
  try {
    const snapshot = await invoke("get_snapshot");

    setGauge("card-cpu", "cpu-percent", snapshot.cpu_percent);
    setGauge("card-ram", "ram-percent", snapshot.memory_percent);
    setGauge("card-disk", "disk-percent", snapshot.disk_used_percent);

    document.getElementById("net-value").textContent = formatBytesPerSecond(snapshot.network_bytes_per_second);

    pushHistory(cpuHistory, snapshot.cpu_percent);
    pushHistory(ramHistory, snapshot.memory_percent);
    pushHistory(netHistory, snapshot.network_bytes_per_second / 1024);

    drawLineChart(document.getElementById("cpu-chart"), cpuHistory, 100, "#6ee7b7");
    drawLineChart(document.getElementById("ram-chart"), ramHistory, 100, "#7dd3fc");
    drawLineChart(document.getElementById("net-chart"), netHistory, Math.max(64, ...netHistory), "#fca5a5");

    renderProcesses(snapshot.top_processes);
  } catch (err) {
    console.error("Failed to fetch snapshot", err);
  }
}

tick();
setInterval(tick, 1000);
