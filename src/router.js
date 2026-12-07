/**
 * src/router.js — Express/Koa-compatible router for Safecloud integration
 *
 * When Intercloud runs as a subrepo of Safecloud, this router is mounted
 * at /intercloud to provide:
 *   - /intercloud/           → Wallet UI
 *   - /intercloud/api/*      → API endpoints
 *   - /intercloud/:pagename  → Documentation pages
 */

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = join(__dirname, '..', 'web');

/**
 * Create a router function compatible with Express/Koa
 * @param {Object} options - Configuration options
 * @returns {Function} Router middleware
 */
export function createRouter(options = {}) {
  const config = {
    apiPrefix: '/api',
    ...options
  };

  return async function intercloudRouter(req, res, next) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let pathname = url.pathname;

    // Strip /intercloud prefix if present (when mounted as subrouter)
    if (pathname.startsWith('/intercloud')) {
      pathname = pathname.slice('/intercloud'.length) || '/';
    }

    // API endpoints
    if (pathname === '/api/status' || pathname === `${config.apiPrefix}/status`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        node: 'intercloud-integrated',
        version: '1.0.0',
        crypto: 'SPHINCS+-SHA2-128s',
        status: 'running',
        mode: 'safecloud-integrated'
      }));
    }

    if (pathname === '/api/info' || pathname === `${config.apiPrefix}/info`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        currency: 'Intercoin X',
        symbol: '❖',
        algorithm: 'SPHINCS+-SHA2-128s',
        sigSize: 7856,
        description: 'Post-quantum, hash-based, stateless signatures',
        fees: {
          safebux: '0.1%',
          purpose: 'anti-spam',
          watchers: 'earn from Safecloud Drops/Jets'
        }
      }));
    }

    // Static files from web/
    let filePath;
    if (pathname === '/' || pathname === '') {
      filePath = join(WEB_DIR, 'index.html');
    } else if (pathname.endsWith('.html')) {
      filePath = join(WEB_DIR, pathname);
    } else {
      // Try as a page name without extension
      filePath = join(WEB_DIR, pathname + '.html');
      if (!existsSync(filePath)) {
        // Try in docs/ subdirectory
        filePath = join(WEB_DIR, 'docs', pathname + '.html');
      }
    }

    if (existsSync(filePath)) {
      try {
        const content = readFileSync(filePath, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(content);
      } catch (e) {
        // Fall through to 404
      }
    }

    // 404 for unmatched routes
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      error: 'Not Found',
      path: pathname,
      available: ['/api/status', '/api/info', '/', '/console', '/portal']
    }));
  };
}

/**
 * Standalone HTTP server for Intercloud (used when not in Safecloud)
 */
export function createStandaloneServer(options = {}) {
  const { createServer } = require('http');
  const router = createRouter(options);

  return createServer((req, res) => {
    router(req, res, () => {
      res.writeHead(404);
      res.end('Not Found');
    });
  });
}

export default createRouter;
