/**
 * Minimal, zero-dependency MQTT 3.1.1 client over native browser WebSocket.
 * Designed specifically for mobile Safari / Android Chrome / LINE WebView
 * reliability with zero Node polyfills and automatic broker failover.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeVarInt(value: number): number[] {
  const bytes: number[] = [];
  let x = value;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

function encodeUtf8String(str: string): Uint8Array {
  const utf8 = textEncoder.encode(str);
  const out = new Uint8Array(2 + utf8.length);
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function buildPacket(headerByte: number, body: Uint8Array): Uint8Array {
  const remLen = new Uint8Array(encodeVarInt(body.length));
  return concatBytes(new Uint8Array([headerByte]), remLen, body);
}

function buildConnectPacket(
  clientId: string,
  keepAliveSec: number,
  will?: { topic: string; payload: string; retain: boolean }
): Uint8Array {
  const protoName = encodeUtf8String('MQTT');
  const protoLevel = new Uint8Array([4]); // MQTT 3.1.1
  let connectFlags = 0x02; // Clean Session
  if (will) {
    connectFlags |= 0x04; // Will Flag
    if (will.retain) connectFlags |= 0x20; // Will Retain
  }
  const flagsAndKeepAlive = new Uint8Array([
    connectFlags,
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff,
  ]);

  const parts: Uint8Array[] = [
    protoName,
    protoLevel,
    flagsAndKeepAlive,
    encodeUtf8String(clientId),
  ];

  if (will) {
    parts.push(encodeUtf8String(will.topic));
    parts.push(encodeUtf8String(will.payload));
  }

  return buildPacket(0x10, concatBytes(...parts));
}

function buildSubscribePacket(packetId: number, topicFilter: string): Uint8Array {
  const pid = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topic = encodeUtf8String(topicFilter);
  const qos = new Uint8Array([0]); // QoS 0 (TCP WebSocket guarantees ordered delivery)
  return buildPacket(0x82, concatBytes(pid, topic, qos));
}

function buildPublishPacket(
  topic: string,
  payload: string,
  retain: boolean
): Uint8Array {
  const header = 0x30 | (retain ? 0x01 : 0x00); // QoS 0 + optional retain
  const topicBytes = encodeUtf8String(topic);
  const payloadBytes = textEncoder.encode(payload);
  return buildPacket(header, concatBytes(topicBytes, payloadBytes));
}

function buildPingReqPacket(): Uint8Array {
  return new Uint8Array([0xc0, 0x00]);
}

function buildDisconnectPacket(): Uint8Array {
  return new Uint8Array([0xe0, 0x00]);
}

export interface MqttWsOptions {
  brokerUrls: string[];
  clientId: string;
  will?: { topic: string; payload: string; retain: boolean };
  onConnected: (brokerUrl: string) => void;
  onDisconnected: (reason: string) => void;
  onMessage: (topic: string, payload: string, retained: boolean) => void;
}

export class MqttWsClient {
  private readonly options: MqttWsOptions;
  private ws: WebSocket | null = null;
  private brokerIndex = 0;
  private packetId = 1;
  private connected = false;
  private destroyed = false;
  private recvBuffer = new Uint8Array(0);
  private subscribedTopics = new Set<string>();
  private queuedPublishes: { topic: string; payload: string; retain: boolean }[] =
    [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeout: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(options: MqttWsOptions) {
    this.options = options;
    this.connect();
  }

  get isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  subscribe(topicFilter: string): void {
    this.subscribedTopics.add(topicFilter);
    if (this.isConnected) {
      this.sendSubscribe(topicFilter);
    }
  }

  publish(topic: string, payload: string, retain = false): void {
    if (this.isConnected && this.ws) {
      try {
        this.ws.send(buildPublishPacket(topic, payload, retain));
        return;
      } catch {
        // Fall through to queue + reconnect
      }
    }
    this.queuedPublishes.push({ topic, payload, retain });
    if (!this.destroyed && (!this.ws || this.ws.readyState >= WebSocket.CLOSING)) {
      this.reconnectNow();
    }
  }

  reconnectNow(): void {
    if (this.destroyed) return;
    if (this.isConnected) return;
    this.clearTimers();
    this.closeSocketSilently();
    this.connect();
  }

  destroy(): void {
    this.destroyed = true;
    this.connected = false;
    this.clearTimers();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(buildDisconnectPacket());
      } catch {
        // Ignore
      }
    }
    this.closeSocketSilently();
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pongTimeout !== null) {
      clearTimeout(this.pongTimeout);
      this.pongTimeout = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimeout !== null) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  private closeSocketSilently(): void {
    const sock = this.ws;
    this.ws = null;
    if (!sock) return;
    sock.onopen = null;
    sock.onmessage = null;
    sock.onerror = null;
    sock.onclose = null;
    try {
      sock.close();
    } catch {
      // Ignore
    }
  }

  private connect(): void {
    if (this.destroyed) return;
    const url =
      this.options.brokerUrls[this.brokerIndex % this.options.brokerUrls.length];
    this.recvBuffer = new Uint8Array(0);
    this.connected = false;

    let sock: WebSocket;
    try {
      sock = new WebSocket(url, 'mqtt');
      sock.binaryType = 'arraybuffer';
    } catch {
      this.scheduleNextBroker('無法開啟 WebSocket 連線');
      return;
    }

    this.ws = sock;

    // Fail over quickly if a broker hangs during handshake
    this.connectTimeout = setTimeout(() => {
      if (!this.connected && !this.destroyed) {
        this.closeSocketSilently();
        this.scheduleNextBroker('連線逾時，自動切換備援伺服器…');
      }
    }, 6500);

    sock.onopen = () => {
      if (this.destroyed || this.ws !== sock) return;
      try {
        sock.send(
          buildConnectPacket(this.options.clientId, 25, this.options.will)
        );
      } catch {
        this.scheduleNextBroker('送出握手封包失敗');
      }
    };

    sock.onmessage = (event) => {
      if (this.destroyed || this.ws !== sock) return;
      if (event.data instanceof ArrayBuffer) {
        this.handleIncomingBytes(new Uint8Array(event.data), url);
      } else if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => {
          if (!this.destroyed && this.ws === sock) {
            this.handleIncomingBytes(new Uint8Array(buf), url);
          }
        });
      }
    };

    sock.onerror = () => {
      if (this.destroyed || this.ws !== sock) return;
      // onclose will follow and trigger reconnect/failover
    };

    sock.onclose = () => {
      if (this.destroyed || this.ws !== sock) return;
      this.connected = false;
      this.clearTimers();
      this.scheduleNextBroker('連線暫時中斷，自動重連中…');
    };
  }

  private scheduleNextBroker(reason: string): void {
    if (this.destroyed) return;
    this.options.onDisconnected(reason);
    this.brokerIndex = (this.brokerIndex + 1) % this.options.brokerUrls.length;
    this.reconnectTimer = setTimeout(() => {
      if (!this.destroyed) {
        this.connect();
      }
    }, 1800);
  }

  private sendSubscribe(topicFilter: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pid = this.packetId;
    this.packetId = (this.packetId % 65535) + 1;
    try {
      this.ws.send(buildSubscribePacket(pid, topicFilter));
    } catch {
      // Ignore
    }
  }

  private handleIncomingBytes(incoming: Uint8Array, brokerUrl: string): void {
    this.recvBuffer = concatBytes(this.recvBuffer, incoming);

    while (this.recvBuffer.length >= 2) {
      const header = this.recvBuffer[0];
      let multiplier = 1;
      let remLen = 0;
      let pos = 1;
      let encodedByte = 0;
      let incomplete = false;

      do {
        if (pos >= this.recvBuffer.length) {
          incomplete = true;
          break;
        }
        encodedByte = this.recvBuffer[pos++];
        remLen += (encodedByte & 0x7f) * multiplier;
        multiplier *= 128;
        if (multiplier > 128 * 128 * 128 * 128) {
          // Malformed packet length -> reset socket
          this.closeSocketSilently();
          this.scheduleNextBroker('收到異常封包，重新連線中…');
          return;
        }
      } while ((encodedByte & 0x80) !== 0);

      if (incomplete || this.recvBuffer.length < pos + remLen) {
        break;
      }

      const body = this.recvBuffer.subarray(pos, pos + remLen);
      this.recvBuffer = this.recvBuffer.subarray(pos + remLen);

      const packetType = header >> 4;
      if (packetType === 2) {
        // CONNACK
        if (body.length >= 2 && body[1] === 0) {
          if (this.connectTimeout !== null) {
            clearTimeout(this.connectTimeout);
            this.connectTimeout = null;
          }
          this.connected = true;

          // Keepalive ping every 18s with 8s PINGRESP watchdog for stale mobile sockets
          this.pingTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              try {
                this.ws.send(buildPingReqPacket());
                if (this.pongTimeout === null) {
                  this.pongTimeout = setTimeout(() => {
                    if (!this.destroyed) {
                      this.closeSocketSilently();
                      this.scheduleNextBroker('連線無回應，自動重連同步中…');
                    }
                  }, 8_000);
                }
              } catch {
                // Ignore
              }
            }
          }, 18_000);

          // Subscribe to all registered filters
          for (const filter of this.subscribedTopics) {
            this.sendSubscribe(filter);
          }

          // Flush queued publishes
          const pending = [...this.queuedPublishes];
          this.queuedPublishes = [];
          for (const item of pending) {
            this.publish(item.topic, item.payload, item.retain);
          }

          this.options.onConnected(brokerUrl);
        } else {
          this.closeSocketSilently();
          this.scheduleNextBroker('伺服器拒絕連線，切換備援中…');
          return;
        }
      } else if (packetType === 13) {
        // PINGRESP — socket is healthy
        if (this.pongTimeout !== null) {
          clearTimeout(this.pongTimeout);
          this.pongTimeout = null;
        }
      } else if (packetType === 3) {
        // PUBLISH
        const qos = (header >> 1) & 0x03;
        const retained = (header & 0x01) === 1;
        if (body.length < 2) continue;
        const topicLen = (body[0] << 8) | body[1];
        let p = 2 + topicLen;
        if (p > body.length) continue;
        const topic = textDecoder.decode(body.subarray(2, p));
        if (qos > 0) {
          p += 2; // Skip packet identifier if broker sent QoS > 0
        }
        if (p > body.length) continue;
        const payload = textDecoder.decode(body.subarray(p));
        this.options.onMessage(topic, payload, retained);
      }
    }
  }
}
