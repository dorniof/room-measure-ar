// Room Measure AR (Quest) — WebXR Hit Test
// Работает в Meta Quest Browser. Требует secure context (https или localhost).
// На Quest 3/3S hit-test может работать даже без заранее созданного scene mesh (зависит от версии браузера).

const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });

const startBtn = document.getElementById('start');
const markBtn  = document.getElementById('mark');
const resetBtn = document.getElementById('reset');
const stepEl   = document.getElementById('step');
const outEl    = document.getElementById('out');
const reticle  = document.getElementById('reticle');

function resize() {
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  canvas.width  = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  gl.viewport(0,0,canvas.width,canvas.height);
}
window.addEventListener('resize', resize);
resize();

// Minimal GL: just clear transparent each frame
gl.clearColor(0,0,0,0);

const Steps = [
  { key:'left',   label:'Отметь точку на ЛЕВОЙ стене (примерно на уровне груди).' },
  { key:'right',  label:'Отметь точку на ПРАВОЙ стене (на том же уровне).' },
  { key:'front',  label:'Отметь точку на ПЕРЕДНЕЙ стене.' },
  { key:'back',   label:'Отметь точку на ЗАДНЕЙ стене.' },
  { key:'floor',  label:'Отметь точку на ПОЛУ (перед собой).' },
  { key:'ceil',   label:'Отметь точку на ПОТОЛКЕ (над собой).' },
];

let xrSession = null;
let xrRefSpace = null;
let viewerSpace = null;
let hitTestSource = null;

let stepIndex = 0;
const points = {}; // key -> {x,y,z}

function setUIState() {
  const s = Steps[stepIndex];
  stepEl.textContent = s ? `Шаг ${stepIndex+1}/6: ${s.label}` : `Готово ✅`;
  resetBtn.disabled = !xrSession;
  markBtn.disabled = !xrSession || !lastHitPose;
}

function resetAll() {
  stepIndex = 0;
  for (const k of Object.keys(points)) delete points[k];
  outEl.textContent = '';
  setUIState();
}

resetBtn.addEventListener('click', resetAll);

function dist(a,b) {
  const dx=a.x-b.x, dy=a.y-b.y, dz=a.z-b.z;
  return Math.hypot(dx,dy,dz);
}

function fmtM(m) { return `${m.toFixed(2)} m`; }

function computeAndShow() {
  const left  = points.left, right = points.right;
  const front = points.front, back = points.back;
  const floor = points.floor, ceil = points.ceil;

  const width  = dist(left, right);
  const length = dist(front, back);
  const height = Math.abs(ceil.y - floor.y);
  const diag   = Math.hypot(width, length);

  outEl.textContent =
`Результат:
Width  (ширина):  ${fmtM(width)}
Length (длина):   ${fmtM(length)}
Height (высота):  ${fmtM(height)}
Diagonal (диаг.): ${fmtM(diag)}

Подсказка: если размеры выглядят странно — нажми «Сброс» и отметь точки ещё раз,
старайся держать контроллер ровно и ставить точки на противоположных стенах.`;
}

let lastHitPose = null;

function markCurrentPoint() {
  if (!lastHitPose) return;
  const s = Steps[stepIndex];
  if (!s) return;

  points[s.key] = { x:lastHitPose.x, y:lastHitPose.y, z:lastHitPose.z };

  stepIndex++;
  if (stepIndex >= Steps.length) {
    stepIndex = Steps.length; // lock
    computeAndShow();
  }
  lastHitPose = null;
  setUIState();
}

markBtn.addEventListener('click', markCurrentPoint);

// Controller select triggers marking too
function onSelect() { markCurrentPoint(); }

async function startAR() {
  if (!navigator.xr) {
    alert("WebXR не поддерживается в этом браузере.");
    return;
  }

  const supported = await navigator.xr.isSessionSupported('immersive-ar').catch(()=>false);
  if (!supported) {
    alert("immersive-ar не поддерживается. Открой в Meta Quest Browser на Quest 3/3S.");
    return;
  }

  xrSession = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['local-floor', 'hit-test'],
    optionalFeatures: ['dom-overlay'],
    domOverlay: { root: document.body }
  });

  xrSession.addEventListener('end', () => {
    xrSession = null;
    hitTestSource = null;
    xrRefSpace = null;
    viewerSpace = null;
    lastHitPose = null;
    reticle.style.opacity = 0;
    markBtn.disabled = true;
    resetBtn.disabled = true;
    startBtn.disabled = false;
    startBtn.textContent = '▶ Запустить AR';
    stepEl.textContent = 'AR остановлен.';
  });

  xrSession.addEventListener('select', onSelect);

  await gl.makeXRCompatible();
  const xrLayer = new XRWebGLLayer(xrSession, gl);
  xrSession.updateRenderState({ baseLayer: xrLayer });

  xrRefSpace = await xrSession.requestReferenceSpace('local-floor');
  viewerSpace = await xrSession.requestReferenceSpace('viewer');
  hitTestSource = await xrSession.requestHitTestSource({ space: viewerSpace });

  startBtn.disabled = true;
  startBtn.textContent = 'AR запущен';
  markBtn.disabled = false;
  resetBtn.disabled = false;
  resetAll();

  xrSession.requestAnimationFrame(onXRFrame);
}

startBtn.addEventListener('click', startAR);

function onXRFrame(t, frame) {
  const session = frame.session;
  session.requestAnimationFrame(onXRFrame);

  const pose = frame.getViewerPose(xrRefSpace);
  if (!pose) return;

  const glLayer = session.renderState.baseLayer;
  gl.bindFramebuffer(gl.FRAMEBUFFER, glLayer.framebuffer);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // Hit test from viewer forward ray
  lastHitPose = null;
  const hits = frame.getHitTestResults(hitTestSource);
  if (hits.length > 0) {
    const hitPose = hits[0].getPose(xrRefSpace);
    if (hitPose) {
      const p = hitPose.transform.position;
      lastHitPose = { x: p.x, y: p.y, z: p.z };
      reticle.style.opacity = 1;
      markBtn.disabled = false;
    } else {
      reticle.style.opacity = 0;
      markBtn.disabled = true;
    }
  } else {
    reticle.style.opacity = 0;
    markBtn.disabled = true;
  }

  // Update step hint if finished
  setUIState();
}
