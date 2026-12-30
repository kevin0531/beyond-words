export interface ChunkEnvelope {
  __bwChunk: true;
  transferId: string;
  index: number;
  total: number;
  data: string;
}

// 14 KB per chunk stays safely under the universal 16 KB WebRTC SCTP limit
// across iOS Safari, Android Chrome, Firefox, and in-app WebViews (LINE/IG).
export const WEBRTC_CHUNK_SIZE = 14_000;
const MAX_CHUNKS_PER_TRANSFER = 250; // ~3.5 MB upper bound guard
const TRANSFER_TTL_MS = 30_000;

export function isChunkEnvelope(value: unknown): value is ChunkEnvelope {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    (value as Record<string, unknown>).__bwChunk === true &&
    typeof (value as Record<string, unknown>).transferId === 'string' &&
    typeof (value as Record<string, unknown>).index === 'number' &&
    typeof (value as Record<string, unknown>).total === 'number' &&
    typeof (value as Record<string, unknown>).data === 'string'
  );
}

/**
 * Splits any serializable payload into safe <= 14 KB ChunkEnvelope frames when
 * its serialized JSON exceeds the WebRTC single-message safety threshold.
 */
export function encodeForWebRTC(payload: unknown): unknown[] {
  const json = JSON.stringify(payload);
  if (json.length <= WEBRTC_CHUNK_SIZE) {
    return [payload];
  }

  const total = Math.ceil(json.length / WEBRTC_CHUNK_SIZE);
  const transferId = `t-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;

  const frames: ChunkEnvelope[] = [];
  for (let i = 0; i < total; i++) {
    frames.push({
      __bwChunk: true,
      transferId,
      index: i,
      total,
      data: json.slice(i * WEBRTC_CHUNK_SIZE, (i + 1) * WEBRTC_CHUNK_SIZE),
    });
  }
  return frames;
}

interface PendingTransfer {
  total: number;
  parts: (string | undefined)[];
  received: number;
  updatedAt: number;
}

/**
 * Stateful reassembler for incoming WebRTC chunk envelopes.
 */
export class ChunkReassembler {
  private transfers = new Map<string, PendingTransfer>();

  receive(raw: unknown): unknown | null {
    if (!isChunkEnvelope(raw)) {
      return raw;
    }

    const { transferId, index, total, data } = raw;
    if (
      total <= 0 ||
      total > MAX_CHUNKS_PER_TRANSFER ||
      index < 0 ||
      index >= total
    ) {
      return null;
    }

    this.pruneExpired();

    let entry = this.transfers.get(transferId);
    if (!entry) {
      entry = {
        total,
        parts: new Array<string | undefined>(total),
        received: 0,
        updatedAt: Date.now(),
      };
      this.transfers.set(transferId, entry);
    }

    if (entry.parts[index] === undefined) {
      entry.parts[index] = data;
      entry.received += 1;
      entry.updatedAt = Date.now();
    }

    if (entry.received < entry.total) {
      return null;
    }

    this.transfers.delete(transferId);
    try {
      return JSON.parse(entry.parts.join(''));
    } catch {
      return null;
    }
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, item] of this.transfers.entries()) {
      if (now - item.updatedAt > TRANSFER_TTL_MS) {
        this.transfers.delete(id);
      }
    }
  }

  clear(): void {
    this.transfers.clear();
  }
}

/**
 * Returns the canonical directory base URL of the app (e.g.
 * `https://kevin0531.github.io/beyond-words/`), stripping stray filename/text
 * suffixes so generated QR codes and invite links are never corrupted.
 */
export function getCanonicalAppUrl(): string {
  if (typeof window === 'undefined') return '';
  const { origin, pathname } = window.location;
  const cleanPath = pathname.endsWith('/')
    ? pathname
    : pathname.replace(/\/[^/]*$/, '/');
  return `${origin}${cleanPath}`;
}
