import { captureFrame, encodeCollage, hasCamera, newCollage, openCamera, stopCamera } from './camera.js?v=ab6bc01bcc0f';
import { loadDraft, removeDraft, saveDraft } from './draft.js?v=ab6bc01bcc0f';
import { saveStationSession, stationFetch } from './api.js?v=ab6bc01bcc0f';
import { apiOrigin, cameraCheck } from './hosting.js?v=ab6bc01bcc0f';
import { encryptPhoto, newPhotoKey } from './photo-transfer.js?v=ab6bc01bcc0f';

const $ = (id) => document.getElementById(id);
const video = $('camera');
const frameSlots = Array.from($('frames').children);
const thumbnails = frameSlots.map((slot) => slot.querySelector('canvas'));
const action = $('main-action');
const title = $('station-title');
const dialog = $('activate-dialog');
const notice = $('station-message');
const TICKS = 3;

const views = {
  loading: ['準備拍照', '正在連接拍照站。', '稍候'],
  locked: ['準備拍照', '請主辦方先啟用拍照站。', '啟用拍照站'],
  camera: ['開啟相機', '開啟前置鏡頭，在取景畫面中站好位置。', '開啟相機'],
  connecting: ['開啟相機', '請在瀏覽器允許使用相機。', '正在開啟'],
  ready: ['準備拍照', `望向鏡頭。每張相片前有 ${TICKS} 秒換姿勢。`, '開始拍照'],
  shooting: ['正在拍照', '留在畫面正中。倒數完就會拍下一張。', '拍攝中'],
  review: ['看看成品', '滿意便確認取相，也可以整組重拍。', '確認取相'],
  uploading: ['傳送成品', '上傳完成後會顯示這一組的取相碼。', '上傳中'],
  retry: ['未能上傳', '相片已保留，恢復連線後可以重試。', '重試上傳'],
  expired: ['取相已過期', '這一組的取相連結已經到期。', '返回拍照'],
  pickup: ['掃碼取相', '用手機掃描這一組的 QR code。取相連結有效 24 小時。', '下一組'],
};

let phase = 'loading';
let captured = 0;
let activeFrame = -1;
let draft = null;
let draftSaved = false;
let previewUrl = '';
let message = '';

function render() {
  const [heading, help, label] = views[phase];
  const offline = navigator.onLine === false;
  const busy = ['loading', 'connecting', 'shooting', 'uploading'].includes(phase);
  const live = ['connecting', 'ready', 'shooting'].includes(phase);
  const photo = Boolean(previewUrl) && !live && phase !== 'loading';

  title.textContent = heading;
  const checkHelp = {
    camera: '可以試拍四張及重拍。手機取相服務尚未連接。',
    review: '拼圖只在這部平板上預覽。可以整組重拍，或完成試拍。',
  };
  $('station-help').textContent = cameraCheck ? checkHelp[phase] ?? help : help;
  $('main-action-label').textContent = cameraCheck && phase === 'review' ? '完成試拍' : label;
  action.disabled = busy || offline;
  $('retake').hidden = phase !== 'review';
  $('retake').disabled = offline;
  $('camera-window').hidden = !live;
  $('collage').hidden = !photo;
  $('stage-placeholder').hidden = live || photo;
  $('placeholder-label').textContent = offline ? '拍照站暫停' : '鏡頭尚未開啟';
  $('frame-heading').textContent = photo ? '拼圖預覽' : '相機取景';
  $('qr-area').hidden = phase !== 'pickup';
  $('frames-section').hidden = phase === 'pickup';

  const status = $('station-status');
  const paused = offline || phase === 'retry';
  status.dataset.tone = paused ? 'warn' : live ? 'active' : 'neutral';
  const statusLabel = cameraCheck ? '相機試拍 · 取相未開放' : offline ? '網絡未連接' : phase === 'retry' ? '等候重試' :
    phase === 'locked' ? '等候啟用' : phase === 'connecting' ? '正在開啟相機' :
      live ? '相機已開啟' : '拍照站';
  if (status.textContent !== statusLabel) status.textContent = statusLabel;

  const visibleMessage = message || (offline ? '網絡未連接，拍照站暫停接待。' : '');
  notice.textContent = visibleMessage;
  notice.hidden = !visibleMessage;
  const frameCount = $('frame-count');
  const countLabel = `${captured} / 4`;
  if (frameCount.textContent !== countLabel) frameCount.textContent = countLabel;
  frameSlots.forEach((slot, index) => {
    slot.dataset.active = String(index === activeFrame);
    slot.dataset.filled = String(index < captured && !thumbnails[index].hidden);
  });
}

function change(next, nextMessage = '', focus = false) {
  phase = next;
  message = nextMessage;
  render();
  if (focus) title.focus({ preventScroll: true });
}

function showPreview(blob) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(blob);
  $('collage').src = previewUrl;
}

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  $('collage').removeAttribute('src');
}

async function forgetDraft() {
  draft = null;
  draftSaved = false;
  clearPreview();
  thumbnails.forEach((thumbnail) => { thumbnail.hidden = true; });
  captured = 0;
  await removeDraft().catch(() => {});
}

async function request(url, options) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 18_000);
  try {
    const response = await stationFetch(url, { ...options, signal: abort.signal });
    return { response, data: await response.json() };
  } finally {
    clearTimeout(timeout);
  }
}

function errorForCamera(error) {
  if (error.message === 'secure_camera_required') return '請用 HTTPS 網址開啟拍照站，瀏覽器才可啟用相機。';
  if (error.message === 'front_camera_unavailable') return '暫時未能使用前置鏡頭。請確認瀏覽器選用的是前置鏡頭，再試一次。';
  if (error.name === 'NotAllowedError') return '相機權限未開啟。請在瀏覽器允許使用相機，再按「開啟相機」。';
  if (error.name === 'NotFoundError') return '找不到相機。請確認這部裝置有可用的前置鏡頭。';
  return '暫時未能取得相機畫面。請確認相機可以使用，再試一次。';
}

async function enableCamera() {
  change('connecting');
  try {
    await openCamera(video);
    video.srcObject.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
      if (phase === 'ready') change('camera', '相機連線已中斷，請重新開啟。');
    }, { once: true }));
    change('ready');
    return true;
  } catch (error) {
    change('camera', errorForCamera(error));
    return false;
  }
}

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function shoot() {
  const canvas = newCollage();
  change('shooting');
  try {
    await openCamera(video);
    for (let index = 0; index < thumbnails.length; index += 1) {
      activeFrame = index;
      render();
      $('countdown-shot').textContent = `第 ${index + 1} 張`;
      for (let seconds = TICKS; seconds > 0; seconds -= 1) {
        $('countdown-number').textContent = seconds;
        $('countdown').hidden = false;
        await delay(1000);
      }
      $('countdown').hidden = true;
      captureFrame(video, canvas, thumbnails[index], index);
      thumbnails[index].hidden = false;
      captured = index + 1;
      activeFrame = -1;
      render();
      $('flash').hidden = false;
      await delay(135);
      $('flash').hidden = true;
    }
    const blob = await encodeCollage(canvas);
    draft = { group: crypto.randomUUID(), blob, confirmed: false };
    showPreview(blob);
    draftSaved = cameraCheck ? false : await saveDraft(draft).then(() => true, () => false);
    change('review', '', true);
  } catch {
    await forgetDraft();
    stopCamera(video);
    change('camera', '拍攝中斷。請重新開啟相機，再拍一次。', true);
  } finally {
    activeFrame = -1;
    $('countdown').hidden = true;
    $('flash').hidden = true;
    render();
  }
}

async function upload() {
  if (!draft || navigator.onLine === false) return;
  change('uploading');
  draft.confirmed = true;
  if (apiOrigin && !draft.photoKey) draft.photoKey = newPhotoKey();
  const saved = await saveDraft(draft).then(() => true, () => false);
  draftSaved = saved || draftSaved;
  try {
    const headers = apiOrigin
      ? { 'Content-Type': 'application/octet-stream', 'X-Photo-Key': draft.photoKey }
      : { 'Content-Type': 'image/jpeg' };
    const body = apiOrigin ? await encryptPhoto(await draft.blob.arrayBuffer(), draft.photoKey) : draft.blob;
    const { response, data } = await request('/api/photos/' + draft.group, {
      method: 'POST',
      headers,
      body,
    });
    if (response.status === 401) {
      saveStationSession();
      change('locked', '請主辦方重新啟用拍照站，然後重試上傳。', true);
      return;
    }
    if (response.status === 410) {
      await forgetDraft();
      change('expired', '', true);
      return;
    }
    if (!response.ok) throw new Error('upload_failed');

    $('qr-code').src = data.qr;
    $('pickup-link').href = data.url;
    draft = null;
    draftSaved = false;
    await removeDraft().catch(() => {});
    change('pickup', '', true);
  } catch {
    change('retry', draftSaved ? '' : '相片留在這個畫面。上傳成功前，請保持此頁開啟。', true);
  }
}

action.addEventListener('click', async () => {
  if (navigator.onLine === false) return;
  switch (phase) {
    case 'locked':
      $('activate-message').hidden = true;
      dialog.showModal();
      break;
    case 'camera':
      await enableCamera();
      break;
    case 'ready':
      await shoot();
      break;
    case 'review':
      if (cameraCheck) {
        change('loading');
        await forgetDraft();
        change(hasCamera(video) ? 'ready' : 'camera', '', true);
        break;
      }
      await upload();
      break;
    case 'retry':
      await upload();
      break;
    case 'pickup':
    case 'expired':
      change('loading');
      $('qr-code').removeAttribute('src');
      $('pickup-link').removeAttribute('href');
      await forgetDraft();
      change(hasCamera(video) ? 'ready' : 'camera', '', true);
      break;
  }
});

$('retake').addEventListener('click', async () => {
  if (phase !== 'review' || navigator.onLine === false) return;
  change('connecting');
  await forgetDraft();
  await shoot();
});

$('cancel-activate').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  $('code').value = '';
  action.focus();
});

$('activate-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('submit-activate');
  const error = $('activate-message');
  error.hidden = true;
  button.disabled = true;
  try {
    const { response, data } = await request('/api/station/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: $('code').value }),
    });
    if (!response.ok) {
      error.textContent = response.status === 401 ? '開站密碼不正確。' :
        response.status === 429 ? '嘗試次數過多，請稍後再試。' : '暫時未能啟用拍照站。';
      error.hidden = false;
      return;
    }
    saveStationSession(data.session);
    dialog.close();
    change(draft ? draft.confirmed ? 'retry' : 'review' : 'camera', '', true);
  } catch {
    error.textContent = '暫時未能連線，請稍後再試。';
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('offline', render);
window.addEventListener('online', render);
window.addEventListener('pagehide', () => stopCamera(video));
window.addEventListener('pageshow', (event) => {
  if (event.persisted && (phase === 'ready' || phase === 'shooting')) change('camera');
});

async function initialize() {
  if (cameraCheck) {
    change('camera');
    return;
  }
  const [saved, session] = await Promise.all([
    loadDraft().catch(() => null),
    request('/api/station').catch(() => null),
  ]);
  if (saved?.blob instanceof Blob && saved.blob.type === 'image/jpeg') {
    draft = saved;
    draftSaved = true;
    captured = 4;
    showPreview(draft.blob);
  }
  const enabled = session?.data.enabled;
  change(enabled || (draft && !session) ? draft ? draft.confirmed ? 'retry' : 'review' : 'camera' : 'locked');
}

initialize();
