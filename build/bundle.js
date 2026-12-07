#!/usr/bin/env node
'use strict';

/**
 * build/bundle.js — esbuild bundle for Intercloud SEA binary
 *
 * Bundles bin/intercloud.js into a single CJS file with:
 *   - ESM to CJS conversion for Node SEA compatibility
 *   - Platform-specific externals
 *   - @noble/post-quantum bundled (SPHINCS+ signatures)
 */

const esbuild = require('esbuild');
const path = require('path');

esbuild.build({
  entryPoints: [path.join(__dirname, '..', 'bin', 'intercloud.js')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(__dirname, '..', 'bin', 'intercloud-bundle.cjs'),
  external: [
    // Platform-specific modules that can't be bundled
    'fsevents'
  ],
  banner: {
    js: `
// Intercloud SEA Bundle
// Quantum-resistant cryptocurrency using SPHINCS+-SHA2-128s
// Currency: Intercoin X (❖)
`
  },
  define: {
    'import.meta.url': 'undefined'
  },
  mainFields: ['module', 'main'],
  conditions: ['node', 'import', 'require'],
  logLevel: 'info'
}).then(result => {
  if (result.errors.length) {
    console.error('Build failed');
    process.exit(1);
  }
  console.log('Bundle created: bin/intercloud-bundle.cjs');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
