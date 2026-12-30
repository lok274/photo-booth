import { apiUrl } from './api.js?v=72e8968e3474';
import { apiOrigin } from './hosting.js?v=72e8968e3474';
import { decryptPhoto, validPhotoKey } from './photo-transfer.js?v=72e8968e3474';

const $ = (id) => document.getElementById(id);
const address = new URL(window.location.href);
const token = address.searchParams.get('photo') ?? address.pathname.split('/').pop();
const endpoint = apiUrl('/api/pickup/' + encodeURIComponent(token));
const key = new URLSearchParams(address.hash.slice(1)).get('k');
const message = $('pickup-message');
const retry = $('retry-pickup');
const expiry = $('pickup-expiry');
let expiryTimer;
const files = [
  { panel: $('pickup-photo'), photo: $('photo'), download: $('download'), prefix: '' },
  { panel: $('pickup-single'), photo: $('single-photo'), download: $('download-single'), prefix: 'single-' },
];

function hidePhoto() {
  clearTimeout(expiryTimer);
  $('pickup-actions').hidden = true;
  for (const file of files) {
    file.panel.hidden = true;
    file.photo.removeAttribute('src');
    file.download.hidden = true;
    file.download.removeAttribute('href');
    if (file.localImage) URL.revokeObjectURL(file.localImage);
    file.localImage = undefined;
  }
  expiry.hidden = true;
}

function expired() {
  hidePhoto();
  retry.hidden = true;
  message.textContent = '取相連結已過期。';
}

async function prepareFile(file, headers) {
  const imageUrl = endpoint + '/' + file.prefix + 'image';
  if (apiOrigin) {
    const response = await fetch(imageUrl, { headers });
    if (response.status === 410) return false;
    if (!response.ok) throw new Error('photo_unavailable');
    const bytes = await decryptPhoto(await response.arrayBuffer(), key);
    file.localImage = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  }
  file.photo.src = file.localImage || imageUrl;
  await file.photo.decode();
  file.download.href = file.localImage || endpoint + '/' + file.prefix + 'download';
  return true;
}

async function loadPickup() {
  hidePhoto();
  retry.hidden = true;
  message.textContent = '正在讀取相片。';
  if (apiOrigin && !validPhotoKey(key)) {
    message.textContent = '這個取相連結不完整，請重新掃描拍照站顯示的 QR code。';
    return;
  }
  try {
    const headers = apiOrigin ? { 'X-Photo-Key': key } : undefined;
    const response = await fetch(endpoint, { headers });
    if (response.status === 410) {
      expired();
      return;
    }
    if (response.status === 404) {
      message.textContent = '找不到這張相片。請確認你掃描的是這一組的取相碼。';
      return;
    }
    if (!response.ok) throw new Error('pickup_unavailable');
    const data = await response.json();
    const displayUntil = new Intl.DateTimeFormat('zh-HK', {
      month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }).format(data.expiresAt);
    const available = data.hasSingle ? files : files.slice(0, 1);
    for (const file of available) {
      if (!await prepareFile(file, headers)) {
        expired();
        return;
      }
    }
    const isPaper = files[0].photo.naturalHeight > files[0].photo.naturalWidth;
    $('main-label').textContent = isPaper ? '下載報紙頭版' : data.hasSingle ? '下載四格拼圖' : '下載相片';
    $('pickup-actions').classList.toggle('pair', Boolean(data.hasSingle));
    $('pickup-actions').hidden = false;
    for (const file of available) {
      file.panel.hidden = false;
      file.download.hidden = false;
    }
    expiry.textContent = '下載至 ' + displayUntil;
    expiry.hidden = false;
    message.textContent = data.hasSingle ? '兩份相片已準備好，請分別按下面兩個按鈕儲存。' : '可以把這張拍貼成品存到手機。';
    expiryTimer = setTimeout(expired, Math.max(0, data.expiresAt - data.serverNow));
  } catch {
    hidePhoto();
    message.textContent = '暫時未能讀取相片。請確認網絡連線，再試一次。';
    retry.hidden = false;
  }
}

retry.addEventListener('click', loadPickup);
loadPickup();
