# Safecloud Integration Guide

This document describes how Intercloud integrates with Safecloud as a subrepo.

## Overview

When running as part of Safecloud (Drops or Jets), Intercloud watchers run in the background automatically. The Intercloud panel and API are accessible under `/intercloud` routes.

## Route Structure

```
/intercloud/              → Main Intercloud wallet UI
/intercloud/api/status    → Node status JSON
/intercloud/api/info      → Currency info JSON
/intercloud/:pagename     → Documentation pages (from web/)
```

## Integration Points

### 1. Background Watcher

The Intercloud watcher process starts automatically when a Safecloud Drop launches:

```javascript
import { Watcher } from 'intercloud/watcher';

// Start watcher in background
const watcher = new Watcher({ config });
watcher.start();
```

### 2. HTTP Router

Mount the Intercloud router under `/intercloud`:

```javascript
import { createRouter } from 'intercloud/router';

// In Safecloud's Express/Koa/etc app:
app.use('/intercloud', createRouter());
```

### 3. API Endpoints

All API endpoints are prefixed with `/intercloud/api/`:

| Endpoint | Description |
|----------|-------------|
| `/intercloud/api/status` | Node status (running, peers, epoch) |
| `/intercloud/api/info` | Currency info (Intercoin X ❖) |
| `/intercloud/api/wallet` | Wallet operations |
| `/intercloud/api/streams` | Stream management |

## Configuration

Intercloud reads config from these locations (in order):

1. `INTERCLOUD_CONFIG` environment variable
2. `--config` CLI argument
3. `./local/config.json` (default)

When running within Safecloud, the config is typically:

```json
{
  "port": 0,
  "host": "127.0.0.1",
  "integratedMode": true,
  "safecloud": {
    "dropId": "auto",
    "sharedState": true
  }
}
```

## Fee Structure

When running within Safecloud:

- **Safebux**: 0.1% anti-spam fee (collected by infrastructure)
- **ITR**: Used to acquire INTER tokens
- **INTER**: The reserve currency for Intercoin X (❖)

Watchers don't earn directly from Intercloud fees — they earn from running Safecloud Drops/Jets. Consensus participation is a byproduct of running infrastructure.

## Development

To test the integration locally:

```bash
# Start standalone Intercloud
cd intercloud
npm install
node bin/intercloud.js

# Test routes
curl http://localhost:8585/api/status
curl http://localhost:8585/api/info
```

## Files

```
intercloud/
├── src/               # Core modules
│   ├── Watcher.js     # Background watcher
│   ├── Cloud.js       # Swarm management
│   ├── Coin.js        # Intercoin X implementation
│   ├── Rail.js        # Push-based rails
│   ├── Finality.js    # Three-colour finality
│   ├── Fee.js         # Safebux fee module
│   └── ...
├── bin/
│   └── intercloud.js  # Standalone entry point
├── web/               # Static web files
│   ├── index.html     # Wallet UI
│   └── docs/          # Documentation
├── build/
│   └── bundle.cjs     # esbuild bundler
└── router.js          # Express/Koa router (for integration)
```
