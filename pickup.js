import { apiUrl } from './api.js';

const $ = (id) => document.getElementById(id);
const address = new URL(window.location.href);
const token = address.searchParams.get('photo') ?? address.pathname.split('/').pop();
const endpoint = apiUrl('/api/pickup/' + encodeURIComponent(token));
const message = $('pickup-message');
const photo = $('photo');
const download = $('download');
const retry = $('retry-pickup');
const expiry = $('pickup-expiry');
let expiryTimer;

function hidePhoto() {
  clearTimeout(expiryTimer);
  $('pickup-photo').hidden = true;
  photo.removeAttribute('src');
  download.hidden = true;
  download.removeAttribute('href');
  expiry.hidden = true;
}

function expired() {
  hidePhoto();
  retry.hidden = true;
  message.textContent = '取相連結已過期，這張拼圖已停止下載。';
}

async function loadPickup() {
  hidePhoto();
  retry.hidden = true;
  message.textContent = '正在讀取相片。';
  try {
    const response = await fetch(endpoint);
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
    photo.src = endpoint + '/image';
    await photo.decode();
    download.href = endpoint + '/download';
    $('pickup-photo').hidden = false;
    download.hidden = false;
    expiry.textContent = '下載至 ' + displayUntil;
    expiry.hidden = false;
    message.textContent = '可以把這張四格拼圖存到手機。';
    expiryTimer = setTimeout(expired, Math.max(0, data.expiresAt - data.serverNow));
  } catch {
    hidePhoto();
    message.textContent = '暫時未能讀取相片。請確認網絡連線，再試一次。';
    retry.hidden = false;
  }
}

retry.addEventListener('click', loadPickup);
loadPickup();
