import { apiUrl } from './api.js?v=5e4304b37644';
import { apiOrigin } from './hosting.js?v=5e4304b37644';
import { decryptPhoto, validPhotoKey } from './photo-transfer.js?v=5e4304b37644';

const $ = (id) => document.getElementById(id);
const address = new URL(window.location.href);
const token = address.searchParams.get('photo') ?? address.pathname.split('/').pop();
const endpoint = apiUrl('/api/pickup/' + encodeURIComponent(token));
const key = new URLSearchParams(address.hash.slice(1)).get('k');
const message = $('pickup-message');
const photo = $('photo');
const download = $('download');
const retry = $('retry-pickup');
const expiry = $('pickup-expiry');
let expiryTimer;
let localImage;

function hidePhoto() {
  clearTimeout(expiryTimer);
  $('pickup-photo').hidden = true;
  photo.removeAttribute('src');
  if (localImage) URL.revokeObjectURL(localImage);
  localImage = undefined;
  download.hidden = true;
  download.removeAttribute('href');
  expiry.hidden = true;
}

function expired() {
  hidePhoto();
  retry.hidden = true;
  message.textContent = '取相連結已過期，這張成品已停止下載。';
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
    if (apiOrigin) {
      const imageResponse = await fetch(endpoint + '/image', { headers });
      if (imageResponse.status === 410) {
        expired();
        return;
      }
      if (!imageResponse.ok) throw new Error('photo_unavailable');
      const imageBytes = await decryptPhoto(await imageResponse.arrayBuffer(), key);
      localImage = URL.createObjectURL(new Blob([imageBytes], { type: 'image/jpeg' }));
    }
    photo.src = localImage || endpoint + '/image';
    await photo.decode();
    download.href = localImage || endpoint + '/download';
    $('pickup-photo').hidden = false;
    download.hidden = false;
    expiry.textContent = '下載至 ' + displayUntil;
    expiry.hidden = false;
    message.textContent = '可以把這張拍貼成品存到手機。';
    expiryTimer = setTimeout(expired, Math.max(0, data.expiresAt - data.serverNow));
  } catch {
    hidePhoto();
    message.textContent = '暫時未能讀取相片。請確認網絡連線，再試一次。';
    retry.hidden = false;
  }
}

retry.addEventListener('click', loadPickup);
loadPickup();
