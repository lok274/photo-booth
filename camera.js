const SIZE = 1440;
const MARGIN = 28;
const GAP = 24;
const TILE = (SIZE - 2 * MARGIN - GAP) / 2;

export function stopCamera(video) {
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
}

export function hasCamera(video) {
  return video.srcObject?.getVideoTracks().some((track) => track.readyState === 'live') ?? false;
}

function firstFrame(video) {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('camera_timeout')), 7000);
    function finish(error) {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', loaded);
      if (error) reject(error);
      else resolve();
    }
    function loaded() {
      if (video.videoWidth) finish();
    }
    video.addEventListener('loadeddata', loaded);
    loaded();
  });
}

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('secure_camera_required');

  try {
    if (!hasCamera(video)) {
      stopCamera(video);
      video.srcObject = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      if (video.srcObject.getVideoTracks()[0]?.getSettings().facingMode === 'environment') {
        throw new Error('front_camera_unavailable');
      }
    }
    await video.play();
    await firstFrame(video);
  } catch (error) {
    stopCamera(video);
    throw error;
  }
}

export function newCollage() {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff8ed';
  context.fillRect(0, 0, SIZE, SIZE);
  return canvas;
}

export function captureFrame(video, collage, thumbnail, index) {
  if (!video.videoWidth || !video.videoHeight || !hasCamera(video) || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    throw new Error('camera_interrupted');
  }
  const scale = Math.min(1, SIZE / Math.max(video.videoWidth, video.videoHeight));
  const frame = document.createElement('canvas');
  frame.width = Math.round(video.videoWidth * scale);
  frame.height = Math.round(video.videoHeight * scale);
  const frameContext = frame.getContext('2d', { alpha: false });
  frameContext.translate(frame.width, 0);
  frameContext.scale(-1, 1);
  frameContext.drawImage(video, 0, 0, frame.width, frame.height);

  const side = Math.min(frame.width, frame.height);
  const x = MARGIN + (index % 2) * (TILE + GAP);
  const y = MARGIN + Math.floor(index / 2) * (TILE + GAP);
  const context = collage.getContext('2d', { alpha: false });
  context.drawImage(frame, (frame.width - side) / 2, (frame.height - side) / 2, side, side, x, y, TILE, TILE);
  thumbnail.getContext('2d').drawImage(collage, x, y, TILE, TILE, 0, 0, thumbnail.width, thumbnail.height);
  return new Promise((resolve) => frame.toBlob(resolve, 'image/jpeg', 0.92));
}

export async function readFrame(blob) {
  const photo = new Image();
  const url = URL.createObjectURL(blob);
  try {
    photo.src = url;
    await photo.decode();
    return photo;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function encodeCollage(canvas) {
  for (const quality of [0.88, 0.75, 0.62, 0.5]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= 1_750_000) return blob;
  }
  throw new Error('encode_failed');
}
