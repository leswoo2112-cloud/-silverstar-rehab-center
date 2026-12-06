/* SILVER REHAB LAB PRO — app.js */
"use strict";

const $ = id => document.getElementById(id);
const SIDES = ["left", "right"];
const SIDE = { left: "왼쪽", right: "오른쪽" };
const COLOR = { left: "#08796f", right: "#ad541a" };
const PAGES = ["setup", "capture", "report", "history"];
const FIELDS = ["athlete", "sport", "date", "pain", "feeling", "note", "plan"];
const STORAGE_KEY = "silver-rehab-mobile-v1";

const TESTS = {
  ankle: {
    name: "발목",
    label: "정강이의 수직선 대비 기울기",
    points: ["무릎", "발목"],
    left: [25, 27],
    right: [26, 28],
    guide: "무릎과 발목이 모두 보이도록 옆에서 촬영하세요. 좌우 측정에서 발 위치, 카메라 높이, 촬영 거리를 맞춰주세요."
  },
  knee: {
    name: "무릎",
    label: "무릎 굽힘각",
    points: ["엉덩관절", "무릎", "발목"],
    left: [23, 25, 27],
    right: [24, 26, 28],
    guide: "옆에서 엉덩관절, 무릎, 발목이 보이도록 촬영하세요. 다리를 곧게 폈을 때 약 0°로 표시합니다."
  },
  trunk: {
    name: "허리·몸통",
    label: "몸통의 수직선 대비 기울기",
    points: ["어깨", "엉덩관절"],
    left: [11, 23],
    right: [12, 24],
    guide: "옆에서 어깨와 엉덩관절이 보이도록 촬영하세요. 화면에는 어깨와 엉덩관절을 이은 선의 기울기가 표시됩니다."
  }
};

const clone = value => JSON.parse(JSON.stringify(value));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const formatAngle = value =>
  Number.isFinite(value) ? `${value.toFixed(1)}°` : "측정 전";

function uid() {
  return globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function today() {
  const date = new Date();
  const local = date.getTime() - date.getTimezoneOffset() * 60000;
  return new Date(local).toISOString().slice(0, 10);
}

function newRecord() {
  return {
    id: uid(),
    athlete: "",
    sport: "",
    date: today(),
    region: "ankle",
    pain: "",
    feeling: "",
    note: "",
    plan: "",
    left: [],
    right: [],
    photos: {},
    mediaNames: {}
  };
}

function validRecord(r) {
  if (!r || typeof r.id !== "string") return false;
  if (!Object.prototype.hasOwnProperty.call(TESTS, r.region)) return false;
  if (!FIELDS.every(k => typeof r[k] === "string")) return false;
  if (!r.photos || !r.mediaNames) return false;

  return SIDES.every(s => {
    const photo = r.photos[s];
    const name = r.mediaNames[s];

    if (name != null && typeof name !== "string") return false;
    if (photo && (
      typeof photo !== "string" ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)
    )) return false;

    return Array.isArray(r[s]) && r[s].every((p, i, rows) =>
      p &&
      Number.isFinite(p.t) && p.t >= 0 &&
      (!i || p.t >= rows[i - 1].t) &&
      Number.isFinite(p.a) && p.a >= 0 && p.a <= 180 &&
      Array.isArray(p.xy) && p.xy.length === TESTS[r.region].points.length &&
      p.xy.every(pair =>
        Array.isArray(pair) && pair.length === 2 &&
        pair.every(n => Number.isFinite(n) && n >= 0 && n <= 1)
      )
    );
  });
}

let db = { draft: newRecord(), records: [] };
let startupMessage = "";

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (!validRecord(parsed.draft) ||
        !Array.isArray(parsed.records) ||
        !parsed.records.every(validRecord)) {
      throw new Error("invalid");
    }
    db = parsed;
  }
} catch {
  startupMessage = "이 기기의 기존 초안을 열 수 없어요. 보관한 JSON 백업이 있으면 선수 기록에서 가져오세요.";
}

let record = db.draft;
let page = "setup";
let saveTimer = 0;

function status(text) {
  $("status").textContent = text;
}

function message(side, text) {
  $(side + "Msg").textContent = text;
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = 0;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch {
    status("브라우저 저장 공간에 기록하지 못했어요. 선수 기록에서 백업을 내려받으세요.");
    return false;
  }
}

function autosave() {
  if (!saveTimer) saveTimer = setTimeout(persist, 800);
}

window.addEventListener("pagehide", () => {
  if (saveTimer) persist();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && saveTimer) persist();
});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/* 촬영 패널 */

function panelHTML(s) {
  return `
    <article>
      <h2>${SIDE[s]} 측정</h2>

      <div class="stage">
        <span>영상 열기 또는 카메라 녹화</span>
        <video id="${s}Video" muted playsinline preload="metadata"></video>
        <canvas id="${s}Layer" aria-label="${SIDE[s]} 영상 관절점 입력"></canvas>
      </div>

      <div class="row">
        <label class="file-button">
          영상 열기
          <input id="${s}File" type="file" accept="video/*">
        </label>
        <select id="${s}Device" aria-label="${SIDE[s]} 카메라 선택">
          <option value="">기본 후면 카메라</option>
        </select>
        <button type="button" id="${s}Camera">카메라 녹화</button>
        <button type="button" id="${s}Stop" disabled>녹화 종료</button>
      </div>

      <div class="row">
        <button type="button" id="${s}Play">재생 / 정지</button>
        <button type="button" id="${s}Auto">자동 추적</button>
        <button type="button" id="${s}Manual">수동 보정</button>
        <button type="button" id="${s}Undo">보정 취소</button>
        <button type="button" id="${s}Redo">다시 적용</button>
      </div>

      <label>
        영상 위치
        <input id="${s}Seek" class="seek" type="range"
               min="0" max="1" step="0.001" value="0">
      </label>

      <div class="row">
        <output id="${s}Time">0.00초</output>
        <button type="button" id="${s}Download">원본 영상 저장</button>
      </div>

      <div id="${s}Msg" class="panel-msg" role="status"></div>
      <canvas id="${s}Chart" class="chart"
              aria-label="${SIDE[s]} 시간별 측정 각도"></canvas>
    </article>
  `;
}

$("panels").innerHTML = SIDES.map(panelHTML).join("");

function runtime() {
  return {
    blob: null,
    url: "",
    stream: null,
    recorder: null,
    starting: false,
    stopping: false,
    startedAt: 0,
    duration: 0,
    token: 0,
    tracking: false,
    manual: false,
    points: [],
    undo: [],
    redo: []
  };
}

const media = { left: runtime(), right: runtime() };

function recording(s) {
  const m = media[s];
  return Boolean(m.starting || m.stopping || m.stream);
}

function anyRecording() {
  return SIDES.some(recording);
}

function refreshFields() {
  for (const key of FIELDS) $(key).value = record[key];
  $("region").value = record.region;

  const test = TESTS[record.region];
  $("guide").textContent = test.guide;
  $("captureGuide").textContent =
    `${test.guide} 수동 입력 순서 · ${test.points.join(" → ")}`;

  const options = [...new Set(db.records.map(r => r.athlete).filter(Boolean))];
  $("athletes").replaceChildren(...options.map(name => new Option(name, name)));
}

function showPage(next) {
  if (!PAGES.includes(next)) return;

  if (page === "capture" && next !== page) {
    if (anyRecording()) {
      status("현재 카메라를 사용 중이에요. 녹화를 종료한 뒤 이동하세요.");
      return;
    }

    for (const s of SIDES) {
      stopTracking(s);
      media[s].manual = false;
      $(s + "Video").pause();
    }
  }

  page = next;
  for (const id of PAGES) $(id).hidden = id !== page;

  document.querySelectorAll("#nav [data-page]").forEach(button => {
    const active = button.dataset.page === page;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });

  if (page === "capture") SIDES.forEach(draw);
  if (page === "report") renderReport();
  if (page === "history") renderHistory();

  window.scrollTo(0, 0);
}

document.addEventListener("click", event => {
  const button = event.target.closest("[data-page]");
  if (button) showPage(button.dataset.page);
});

for (const key of FIELDS) {
  $(key).addEventListener("input", () => {
    record[key] = $(key).value;
    autosave();
  });
}

/* 측정 계산 */

function calculateAngle(points, aspect) {
  const [a, b, c] = points.map(([x, y]) => [x * aspect, y]);
  const ux = a[0] - b[0], uy = a[1] - b[1];
  const uLength = Math.hypot(ux, uy);
  if (uLength < 0.002) return null;

  if (!c) {
    return Math.atan2(Math.abs(ux), Math.abs(uy)) * 180 / Math.PI;
  }

  const vx = c[0] - b[0], vy = c[1] - b[1];
  const vLength = Math.hypot(vx, vy);
  if (vLength < 0.002) return null;

  const cosine = (ux * vx + uy * vy) / (uLength * vLength);
  return 180 - Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
}

function peak(rows) {
  let best = null;
  for (const p of rows) {
    if (!best || p.a > best.a) best = p;
  }
  return best;
}

function firstAtOrAfter(rows, time) {
  let low = 0, high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (rows[mid].t < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

function nearest(rows, time) {
  const i = firstAtOrAfter(rows, time);
  const before = rows[i - 1], after = rows[i];
  if (!before) return after;
  if (!after) return before;
  return time - before.t <= after.t - time ? before : after;
}

function repetitionCount(rows) {
  let low = Infinity, high = -Infinity;
  let waitingForRise = true, count = 0, last = null;

  for (const p of rows) {
    if (last !== null && p.t - last > 1) {
      low = Infinity;
      high = -Infinity;
      waitingForRise = true;
    }
    last = p.t;
    low = Math.min(low, p.a);
    high = Math.max(high, p.a);

    if (waitingForRise && p.a - low >= 10) {
      waitingForRise = false;
      high = p.a;
    } else if (!waitingForRise && high - p.a >= 10) {
      count++;
      waitingForRise = true;
      low = p.a;
    }
  }
  return count;
}

function clock(s) {
  return media[s].stream
    ? Math.max(0, (performance.now() - media[s].startedAt) / 1000)
    : $(s + "Video").currentTime || 0;
}

function duration(s) {
  const length = $(s + "Video").duration;
  return Number.isFinite(length) && length > 0 ? length : media[s].duration;
}

function takePhoto(source) {
  const width = source.videoWidth || source.width;
  const height = source.videoHeight || source.height;
  if (!width || !height) return "";

  const scale = Math.min(1, 400 / Math.max(width, height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width * scale));
  c.height = Math.max(1, Math.round(height * scale));
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.68);
}

function addMeasurement(s, points, time, manual, frame) {
  const v = $(s + "Video");
  const a = calculateAngle(points, v.videoWidth / v.videoHeight);
  if (a === null) {
    message(s, "관절점 두 개가 너무 가까워요. 다시 입력하세요.");
    return false;
  }

  const rows = record[s];
  const candidate = nearest(rows, time);
  const old = candidate && Math.abs(candidate.t - time) < 0.03 ? candidate : null;

  // 사용자가 보정한 시점은 자동 추적이 덮어쓰지 않는다.
  if (old?.manual && !manual) return false;

  const previousPeak = peak(rows);
  const beforePhoto = record.photos[s] || "";
  if (old) rows.splice(rows.indexOf(old), 1);

  const point = { t: time, a, xy: points, manual };
  rows.splice(firstAtOrAfter(rows, time), 0, point);

  const best = peak(rows);
  if (best === point) record.photos[s] = takePhoto(frame);
  else if (old && previousPeak === old) delete record.photos[s];

  const m = media[s];
  if (manual) {
    m.undo.push({ old, point, beforePhoto, afterPhoto: record.photos[s] || "" });
    if (m.undo.length > 50) m.undo.shift();
    m.redo = [];
  } else {
    m.undo = [];
    m.redo = [];
  }

  autosave();
  draw(s);
  return true;
}

function editMeasurement(s, undo) {
  const m = media[s];
  if (m.tracking) return message(s, "자동 추적을 먼저 정지하세요.");

  const from = undo ? m.undo : m.redo;
  const to = undo ? m.redo : m.undo;
  const edit = from.pop();
  if (!edit) return message(s, "적용할 보정 기록이 없어요.");

  const remove = undo ? edit.point : edit.old;
  const insert = undo ? edit.old : edit.point;
  if (remove) record[s] = record[s].filter(p => p !== remove);
  if (insert) record[s].splice(firstAtOrAfter(record[s], insert.t), 0, insert);

  record.photos[s] = undo ? edit.beforePhoto : edit.afterPhoto;
  to.push(edit);
  autosave();
  draw(s);
}

function clearMeasurements(s) {
  record[s] = [];
  delete record.photos[s];
  media[s].undo = [];
  media[s].redo = [];
  media[s].points = [];
  media[s].manual = false;
  autosave();
}

$("region").onchange = () => {
  const next = $("region").value;
  if (SIDES.some(s => record[s].length) &&
      !confirm("측정 부위를 바꾸면 현재 초안의 좌우 측정점이 초기화됩니다. 계속할까요?")) {
    $("region").value = record.region;
    return;
  }

  SIDES.forEach(clearMeasurements);
  record.region = next;
  refreshFields();
  persist();
};

/* 캔버스와 그래프 */

function surface(canvas, fixedHeight) {
  const width = Math.max(1, Math.round(canvas.clientWidth || 360));
  const height = Math.max(1, Math.round(fixedHeight || canvas.clientHeight || 180));
  const scale = Math.min(window.devicePixelRatio || 1, 2);

  const pixelsWide = Math.round(width * scale);
  const pixelsHigh = Math.round(height * scale);
  if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
    canvas.width = pixelsWide;
    canvas.height = pixelsHigh;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function videoBox(video, width, height) {
  const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

function drawGraph(canvas, rows, side, time = null, limits = null) {
  const { ctx, width, height } = surface(canvas, 145);
  ctx.font = "12px sans-serif";
  ctx.fillStyle = "#526b76";

  if (!rows.length) {
    ctx.fillText("측정 후 시간별 각도가 표시됩니다.", 8, 70);
    return;
  }

  const end = limits?.end || Math.max(1, rows[rows.length - 1].t);
  const top = limits?.top || Math.max(10, Math.ceil(peak(rows).a / 10) * 10);
  const x = t => 36 + (width - 54) * t / end;
  const y = a => height - 24 - (height - 44) * a / top;

  for (const tick of [0, top / 2, top]) {
    ctx.fillStyle = "#526b76";
    ctx.fillText(`${tick}°`, 1, y(tick) + 4);
    ctx.fillStyle = "#d7e2e3";
    ctx.fillRect(36, y(tick), width - 54, 1);
  }

  ctx.fillStyle = COLOR[side];
  ctx.strokeStyle = COLOR[side];
  ctx.lineWidth = 2;
  ctx.beginPath();

  rows.forEach((p, i) => {
    if (i && p.t - rows[i - 1].t < 1) ctx.lineTo(x(p.t), y(p.a));
    else ctx.moveTo(x(p.t), y(p.a));
    ctx.fillRect(x(p.t) - 1, y(p.a) - 1, 2, 2);
  });
  ctx.stroke();

  if (time !== null && time <= end) {
    ctx.fillStyle = "#233e50";
    ctx.fillRect(x(time), 10, 1, height - 32);
  }

  ctx.fillStyle = "#526b76";
  ctx.fillText("0초", 32, height - 4);
  ctx.fillText(`${end.toFixed(1)}초`, width - 54, height - 4);
}

function draw(s) {
  if (page !== "capture") return;

  const v = $(s + "Video"), m = media[s];
  const { ctx, width, height } = surface($(s + "Layer"));
  const rows = record[s], time = clock(s);

  if (v.videoWidth && v.videoHeight) {
    const b = videoBox(v, width, height);
    const pos = ([x, y]) => [b.x + x * b.w, b.y + y * b.h];
    const near = nearest(rows, time);
    const points = m.manual ? m.points :
      near && Math.abs(near.t - time) < 0.25 ? near.xy : [];

    if ($("trail").checked) {
      ctx.beginPath();
      let last = -Infinity;
      for (let i = firstAtOrAfter(rows, time - 2); i < rows.length; i++) {
        const p = rows[i];
        if (p.t > time) break;
        const xy = pos(p.xy[0]);
        if (p.t - last > 0.45) ctx.moveTo(...xy);
        else ctx.lineTo(...xy);
        last = p.t;
      }
      ctx.strokeStyle = "#ffbd58";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if ($("bones").checked || m.manual) {
      ctx.beginPath();
      points.map(pos).forEach((p, i) =>
        i ? ctx.lineTo(...p) : ctx.moveTo(...p)
      );
      ctx.strokeStyle = "#4df0bf";
      ctx.lineWidth = 4;
      ctx.stroke();

      points.map(pos).forEach(p => {
        ctx.beginPath();
        ctx.arc(...p, 5, 0, Math.PI * 2);
        ctx.fillStyle = "white";
        ctx.fill();
      });
    }
  }

  $(s + "Time").textContent = `${time.toFixed(2)}초`;
  const length = duration(s);
  if (length) {
    $(s + "Seek").max = length;
    $(s + "Seek").value = time;
  }
  drawGraph($(s + "Chart"), rows, s, time);
}

/* 자동 추적 */

const POSE_BASE =
  "https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/";

let poseLoading = null;

function loadPose() {
  if (window.Pose) return Promise.resolve();

  if (!poseLoading) {
    poseLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = POSE_BASE + "pose.js";
      script.onload = resolve;
      script.onerror = () => {
        poseLoading = null;
        script.remove();
        reject(new Error("자동 추적 모듈을 열 수 없어요. 인터넷 연결을 확인하세요."));
      };
      document.head.append(script);
    });
  }
  return poseLoading;
}

function stopTracking(s) {
  const m = media[s];
  m.token++;
  m.tracking = false;
  $(s + "Auto").textContent = "자동 추적";
}

async function track(s) {
  const m = media[s], v = $(s + "Video");

  if (m.tracking) {
    stopTracking(s);
    if (!m.stream) v.pause();
    return message(s, "자동 추적을 정지했어요.");
  }
  if (!v.videoWidth || m.starting || m.stopping) {
    return message(s, "먼저 영상이나 카메라를 여세요.");
  }

  const token = ++m.token;
  m.tracking = true;
  m.manual = false;
  $(s + "Auto").textContent = "추적 정지";
  message(s, "자동 추적 모듈을 준비하고 있어요.");

  let engine;
  try {
    await loadPose();
    if (token !== m.token) return;

    engine = new window.Pose({ locateFile: name => POSE_BASE + name });
    engine.setOptions({
      modelComplexity: 0,
      smoothLandmarks: true,
      minDetectionConfidence: 0.55,
      minTrackingConfidence: 0.55
    });

    const frame = document.createElement("canvas");
    frame.width = Math.min(640, v.videoWidth);
    frame.height = Math.max(1, Math.round(frame.width * v.videoHeight / v.videoWidth));
    const ctx = frame.getContext("2d");
    let sampleTime = 0;

    engine.onResults(result => {
      if (token !== m.token) return;

      const points = TESTS[record.region][s].map(
        i => result.poseLandmarks?.[i]
      );

      if (points.some(p =>
        !p || (p.visibility ?? 0) < 0.55 ||
        !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1
      )) {
        message(s, "관절 인식 부족 · 가려진 관절과 촬영 방향을 확인하세요.");
        return;
      }

      addMeasurement(s, points.map(p => [p.x, p.y]), sampleTime, false, frame);
      message(s, "자동 추적 중");
    });

    // 첫 프레임으로 모델을 준비한 다음 파일 재생을 시작한다.
    sampleTime = clock(s);
    ctx.drawImage(v, 0, 0, frame.width, frame.height);
    await engine.send({ image: frame });
    if (token !== m.token) return;

    if (!m.stream) await v.play();
    let lastTime = sampleTime;

    while (token === m.token && !v.ended) {
      const time = clock(s);
      if (!v.paused && v.readyState >= 2 && Math.abs(time - lastTime) >= 0.1) {
        lastTime = sampleTime = time;
        ctx.drawImage(v, 0, 0, frame.width, frame.height);
        await engine.send({ image: frame });
      }
      await wait(35);
    }
    if (token === m.token) message(s, "영상 분석을 마쳤어요.");
  } catch (err) {
    if (token === m.token) {
      message(s, err.message || "자동 추적을 시작할 수 없어요. 수동 보정을 사용할 수 있어요.");
    }
  } finally {
    if (token === m.token) stopTracking(s);
    if (engine) {
      try { await engine.close(); } catch {}
    }
  }
}

/* 영상 열기와 카메라 녹화 */

function releaseVideo(s) {
  const m = media[s], v = $(s + "Video");
  stopTracking(s);
  v.pause();
  v.srcObject = null;
  v.removeAttribute("src");
  v.load();
  if (m.url) URL.revokeObjectURL(m.url);
  m.url = "";
  m.blob = null;
  m.duration = 0;
  m.manual = false;
  m.points = [];
  $(s + "Seek").max = 1;
  $(s + "Seek").value = 0;
}

function attachVideo(s, blob, name, length = 0) {
  releaseVideo(s);
  const m = media[s], v = $(s + "Video");
  m.blob = blob;
  m.duration = length;
  m.url = URL.createObjectURL(blob);
  v.src = m.url;
  v.playbackRate = Number($("speed").value);
  record.mediaNames[s] = name;
  autosave();
}

async function refreshDevices() {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter(d => d.kind === "videoinput" && d.deviceId);

    for (const s of SIDES) {
      const select = $(s + "Device"), previous = select.value;
      select.replaceChildren(new Option("기본 후면 카메라", ""));
      devices.forEach((d, i) =>
        select.add(new Option(d.label || `카메라 ${i + 1}`, d.deviceId))
      );
      if (devices.some(d => d.deviceId === previous)) select.value = previous;
    }
  } catch {
    // 장치 목록을 제공하지 않는 경우 기본 카메라 버튼을 사용한다.
  }
}

function fileExtension(type) {
  if (type.includes("mp4")) return "mp4";
  if (type.includes("quicktime")) return "mov";
  return "webm";
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function startCamera(s) {
  const m = media[s], v = $(s + "Video");
  if (recording(s)) return;

  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return message(s, "HTTPS 주소에서 카메라 권한을 허용하거나 기기로 찍은 영상을 여세요.");
  }

  if ((record[s].length || m.blob) &&
      !confirm(`${SIDE[s]} 영상과 측정값을 새 녹화로 교체할까요? 필요한 원본 영상은 먼저 저장하세요.`)) {
    return;
  }

  m.starting = true;
  $(s + "Camera").disabled = true;
  let stream;

  try {
    const deviceId = $(s + "Device").value;
    stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId
        ? { deviceId: { exact: deviceId } }
        : { facingMode: { ideal: "environment" } },
      audio: false
    });

    const type = ["video/mp4", "video/webm;codecs=vp8", "video/webm"]
      .find(t => MediaRecorder.isTypeSupported?.(t));
    const recorder = type
      ? new MediaRecorder(stream, { mimeType: type })
      : new MediaRecorder(stream);

    const chunks = [];
    recorder.ondataavailable = e => {
      if (e.data.size) chunks.push(e.data);
    };

    recorder.onstop = () => {
      const length = Math.max(0, (performance.now() - m.startedAt) / 1000);
      stream.getTracks().forEach(t => t.stop());
      m.stream = null;
      m.recorder = null;
      m.stopping = false;
      stopTracking(s);

      const mime = recorder.mimeType || chunks[0]?.type || "video/webm";
      const blob = new Blob(chunks, { type: mime });

      if (blob.size) {
        const name = `${record.athlete || "선수"}-${SIDE[s]}-${record.date}.${fileExtension(mime)}`;
        attachVideo(s, blob, name, length);
        message(s, "녹화 완료 · 원본 영상 저장을 눌러 기기에 보관하세요.");
      } else {
        releaseVideo(s);
        message(s, "녹화된 영상 데이터가 없어요.");
      }

      $(s + "Camera").disabled = false;
      $(s + "Stop").disabled = true;
      draw(s);
    };

    stopTracking(s);
    v.srcObject = stream;
    await v.play();
    recorder.start(500);

    if (m.url) URL.revokeObjectURL(m.url);
    m.url = "";
    m.blob = null;
    m.duration = 0;
    m.stream = stream;
    m.recorder = recorder;
    m.startedAt = performance.now();
    clearMeasurements(s);
    delete record.mediaNames[s];

    $(s + "Stop").disabled = false;
    message(s, "녹화 중 · 자동 추적을 누르면 움직임 측정도 시작돼요.");
    refreshDevices();
  } catch {
    stream?.getTracks().forEach(t => t.stop());
    v.srcObject = null;
    if (m.url) v.src = m.url;
    $(s + "Camera").disabled = false;
    message(s, "카메라를 열 수 없어요. 권한과 다른 앱의 카메라 사용 상태를 확인하세요.");
  } finally {
    m.starting = false;
  }
}

function stopCamera(s) {
  const m = media[s];
  if (m.recorder?.state !== "recording" || m.stopping) return;
  m.stopping = true;
  stopTracking(s);
  $(s + "Stop").disabled = true;
  m.recorder.stop();
}

for (const s of SIDES) {
  const m = media[s], v = $(s + "Video"), layer = $(s + "Layer");

  $(s + "File").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (recording(s)) return message(s, "먼저 녹화를 종료하세요.");

    const reconnect = record[s].length > 0 &&
      record.mediaNames[s] === file.name &&
      confirm("기존에 측정한 원본 영상인가요? 확인하면 저장된 좌표에 다시 연결합니다.");

    if (!reconnect && (record[s].length || m.blob) &&
        !confirm(`${SIDE[s]} 영상과 측정값을 교체할까요?`)) return;

    if (!reconnect) clearMeasurements(s);
    attachVideo(s, file, file.name);
    message(s, reconnect ? "기존 좌표에 원본 영상을 연결했어요." : "영상을 열었어요.");
  };

  $(s + "Camera").onclick = () => startCamera(s);
  $(s + "Stop").onclick = () => stopCamera(s);
  $(s + "Auto").onclick = () => track(s);
  $(s + "Undo").onclick = () => editMeasurement(s, true);
  $(s + "Redo").onclick = () => editMeasurement(s, false);

  $(s + "Download").onclick = () => {
    if (!m.blob) return message(s, "녹화를 종료하거나 영상을 먼저 여세요.");
    download(m.blob, record.mediaNames[s] || `측정영상.${fileExtension(m.blob.type)}`);
  };

  $(s + "Play").onclick = async () => {
    if (!m.blob || recording(s)) return;
    m.manual = false;
    if (!v.paused) v.pause();
    else {
      try { await v.play(); }
      catch { message(s, "이 브라우저에서 영상을 재생할 수 없어요."); }
    }
  };

  $(s + "Manual").onclick = () => {
    if (!m.blob || !v.videoWidth || recording(s)) {
      return message(s, "영상을 열거나 녹화를 종료한 뒤 보정하세요.");
    }

    stopTracking(s);
    v.pause();
    m.points = [];
    m.manual = true;
    message(s, `화면에서 ${TESTS[record.region].points.join(" → ")} 순서로 눌러주세요.`);
    draw(s);
  };

  layer.onpointerdown = event => {
    if (!m.manual) return;
    const rect = layer.getBoundingClientRect();
    const b = videoBox(v, rect.width, rect.height);
    const x = (event.clientX - rect.left - b.x) / b.w;
    const y = (event.clientY - rect.top - b.y) / b.h;

    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    m.points.push([x, y]);

    const labels = TESTS[record.region].points;
    if (m.points.length === labels.length) {
      m.manual = false;
      if (addMeasurement(s, m.points, v.currentTime, true, v)) {
        message(s, "이 시점의 수동 측정값을 기록했어요.");
      }
    } else {
      message(s, `다음 관절 · ${labels[m.points.length]}`);
    }
    draw(s);
  };

  function seek(time) {
    const length = duration(s);
    if (!m.blob || !length) return;
    stopTracking(s);
    m.manual = false;
    v.pause();
    v.currentTime = Math.max(0, Math.min(length, time));
  }

  $(s + "Seek").oninput = event => seek(Number(event.target.value));

  $(s + "Chart").onclick = event => {
    const rows = record[s];
    if (!rows.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const end = Math.max(1, rows[rows.length - 1].t);
    seek((event.clientX - rect.left - 36) / (rect.width - 54) * end);
  };

  for (const name of ["loadedmetadata", "seeked", "timeupdate"]) {
    v.addEventListener(name, () => draw(s));
  }

  v.addEventListener("error", () =>
    message(s, "영상 형식과 파일 상태를 확인하세요.")
  );
}

$("speed").onchange = () => {
  for (const s of SIDES) {
    if (!recording(s)) $(s + "Video").playbackRate = Number($("speed").value);
  }
};

$("bones").onchange = $("trail").onchange = () => SIDES.forEach(draw);

$("syncPlay").onclick = async () => {
  if (SIDES.some(s => recording(s) || !media[s].blob || !$(s + "Video").videoWidth)) {
    return status("좌우에 재생할 영상을 하나씩 준비하세요.");
  }

  const videos = SIDES.map(s => $(s + "Video"));
  const time = Math.min(...videos.map(v => v.currentTime));

  try {
    for (const s of SIDES) {
      media[s].manual = false;
      $(s + "Video").currentTime = time;
    }
    await Promise.all(videos.map(v => v.play()));
  } catch {
    videos.forEach(v => v.pause());
    status("양쪽 영상의 재생 가능 여부를 확인하세요.");
  }
};

$("syncPause").onclick = () => {
  for (const s of SIDES) {
    if (!recording(s)) $(s + "Video").pause();
  }
};

$("speak").onclick = () => {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    return status("이 브라우저는 음성 안내를 지원하지 않아요.");
  }
  speechSynthesis.cancel();
  const line = new SpeechSynthesisUtterance(TESTS[record.region].guide);
  line.lang = "ko-KR";
  speechSynthesis.speak(line);
};

/* 리포트와 날짜별 비교 */

function renderPrintNotes() {
  const box = $("printNotes");
  box.replaceChildren();

  const entries = [
    ["통증 자가 기록", record.pain === "" ? "" : `${record.pain} / 10`],
    ["선수의 느낌", record.feeling],
    ["지도자 관찰", record.note],
    ["다음 지도 계획", record.plan]
  ];

  for (const [label, value] of entries) {
    if (!value) continue;
    const p = element("p", undefined, "print-note");
    p.append(element("strong", label + "　"), document.createTextNode(value));
    box.append(p);
  }
}

function renderTrend(box) {
  const prior = db.records.filter(r =>
    r.id !== record.id &&
    r.athlete.trim() === record.athlete.trim() &&
    r.region === record.region &&
    r.date <= record.date
  );
  if (!prior.length) return;

  const visits = [...prior, record].sort((a, b) => a.date.localeCompare(b.date));
  const card = element("article");
  card.style.gridColumn = "1 / -1";
  card.append(element("h2", "같은 선수의 측정 변화"));
  card.append(element("small", "측정일 순서 · 왼쪽 청록색 / 오른쪽 주황색"));

  const canvas = element("canvas", undefined, "chart");
  card.append(canvas);
  box.append(card);

  const { ctx, width, height } = surface(canvas, 145);
  const values = visits.map(r => ({
    left: peak(r.left)?.a,
    right: peak(r.right)?.a
  }));

  let ceiling = 10;
  for (const row of values) {
    for (const s of SIDES) {
      if (Number.isFinite(row[s])) ceiling = Math.max(ceiling, row[s]);
    }
  }
  ceiling = Math.ceil(ceiling / 10) * 10;

  const x = i => 38 + (width - 68) * i / (visits.length - 1);
  const y = a => height - 26 - (height - 48) * a / ceiling;

  ctx.font = "12px sans-serif";
  for (const value of [0, ceiling / 2, ceiling]) {
    ctx.fillStyle = "#526b76";
    ctx.fillText(`${value}°`, 0, y(value) + 4);
    ctx.fillStyle = "#d7e2e3";
    ctx.fillRect(36, y(value), width - 60, 1);
  }

  for (const s of SIDES) {
    ctx.beginPath();
    ctx.strokeStyle = ctx.fillStyle = COLOR[s];
    ctx.lineWidth = 2;
    let connected = false;

    values.forEach((row, i) => {
      if (!Number.isFinite(row[s])) {
        connected = false;
        return;
      }
      if (connected) ctx.lineTo(x(i), y(row[s]));
      else ctx.moveTo(x(i), y(row[s]));
      ctx.fillRect(x(i) - 2, y(row[s]) - 2, 4, 4);
      connected = true;
    });
    ctx.stroke();
  }

  ctx.fillStyle = "#526b76";
  ctx.fillText(visits[0].date, 4, height - 4);
  ctx.fillText(visits[visits.length - 1].date, width - 78, height - 4);
}

function renderReport() {
  const test = TESTS[record.region];
  $("identity").textContent =
    [record.athlete || "이름 미입력", record.sport, record.date, test.name]
      .filter(Boolean).join(" · ");

  $("measureTitle").textContent = test.label;
  const left = peak(record.left), right = peak(record.right);
  $("difference").textContent = left && right
    ? `좌우 차이 ${formatAngle(Math.abs(left.a - right.a))}`
    : "양쪽 측정 후 차이 표시";

  // 양쪽 그래프의 시간축과 각도축을 같게 유지한다.
  const limits = {
    end: Math.max(1,
      record.left[record.left.length - 1]?.t || 0,
      record.right[record.right.length - 1]?.t || 0
    ),
    top: Math.max(10, Math.ceil(Math.max(left?.a || 0, right?.a || 0) / 10) * 10)
  };

  const box = $("results");
  box.replaceChildren();

  for (const s of SIDES) {
    const rows = record[s], best = peak(rows);
    const card = element("article");
    card.append(element("h2", `${SIDE[s]} · ${formatAngle(best?.a)}`));
    card.append(element("p", best
      ? `최대값 시점 ${best.t.toFixed(2)}초 · 측정 ${rows.length}점`
      : "저장된 측정점이 없어요."
    ));

    const canvas = element("canvas", undefined, "chart");
    card.append(canvas);

    if (rows.length) {
      card.append(element("small",
        `추정 반복 ${repetitionCount(rows)}회 · 각도가 10° 이상 증가했다가 10° 이상 감소한 횟수`
      ));
    }

    if (record.photos[s]) {
      const img = element("img", undefined, "photo");
      img.src = record.photos[s];
      img.alt = `${SIDE[s]} 최대 측정값 장면`;
      card.append(img);
    }

    box.append(card);
    drawGraph(canvas, rows, s, null, limits);
  }

  renderTrend(box);
  renderPrintNotes();
}

$("print").onclick = () => {
  renderReport();
  window.print();
};

window.addEventListener("beforeprint", renderReport);

/* 기록 저장·검색·백업 */

$("save").onclick = () => {
  if (!record.athlete.trim() || !record.date) {
    status("선수 이름과 측정일을 입력하세요.");
    showPage("setup");
    return;
  }
  if (!$("pain").checkValidity()) {
    return status("통증은 0~10 사이의 정수로 입력하세요.");
  }
  if (!SIDES.some(s => record[s].length)) {
    return status("한쪽 이상 측정한 뒤 저장하세요.");
  }

  record.athlete = record.athlete.trim();
  db.records = [clone(record), ...db.records.filter(r => r.id !== record.id)];

  if (persist()) {
    refreshFields();
    renderReport();
    status("이 기기에 선수 기록을 저장했어요.");
  }
};

function canSwitch() {
  if (anyRecording()) {
    status("녹화를 종료한 뒤 작업을 전환하세요.");
    return false;
  }

  const hasWork = Boolean(record.athlete || record.sport || record.feeling ||
    record.note || record.plan || record.pain ||
    SIDES.some(s => record[s].length || media[s].blob));

  return !hasWork || confirm(
    "현재 작업을 닫을까요? 보관할 측정 기록과 원본 영상은 먼저 저장하세요."
  );
}

function openRecord(next) {
  for (const s of SIDES) {
    releaseVideo(s);
    media[s].undo = [];
    media[s].redo = [];
    message(s, next.mediaNames[s]
      ? `원본 영상 ‘${next.mediaNames[s]}’을 다시 열면 좌표를 연결할 수 있어요.`
      : "");
  }
  record = db.draft = clone(next);
  refreshFields();
  persist();
}

$("newRecord").onclick = () => {
  if (!canSwitch()) return;
  openRecord(newRecord());
  showPage("setup");
};

function renderHistory() {
  const query = $("search").value.trim().toLowerCase();
  const records = db.records.filter(r =>
    [r.athlete, r.sport, TESTS[r.region].name, r.date]
      .join(" ").toLowerCase().includes(query)
  ).sort((a, b) => b.date.localeCompare(a.date));

  const box = $("records");
  box.replaceChildren();

  if (!records.length) {
    box.append(element("p", "조건에 맞는 선수 기록이 없어요."));
    return;
  }

  for (const r of records) {
    const card = element("article");
    card.append(element("h2", `${r.athlete} · ${TESTS[r.region].name}`));
    card.append(element("p", [r.date, r.sport].filter(Boolean).join(" · ")));
    card.append(element("p",
      `왼쪽 ${formatAngle(peak(r.left)?.a)}　오른쪽 ${formatAngle(peak(r.right)?.a)}`
    ));

    const button = element("button", "기록 열기");
    button.type = "button";
    button.onclick = () => {
      if (!canSwitch()) return;
      openRecord(r);
      showPage("report");
    };
    card.append(button);
    box.append(card);
  }
}

$("search").oninput = renderHistory;

$("exportData").onclick = () => {
  const backup = { version: 1, draft: record, records: db.records };
  const file = new Blob([JSON.stringify(backup)], { type: "application/json" });
  download(file, `silver-rehab-${today()}.json`);
};

$("importData").onchange = async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;

  try {
    const backup = JSON.parse(await file.text());
    if (backup.version !== 1 || !validRecord(backup.draft) ||
        !Array.isArray(backup.records) || !backup.records.every(validRecord)) {
      throw new Error("invalid");
    }
    if (!canSwitch()) return;

    const merged = new Map(db.records.map(r => [r.id, r]));

    // 같은 기록의 서로 다른 버전은 각각 보존한다.
    // 같은 백업을 다시 가져와도 이미 있는 사본을 추가하지 않는다.
    function contentKey(r) {
      const { id, ...content } = r;
      return JSON.stringify(content);
    }

    const seen = new Set(db.records.map(contentKey));
    for (const incoming of backup.records) {
      const key = contentKey(incoming);
      if (seen.has(key)) continue;

      const item = merged.has(incoming.id)
        ? { ...incoming, id: uid() }
        : incoming;
      merged.set(item.id, item);
      seen.add(key);
    }

    db.records = [...merged.values()];
    openRecord(backup.draft);
    renderHistory();
    if (persist()) status("백업에서 선수 기록과 측정 초안을 가져왔어요.");
  } catch {
    status("이 프로그램에서 내보낸 JSON 백업 파일을 선택하세요.");
  }
};

/* 화면 회전·크기 변경 */

let resizeFrame = 0;
window.addEventListener("resize", () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (page === "capture") SIDES.forEach(draw);
    if (page === "report") renderReport();
  });
});

refreshFields();
showPage("setup");
refreshDevices();
if (startupMessage) status(startupMessage);