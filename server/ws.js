// Just enough WebSocket (RFC 6455) to push text to browsers. Server-sent events would do the same,
// but browsers allow only six of those per site, which a presenter with a few tabs open runs into.
import { createHash } from 'node:crypto';
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', MAX_BACKLOG = 4e6;

export function accept(req, socket) {
  const key = req.headers['sec-websocket-key'], origin = req.headers.origin;
  const ours = !origin || new URL(origin).host === req.headers.host;
  if (!key || !ours) { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return null; }
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
  socket.setNoDelay(true); socket.on('error', () => socket.destroy());
  socket.on('data', d => { if ((d[0] & 15) === 8) socket.end(Buffer.from([0x88, 0])); }); // browsers only ever send us "close"
  return {
    send(text) {
      if (socket.destroyed) return;
      if (socket.writableLength > MAX_BACKLOG) return void socket.destroy(); // a phone that stopped listening will reconnect
      const b = Buffer.from(text), n = b.length;
      const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127, 0, 0, 0, 0]), Buffer.from([n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255])]);
      socket.write(Buffer.concat([head, b]));
    },
    onClose: f => socket.on('close', f), close: () => socket.end(Buffer.from([0x88, 0])),
  };
}
