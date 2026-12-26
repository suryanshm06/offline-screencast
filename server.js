const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const screenshot = require('screenshot-desktop');
const sharp = require('sharp');
const os = require('os');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 8080;
const TARGET_FPS = 12; // Optimal for static PPT/PDF slides without saturating hotspot Wi-Fi
const JPEG_QUALITY = 65;
const MAX_WIDTH = 1280;

let latestFrame = null;
let lastFrameSize = 0;

// Serve minimal zero-dependency viewer to Android browsers
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0">
      <title>Offline Slide Cast</title>
      <style>
        body { margin: 0; background: #000; display: flex; justify-content: center; align-items: center; height: 100vh; overflow: hidden; }
        img { max-width: 100%; max-height: 100%; object-fit: contain; }
        #status { position: fixed; top: 10px; right: 10px; color: #0f0; font-family: monospace; background: rgba(0,0,0,0.6); padding: 4px 8px; border-radius: 4px; font-size: 12px; }
      </style>
    </head>
    <body>
      <div id="status">Connecting...</div>
      <img id="screen" />
      <script>
        const img = document.getElementById('screen');
        const status = document.getElementById('status');
        let currentUrl = null;

        function connect() {
          const ws = new WebSocket('ws://' + location.host);
          ws.binaryType = 'blob';

          ws.onopen = () => { status.textContent = 'Live'; status.style.color = '#0f0'; };
          ws.onmessage = (event) => {
            if (currentUrl) URL.revokeObjectURL(currentUrl);
            currentUrl = URL.createObjectURL(event.data);
            img.src = currentUrl;
          };
          ws.onclose = () => {
            status.textContent = 'Reconnecting...';
            status.style.color = '#f55';
            setTimeout(connect, 1000);
          };
        }
        connect();
      </script>
    </body>
    </html>
  `);
});

// Send the current slide immediately when a new student joins
wss.on('connection', (ws) => {
  if (latestFrame && ws.readyState === WebSocket.OPEN) {
    ws.send(latestFrame);
  }
});

// Sequential capture loop (prevents overlapping captures if a frame takes longer than the interval)
async function captureLoop() {
  const start = Date.now();
  try {
    if (wss.clients.size > 0) {
      const rawBuffer = await screenshot({ format: 'jpg' });
      const compressed = await sharp(rawBuffer)
        .resize({ width: MAX_WIDTH, withoutEnlargement: true })
        .jpeg({ quality: JPEG_QUALITY, mozjpeg: false })
        .toBuffer();

      // Basic frame-diff guard: skip broadcast if slide hasn't changed
      if (Math.abs(compressed.length - lastFrameSize) > 400) {
        latestFrame = compressed;
        lastFrameSize = compressed.length;

        wss.clients.forEach((client) => {
          // Skip slow clients whose send buffer is backed up (prevents lag buildup)
          if (client.readyState === WebSocket.OPEN && client.bufferedAmount === 0) {
            client.send(compressed);
          }
        });
      }
    }
  } catch (err) {
    console.error('Capture error:', err.message);
  }

  const elapsed = Date.now() - start;
  const delay = Math.max(10, (1000 / TARGET_FPS) - elapsed);
  setTimeout(captureLoop, delay);
}

// Helper to display your Windows Hotspot IP
function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(`${name}: http://${net.address}:${PORT}`);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('Offline Screencast Server running on:');
  getLocalIPs().forEach((ip) => console.log('  ->', ip));
  captureLoop();

  const { Bonjour } = require('bonjour-service');
  const bonjour = new Bonjour(
    { interface: '192.168.137.1' },
    (err) => console.warn('mDNS notice:', err.message)
  );
  bonjour.publish({
    name: 'Offline Slides',
    type: 'http',
    port: PORT,
    host: 'book.local'
  });
});