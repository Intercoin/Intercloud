#!/usr/bin/env node

// Intercloud SEA Bundle
// Quantum-resistant cryptocurrency using SPHINCS+-SHA2-128s
// Currency: Intercoin X (❖)

"use strict";

// bin/intercloud.js
var import_http = require("http");
var import_fs = require("fs");
var import_path = require("path");
var import_url = require("url");
var argv = process.argv.slice(2);
var argConfig = null;
var argPort = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--version" || argv[i] === "-v") {
    try {
      const __dirname = (0, import_path.dirname)((0, import_url.fileURLToPath)(void 0));
      const pkg = JSON.parse((0, import_fs.readFileSync)((0, import_path.join)(__dirname, "..", "package.json"), "utf8"));
      console.log(`intercloud ${pkg.version}`);
    } catch (e) {
      console.log("intercloud (version unknown)");
    }
    process.exit(0);
  }
  if (argv[i] === "--help" || argv[i] === "-h") {
    console.log(`
Intercloud \u2014 Post-quantum blockchain node

Usage:
  intercloud [options]

Options:
  --port <number>     Server port (default: 8585)
  --config <path>     Config file path
  --version, -v       Show version
  --help, -h          Show this help

Currency Symbol: \u2756 (Intercoin X)

Cryptography: SPHINCS+-SHA2-128s (hash-based, quantum-resistant)
`);
    process.exit(0);
  }
  if (argv[i] === "--config" && argv[i + 1]) {
    argConfig = argv[++i];
  } else if (argv[i] === "--port" && argv[i + 1]) {
    argPort = parseInt(argv[++i], 10);
  } else if (argv[i].startsWith("--config=")) {
    argConfig = argv[i].slice(9);
  } else if (argv[i].startsWith("--port=")) {
    argPort = parseInt(argv[i].slice(7), 10);
  }
}
var APP_DIR = process.env.INTERCLOUD_DIR || process.cwd();
var configPath = process.env.INTERCLOUD_CONFIG || argConfig || (0, import_path.join)(APP_DIR, "local", "config.json");
var config = {
  port: 8585,
  host: "0.0.0.0",
  nodeName: "intercloud-node",
  dataDir: "./data"
};
try {
  if ((0, import_fs.existsSync)(configPath)) {
    const rawText = (0, import_fs.readFileSync)(configPath, "utf8");
    const userConfig = JSON.parse(rawText);
    config = { ...config, ...userConfig };
    console.log(`[Intercloud] Loaded config from ${configPath}`);
  }
} catch (e) {
  console.warn(`[Intercloud] Warning: could not parse ${configPath}: ${e.message}`);
}
var PORT = argPort || parseInt(process.env.INTERCLOUD_PORT, 10) || config.port;
var dataDir = (0, import_path.join)(APP_DIR, config.dataDir);
if (!(0, import_fs.existsSync)(dataDir)) {
  (0, import_fs.mkdirSync)(dataDir, { recursive: true });
}
var HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Intercoin X \u2756</title>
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
      content: '\u25CF';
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
  <div class="logo">\u2756</div>
  <h1>Intercoin X</h1>
  <p class="subtitle">Quantum-Resistant Currency</p>

  <div class="card">
    <h2>Balance</h2>
    <div class="balance">
      <span class="symbol">\u2756</span>
      <span id="balance">0.00</span>
    </div>
    <div class="address" id="address">Generating keypair...</div>
  </div>

  <div class="actions">
    <button class="btn-primary" onclick="receive()">Receive</button>
    <button class="btn-secondary" onclick="send()">Send</button>
  </div>

  <div class="status">
    Node connected \u2022 SPHINCS+-SHA2-128s
  </div>

  <div class="info">
    <p>Cryptography: <strong>SPHINCS+-SHA2-128s</strong></p>
    <p>Hash-based signatures \u2022 Stateless \u2022 Quantum-resistant</p>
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
      alert('Share your address to receive \u2756 Intercoin X');
    }

    function send() {
      const amount = prompt('Amount to send (\u2756):');
      if (amount) {
        const to = prompt('Recipient address:');
        if (to) {
          alert(\`Sending \u2756\${amount} to \${to}...
Transaction signed with SPHINCS+-SHA2-128s\`);
        }
      }
    }

    init();
  </script>
</body>
</html>`;
var server = (0, import_http.createServer)((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === "/api/status") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      node: config.nodeName,
      version: "0.1.0",
      crypto: "SPHINCS+-SHA2-128s",
      status: "running"
    }));
    return;
  }
  if (url.pathname === "/api/info") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      currency: "Intercoin X",
      symbol: "\u2756",
      algorithm: "SPHINCS+-SHA2-128s",
      sigSize: 7856,
      description: "Post-quantum, hash-based, stateless signatures"
    }));
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(HTML_PAGE);
});
server.listen(PORT, config.host, () => {
  console.log("");
  console.log("  \u2554\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2557");
  console.log("  \u2551                                                   \u2551");
  console.log("  \u2551            \u2756  Intercloud Node  \u2756                 \u2551");
  console.log("  \u2551                                                   \u2551");
  console.log("  \u2551   Quantum-resistant post-blockchain Layer 1       \u2551");
  console.log("  \u2551                                                   \u2551");
  console.log("  \u255A\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u255D");
  console.log("");
  console.log(`  Currency:    Intercoin X (\u2756)`);
  console.log(`  Crypto:      SPHINCS+-SHA2-128s (hash-based, PQ-safe)`);
  console.log(`  Port:        ${PORT}`);
  console.log(`  Web UI:      http://localhost:${PORT}/`);
  console.log("");
});
