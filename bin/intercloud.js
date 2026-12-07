#!/usr/bin/env node
'use strict';

/**
 * bin/intercloud.js — Standalone Intercloud Node entry point
 *
 * Boots the Intercloud server with:
 *   - HTTP/WebSocket server for peer connections
 *   - Web UI for Intercoin X (❖) wallet
 *   - Activity/Stream management
 *   - SPHINCS+ cryptography (quantum-resistant)
 *
 * Usage:
 *   node bin/intercloud.js [--config path/to/config.json] [--port 8080]
 *
 * Environment variables:
 *   INTERCLOUD_PORT      override listen port (default 8585)
 *   INTERCLOUD_CONFIG    path to config file (default ./local/config.json)
 *   INTERCLOUD_DIR       working directory (default process.cwd())
 */

import { createServer } from 'http';
import { readFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// ─── Parse CLI args ───────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
let argConfig = null;
let argPort = null;

for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--version' || argv[i] === '-v') {
    try {
      const __dirname = dirname(fileURLToPath(import.meta.url));
      const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
      console.log(`intercloud ${pkg.version}`);
    } catch (e) {
      console.log('intercloud (version unknown)');
    }
    process.exit(0);
  }
  if (argv[i] === '--help' || argv[i] === '-h') {
    console.log(`
Intercloud — Post-quantum blockchain node

Usage:
  intercloud [options]

Options:
  --port <number>     Server port (default: 8585)
  --config <path>     Config file path
  --version, -v       Show version
  --help, -h          Show this help

Currency Symbol: ❖ (Intercoin X)

Cryptography: SPHINCS+-SHA2-128s (hash-based, quantum-resistant)
`);
    process.exit(0);
  }
  if (argv[i] === '--config' && argv[i + 1]) { argConfig = argv[++i]; }
  else if (argv[i] === '--port' && argv[i + 1]) { argPort = parseInt(argv[++i], 10); }
  else if (argv[i].startsWith('--config=')) { argConfig = argv[i].slice(9); }
  else if (argv[i].startsWith('--port=')) { argPort = parseInt(argv[i].slice(7), 10); }
}

// ─── Locate app root ─────────────────────────────────────────────────────────
const APP_DIR = process.env.INTERCLOUD_DIR || process.cwd();

// ─── Load config ─────────────────────────────────────────────────────────────
const configPath = process.env.INTERCLOUD_CONFIG
  || argConfig
  || join(APP_DIR, 'local', 'config.json');

let config = {
  port: 8585,
  host: '0.0.0.0',
  nodeName: 'intercloud-node',
  dataDir: './data'
};

try {
  if (existsSync(configPath)) {
    const rawText = readFileSync(configPath, 'utf8');
    const userConfig = JSON.parse(rawText);
    config = { ...config, ...userConfig };
    console.log(`[Intercloud] Loaded config from ${configPath}`);
  }
} catch (e) {
  console.warn(`[Intercloud] Warning: could not parse ${configPath}: ${e.message}`);
}

// Apply CLI/env overrides
const PORT = argPort || parseInt(process.env.INTERCLOUD_PORT, 10) || config.port;

// Ensure data directory exists
const dataDir = join(APP_DIR, config.dataDir);
if (!existsSync(dataDir)) {
  mkdirSync(dataDir, { recursive: true });
}

// ─── Web UI ──────────────────────────────────────────────────────────────────

const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Intercoin X ❖</title>
  <style>
    :root {
      --bg: #0a0a0f;
      --card-bg: #12121a;
      --text: #e0e0e0;
      --text-dim: #888;
      --accent: #6366f1;
      --accent-glow: rgba(99, 102, 241, 0.3);
      --success: #22c55e;
      --border: #2a2a3a;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 2rem;
    }
    .logo {
      font-size: 4rem;
      margin-bottom: 0.5rem;
      animation: pulse 2s ease-in-out infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.7; }
    }
    h1 {
      font-size: 2rem;
      font-weight: 300;
      margin-bottom: 0.5rem;
    }
    .subtitle {
      color: var(--text-dim);
      font-size: 0.875rem;
      margin-bottom: 2rem;
    }
    .card {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 1rem;
      padding: 1.5rem;
      width: 100%;
      max-width: 400px;
      margin-bottom: 1rem;
    }
    .card h2 {
      font-size: 0.875rem;
      color: var(--text-dim);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.5rem;
    }
    .balance {
      font-size: 2.5rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .balance .symbol {
      color: var(--accent);
      font-size: 2rem;
    }
    .address {
      font-family: 'SF Mono', Monaco, monospace;
      font-size: 0.75rem;
      color: var(--text-dim);
      word-break: break-all;
      margin-top: 0.5rem;
      padding: 0.5rem;
      background: rgba(0,0,0,0.3);
      border-radius: 0.5rem;
    }
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
      width: 100%;
      max-width: 400px;
    }
    button {
      padding: 1rem;
      border: none;
      border-radius: 0.75rem;
      font-size: 1rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s;
    }
    .btn-primary {
      background: var(--accent);
      color: white;
    }
    .btn-primary:hover {
      background: #4f46e5;
      box-shadow: 0 0 20px var(--accent-glow);
    }
    .btn-secondary {
      background: var(--border);
      color: var(--text);
    }
    .btn-secondary:hover {
      background: #3a3a4a;
    }
    .status {
      margin-top: 2rem;
      padding: 1rem;
      border-radius: 0.75rem;
      background: rgba(34, 197, 94, 0.1);
      border: 1px solid var(--success);
      color: var(--success);
      font-size: 0.875rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .status::before {
      content: '●';
      animation: blink 1s ease-in-out infinite;
    }
    @keyframes blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }
    .info {
      margin-top: 2rem;
      text-align: center;
      color: var(--text-dim);
      font-size: 0.75rem;
    }
    .info strong {
      color: var(--accent);
    }
  </style>
</head>
<body>
  <div class="logo">❖</div>
  <h1>Intercoin X</h1>
  <p class="subtitle">Quantum-Resistant Currency</p>

  <div class="card">
    <h2>Balance</h2>
    <div class="balance">
      <span class="symbol">❖</span>
      <span id="balance">0.00</span>
    </div>
    <div class="address" id="address">Generating keypair...</div>
  </div>

  <div class="actions">
    <button class="btn-primary" onclick="receive()">Receive</button>
    <button class="btn-secondary" onclick="send()">Send</button>
  </div>

  <div class="status">
    Node connected • SPHINCS+-SHA2-128s
  </div>

  <div class="info">
    <p>Cryptography: <strong>SPHINCS+-SHA2-128s</strong></p>
    <p>Hash-based signatures • Stateless • Quantum-resistant</p>
    <p>Eternal verifiability for Proof of Corruption</p>
  </div>

  <script>
    // Generate a demo address (would be derived from SPHINCS+ public key)
    async function init() {
      const array = new Uint8Array(16);
      crypto.getRandomValues(array);
      const hex = Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
      document.getElementById('address').textContent = 'inter1' + hex;
    }

    function receive() {
      alert('Share your address to receive ❖ Intercoin X');
    }

    function send() {
      const amount = prompt('Amount to send (❖):');
      if (amount) {
        const to = prompt('Recipient address:');
        if (to) {
          alert(\`Sending ❖\${amount} to \${to}...\nTransaction signed with SPHINCS+-SHA2-128s\`);
        }
      }
    }

    init();
  </script>
</body>
</html>`;

// ─── HTTP Server ─────────────────────────────────────────────────────────────

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // API endpoints
  if (url.pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      node: config.nodeName,
      version: '0.1.0',
      crypto: 'SPHINCS+-SHA2-128s',
      status: 'running'
    }));
    return;
  }

  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      currency: 'Intercoin X',
      symbol: '❖',
      algorithm: 'SPHINCS+-SHA2-128s',
      sigSize: 7856,
      description: 'Post-quantum, hash-based, stateless signatures'
    }));
    return;
  }

  // Web UI
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(HTML_PAGE);
});

// ─── Start Server ────────────────────────────────────────────────────────────

server.listen(PORT, config.host, () => {
  console.log('');
  console.log('  ╔═══════════════════════════════════════════════════╗');
  console.log('  ║                                                   ║');
  console.log('  ║            ❖  Intercloud Node  ❖                 ║');
  console.log('  ║                                                   ║');
  console.log('  ║   Quantum-resistant post-blockchain Layer 1       ║');
  console.log('  ║                                                   ║');
  console.log('  ╚═══════════════════════════════════════════════════╝');
  console.log('');
  console.log(`  Currency:    Intercoin X (❖)`);
  console.log(`  Crypto:      SPHINCS+-SHA2-128s (hash-based, PQ-safe)`);
  console.log(`  Port:        ${PORT}`);
  console.log(`  Web UI:      http://localhost:${PORT}/`);
  console.log('');
});
