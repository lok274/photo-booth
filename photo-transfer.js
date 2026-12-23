export function validPhotoKey(key) {
  return typeof key === 'string' && /^[0-9a-f]{64}$/.test(key);
}

export function newPhotoKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function keyBytes(key) {
  if (!validPhotoKey(key)) throw new Error('invalid_photo_key');
  return Uint8Array.from(key.match(/../g), value => Number.parseInt(value, 16));
}

export async function photoKeyFingerprint(key) {
  const fingerprint = await crypto.subtle.digest('SHA-256', keyBytes(key));
  return Array.from(new Uint8Array(fingerprint), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function encryptPhoto(bytes, key) {
  const algorithm = { name: 'AES-GCM', iv: crypto.getRandomValues(new Uint8Array(12)) };
  const imported = await crypto.subtle.importKey('raw', keyBytes(key), 'AES-GCM', false, ['encrypt']);
  const encrypted = await crypto.subtle.encrypt(algorithm, imported, bytes);
  const result = new Uint8Array(algorithm.iv.byteLength + encrypted.byteLength);
  result.set(algorithm.iv);
  result.set(new Uint8Array(encrypted), algorithm.iv.byteLength);
  return result;
}

export async function decryptPhoto(data, key) {
  const bytes = new Uint8Array(data);
  const imported = await crypto.subtle.importKey('raw', keyBytes(key), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, imported, bytes.subarray(12));
}
