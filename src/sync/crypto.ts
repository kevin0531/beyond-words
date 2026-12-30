const APP_SALT = 'beyond-words-e2ee-v2-2026';

export interface EncryptedEnvelope {
  v: 1;
  iv: string;
  ct: string;
}

export interface RoomCryptoContext {
  topicNamespace: string;
  key: CryptoKey;
  passCheck: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Computes a short salted verification digest for checking a room password
 * without ever transmitting the plaintext password over the wire.
 */
export async function computePasswordVerifier(
  roomCode: string,
  password: string
): Promise<string> {
  const encoder = new TextEncoder();
  const normalizedCode = roomCode.trim().toUpperCase();
  const cleanPass = password.trim();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${APP_SALT}:verify:${normalizedCode}:${cleanPass}`)
  );
  return bytesToHex(new Uint8Array(digest)).slice(0, 20);
}

/**
 * Derives an opaque room namespace hash + AES-256-GCM encryption key from the
 * room code and optional room password. When a password is set, anyone without
 * the password cannot decrypt photos or messages even if they sniff the relay.
 */
export async function deriveRoomCrypto(
  roomCode: string,
  password = ''
): Promise<RoomCryptoContext> {
  const encoder = new TextEncoder();
  const normalized = roomCode.trim().toUpperCase();
  const cleanPass = password.trim();

  // Opaque topic prefix derived only from roomCode so peers can find lock status
  const nsDigest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${APP_SALT}:ns:${normalized}`)
  );
  const topicNamespace = `bw2/${bytesToHex(new Uint8Array(nsDigest)).slice(0, 20)}`;

  const passCheck = await computePasswordVerifier(normalized, cleanPass);

  // Derive 256-bit AES-GCM key via PBKDF2 from BOTH roomCode and password
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`${APP_SALT}:key:${normalized}:${cleanPass}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`${APP_SALT}:salt`),
      iterations: 60_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return { topicNamespace, key, passCheck };
}

export async function encryptJsonPayload(
  ctx: RoomCryptoContext,
  payload: unknown
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    ctx.key,
    plaintext as BufferSource
  );
  const envelope: EncryptedEnvelope = {
    v: 1,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  return JSON.stringify(envelope);
}

export async function decryptJsonPayload(
  ctx: RoomCryptoContext,
  raw: string
): Promise<unknown | null> {
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedEnvelope>;
    if (
      parsed.v !== 1 ||
      typeof parsed.iv !== 'string' ||
      typeof parsed.ct !== 'string'
    ) {
      return null;
    }
    const iv = base64ToBytes(parsed.iv);
    const ct = base64ToBytes(parsed.ct);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      ctx.key,
      ct as BufferSource
    );
    const text = new TextDecoder().decode(plainBuf);
    return JSON.parse(text);
  } catch {
    return null;
  }
}
