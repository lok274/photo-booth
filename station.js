import { captureFrame, drawGridThumbnails, encodeCollage, hasCamera, makeFilteredGrid,
  newCollage, normalizeGridFilters, openCamera, readFrame, stopCamera } from './camera.js?v=bb2de26187d7';
import { loadDraft, loadEventSettings, removeDraft, saveDraft, saveEventSettings } from './draft.js?v=bb2de26187d7';
import { saveStationSession, stationFetch } from './api.js?v=bb2de26187d7';
import { apiOrigin, cameraCheck } from './hosting.js?v=bb2de26187d7';
import { captureDate, defaultEvent, makeNewspaper, validateEvent } from './newspaper.js?v=bb2de26187d7';
import { encryptPhoto, newPhotoKey } from './photo-transfer.js?v=bb2de26187d7';

const $ = (id) => document.getElementById(id);
const video = $('camera');
const frameSlots = Array.from($('frames').children);
const thumbnails = frameSlots.map((slot) => slot.querySelector('canvas'));
const frameChoices = frameSlots.map((slot) => slot.querySelector('button'));
const filterChoices = $('filter-choices');
const filterButtons = Array.from(filterChoices.querySelectorAll('button'));
const eventFields = ['name', 'headline', 'description'];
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
  ready: ['準備拍照', `每張倒數 ${TICKS} 秒`, '開始拍照'],
  shooting: ['正在拍照', '', '拍攝中'],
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
let eventSettings = defaultEvent;
let pendingPreview = null;
let generatingPreview = false;
let filterFrame = 0;

function canChooseLayout() {
  return phase === 'review' && draft?.photos?.length === thumbnails.length;
}

function canChooseFilters() {
  return canChooseLayout() && (pendingPreview ?? draft).variant === 'grid' && draft.gridBlob instanceof Blob;
}

function render() {
  const [heading, help, label] = views[phase];
  const offline = navigator.onLine === false;
  const busy = ['loading', 'connecting', 'shooting', 'uploading'].includes(phase);
  const live = ['connecting', 'ready', 'shooting'].includes(phase);
  const photo = Boolean(previewUrl) && !live && phase !== 'loading';
  const takingPhotos = phase === 'ready' || phase === 'shooting';
  const pickup = phase === 'pickup';
  const canChoose = canChooseLayout();
  const layout = pendingPreview ?? draft;
  const choosingMain = canChoose && layout.variant === 'newspaper';
  const choosingFilter = canChooseFilters();
  const chosenFrame = choosingMain ? layout.mainIndex : choosingFilter ? filterFrame : -1;

  document.body.dataset.view = pickup ? 'pickup' : photo ? 'review' : takingPhotos ? 'capture' : 'setup';
  title.textContent = heading;
  const checkHelp = {
    camera: '可以試拍四張及重拍。手機取相服務尚未連接。',
    review: '可以試選版面和濾鏡。成品只在這部拍照亭上預覽。',
  };
  const helpElement = $('station-help');
  helpElement.textContent = cameraCheck ? checkHelp[phase] ?? help :
    choosingFilter ? '點小相選濾鏡，再確認取相。' : canChoose ? '選好一款成品，再確認取相。' : help;
  helpElement.hidden = !helpElement.textContent;
  $('main-action-label').textContent = cameraCheck && phase === 'review' ? '完成試拍' : label;
  action.disabled = busy || offline || generatingPreview;
  $('event-settings').hidden = cameraCheck || !['camera', 'ready'].includes(phase);
  $('event-settings').disabled = offline;
  $('retake').hidden = phase !== 'review';
  $('retake').disabled = offline || generatingPreview;
  $('camera-window').hidden = !live;
  $('collage').hidden = !photo;
  $('stage-placeholder').hidden = live || photo;
  $('placeholder-label').textContent = offline ? '拍照站暫停' : '鏡頭尚未開啟';
  $('stage').hidden = pickup || phase === 'expired';
  $('layout-choices').hidden = !canChoose;
  $('grid-choice').setAttribute('aria-pressed', String(layout?.variant !== 'newspaper'));
  $('newspaper-choice').setAttribute('aria-pressed', String(layout?.variant === 'newspaper'));
  $('preview-progress').hidden = !generatingPreview;
  $('qr-area').hidden = !pickup;
  $('frames-section').hidden = !takingPhotos && chosenFrame < 0;
  $('frames-heading').textContent = choosingMain ? '選擇頭版主相' : choosingFilter ? '選擇要調色的相片' : '拍攝進度';
  filterChoices.hidden = !choosingFilter;
  const selectedFilter = layout?.gridFilters?.[filterFrame] ?? 'original';
  for (const button of filterButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === selectedFilter));
  }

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
  const countLabel = chosenFrame >= 0 ? `第 ${chosenFrame + 1} 張` : `${captured} / 4`;
  if (frameCount.textContent !== countLabel) frameCount.textContent = countLabel;
  frameSlots.forEach((slot, index) => {
    slot.dataset.active = String(index === activeFrame);
    slot.dataset.filled = String(index < captured && !thumbnails[index].hidden);
    slot.dataset.selected = String(index === chosenFrame);
    frameChoices[index].hidden = chosenFrame < 0;
    frameChoices[index].setAttribute('aria-label', choosingFilter ? `調整第 ${index + 1} 張的濾鏡` : `用第 ${index + 1} 張做主相`);
    frameChoices[index].setAttribute('aria-pressed', slot.dataset.selected);
  });
}

function change(next, nextMessage = '', focus = false) {
  phase = next;
  message = nextMessage;
  render();
  if (focus) title.focus({ preventScroll: true });
}

function showPreview(blob, variant) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(blob);
  $('collage').src = previewUrl;
  $('collage').alt = variant === 'newspaper' ? '這一組的報紙頭版' : '這一組的四格拼圖';
}

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  $('collage').removeAttribute('src');
}

async function forgetDraft() {
  draft = null;
  draftSaved = false;
  filterFrame = 0;
  clearPreview();
  thumbnails.forEach((thumbnail) => { thumbnail.hidden = true; });
  captured = 0;
  await removeDraft().catch(() => {});
}

async function persistDraft() {
  draftSaved = !cameraCheck && await saveDraft(draft).then(() => true, () => false);
}

async function updatePreview() {
  generatingPreview = true;
  render();
  try {
    while (pendingPreview) {
      const next = pendingPreview;
      try {
        const blob = next.variant === 'newspaper'
          ? await makeNewspaper(draft.photos, next.mainIndex, draft.edition, draft.date)
          : await makeFilteredGrid(draft.gridBlob, next.gridFilters);
        const thumbnailGrid = next.variant === 'grid' ? blob : draft.gridBlob;
        const thumbnailImage = thumbnailGrid && await readFrame(thumbnailGrid);
        if (pendingPreview !== next) continue;
        if (thumbnailImage) drawGridThumbnails(thumbnailImage, thumbnails);
        draft = { ...draft, ...next, blob };
        pendingPreview = null;
        message = '';
        showPreview(blob, next.variant);
        await persistDraft();
      } catch {
        if (pendingPreview !== next) continue;
        pendingPreview = null;
        message = '暫時未能更新成品預覽，請再試一次。';
      }
    }
  } finally {
    generatingPreview = false;
    render();
  }
}

function queuePreview(next) {
  pendingPreview = next;
  if (generatingPreview) render();
  else void updatePreview();
}

function chooseLayout(variant, mainIndex = (pendingPreview ?? draft)?.mainIndex) {
  if (!canChooseLayout()) return;
  const current = pendingPreview ?? draft;
  if (current.variant === variant && current.mainIndex === mainIndex) return;
  queuePreview({ variant, mainIndex, gridFilters: current.gridFilters });
}

$('grid-choice').addEventListener('click', () => chooseLayout('grid'));
$('newspaper-choice').addEventListener('click', () => chooseLayout('newspaper'));
frameChoices.forEach((button, index) => {
  button.addEventListener('click', () => {
    if (canChooseFilters()) {
      filterFrame = index;
      render();
    } else {
      chooseLayout('newspaper', index);
    }
  });
});
filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    if (!canChooseFilters()) return;
    const { variant, mainIndex, gridFilters: currentFilters } = pendingPreview ?? draft;
    const filter = button.dataset.filter;
    if (currentFilters[filterFrame] === filter) return;
    const gridFilters = [...currentFilters];
    gridFilters[filterFrame] = filter;
    queuePreview({ variant, mainIndex, gridFilters });
  });
});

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
  const edition = { ...eventSettings };
  const frames = [];
  let date;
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
      date ??= captureDate(new Date());
      frames.push(captureFrame(video, canvas, thumbnails[index], index));
      thumbnails[index].hidden = false;
      captured = index + 1;
      activeFrame = -1;
      render();
      $('flash').hidden = false;
      await delay(135);
      $('flash').hidden = true;
    }
    const [blob, photos] = await Promise.all([encodeCollage(canvas), Promise.all(frames)]);
    draft = { group: crypto.randomUUID(), blob, confirmed: false, variant: 'grid' };
    const hasPhotos = photos.every((frame) => frame instanceof Blob);
    if (hasPhotos) Object.assign(draft, { gridBlob: blob, photos, edition, date, mainIndex: 0, gridFilters: normalizeGridFilters() });
    showPreview(blob);
    await persistDraft();
    change('review', hasPhotos ? '' : '暫時未能製作報紙頭版，可以取四格拼圖。', true);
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
  if (!draft || generatingPreview || navigator.onLine === false) return;
  change('uploading');
  const { group, blob, variant, photoKey } = draft;
  draft = { group, blob, variant, confirmed: true };
  if (apiOrigin) draft.photoKey = photoKey ?? newPhotoKey();
  await persistDraft();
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
    thumbnails.forEach((thumbnail) => { thumbnail.hidden = true; });
    await removeDraft().catch(() => {});
    change('pickup', '', true);
  } catch {
    change('retry', draftSaved ? '' : '相片留在這個畫面。上傳成功前，請保持此頁開啟。', true);
  }
}

action.addEventListener('click', async () => {
  if (navigator.onLine === false || generatingPreview) return;
  switch (phase) {
    case 'locked':
      openSettings();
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
  if (phase !== 'review' || generatingPreview || navigator.onLine === false) return;
  change('connecting');
  await forgetDraft();
  await shoot();
});

function openSettings() {
  const activation = phase === 'locked';
  $('activate-title').textContent = activation ? '啟用拍照站' : '活動設定';
  $('submit-activate').textContent = activation ? '啟用' : '儲存設定';
  $('activate-message').hidden = true;
  $('edition-fields').hidden = Boolean(draft);
  $('edition-fields').disabled = Boolean(draft);
  eventFields.forEach((field) => { $('event-' + field).value = eventSettings[field]; });
  dialog.showModal();
}

$('event-settings').addEventListener('click', openSettings);
$('cancel-activate').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  $('code').value = '';
});

$('activate-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('submit-activate');
  const error = $('activate-message');
  error.hidden = true;
  const activation = phase === 'locked';
  const { settings, field, error: validationError } = draft ? {} : validateEvent(
    Object.fromEntries(eventFields.map((key) => [key, $('event-' + key).value])),
  );
  if (validationError) {
    error.textContent = validationError;
    error.hidden = false;
    $('event-' + field).focus();
    return;
  }
  button.disabled = true;
  $('cancel-activate').disabled = true;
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
    let saved = true;
    if (settings) {
      eventSettings = settings;
      saved = await saveEventSettings(settings).then(() => true, () => false);
    }
    dialog.close();
    const nextPhase = activation ? draft ? draft.confirmed ? 'retry' : 'review' : 'camera' : phase;
    change(nextPhase, saved ? '' : '活動設定已套用。此瀏覽器未能儲存設定，重新開啟後請再輸入。', true);
  } catch {
    error.textContent = '暫時未能連線，請稍後再試。';
    error.hidden = false;
  } finally {
    button.disabled = false;
    $('cancel-activate').disabled = false;
  }
});

dialog.addEventListener('cancel', (event) => {
  if ($('submit-activate').disabled) event.preventDefault();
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
  const [saved, session, settings] = await Promise.all([
    loadDraft().catch(() => null),
    request('/api/station').catch(() => null),
    loadEventSettings().catch(() => null),
  ]);
  if (settings) eventSettings = settings;
  if (saved?.blob instanceof Blob && saved.blob.type === 'image/jpeg') {
    draft = { ...saved, gridFilters: normalizeGridFilters(saved.gridFilters) };
    draftSaved = true;
    captured = 4;
    showPreview(draft.blob, draft.variant);
    if (!saved.confirmed && saved.photos?.length === thumbnails.length) {
      try {
        const thumbnailGrid = saved.variant === 'newspaper' ? saved.gridBlob : saved.blob;
        if (thumbnailGrid instanceof Blob) {
          drawGridThumbnails(await readFrame(thumbnailGrid), thumbnails);
        } else {
          const photos = await Promise.all(saved.photos.map(readFrame));
          photos.forEach((image, index) => {
            const thumbnail = thumbnails[index];
            const side = Math.min(image.naturalWidth, image.naturalHeight);
            thumbnail.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2,
              (image.naturalHeight - side) / 2, side, side, 0, 0, thumbnail.width, thumbnail.height);
            thumbnail.hidden = false;
          });
        }
      } catch {
        const { group, blob, variant } = draft;
        draft = { group, blob, variant, confirmed: false };
      }
    }
  }
  const enabled = session?.data.enabled;
  change(enabled || (draft && !session) ? draft ? draft.confirmed ? 'retry' : 'review' : 'camera' : 'locked');
}

initialize();
