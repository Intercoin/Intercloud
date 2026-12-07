/**
 * Tests for Inter.CLI — Command-line interface
 */

import { jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { commands } from '../src/CLI.js';
import Inter from '../src/index.js';

// ══════════════════════════════════════════════════════════════════════════════
// Test Utilities
// ══════════════════════════════════════════════════════════════════════════════

let testDir;
let originalCwd;
let consoleOutput;

beforeAll(() => {
  // Save original cwd
  originalCwd = process.cwd();
});

beforeEach(() => {
  // Create temp directory
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intercloud-test-'));
  process.chdir(testDir);

  // Capture console output
  consoleOutput = [];
  jest.spyOn(console, 'log').mockImplementation((...args) => {
    consoleOutput.push(args.join(' '));
  });
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    consoleOutput.push('ERROR: ' + args.join(' '));
  });
});

afterEach(() => {
  // Restore cwd
  process.chdir(originalCwd);

  // Cleanup temp directory
  fs.rmSync(testDir, { recursive: true, force: true });

  // Restore console
  jest.restoreAllMocks();
});

// ══════════════════════════════════════════════════════════════════════════════
// Init Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI init', () => {
  test('creates config directory', async () => {
    await commands.init([]);

    expect(fs.existsSync('.intercloud')).toBe(true);
    expect(fs.existsSync('.intercloud/config.json')).toBe(true);
    expect(fs.existsSync('.intercloud/activities')).toBe(true);
  });

  test('creates valid config file', async () => {
    await commands.init([]);

    const config = JSON.parse(fs.readFileSync('.intercloud/config.json', 'utf8'));
    expect(config.version).toBe(Inter.VERSION);
    expect(config.defaultFormat).toBe('ES256');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Key Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI key', () => {
  test('generate creates keypair', async () => {
    await commands.init([]);
    await commands.key(['generate']);

    expect(fs.existsSync('.intercloud/keys.json')).toBe(true);

    const keys = JSON.parse(fs.readFileSync('.intercloud/keys.json', 'utf8'));
    expect(keys.format).toBe('ES256');
    expect(keys.secret).toBeDefined();
    expect(keys.publicKey).toBeDefined();
    expect(keys.keyURI).toMatch(/^data:key/);
  });

  test('generate with SPHINCS+', async () => {
    await commands.init([]);
    await commands.key(['generate', 'SPHINCS+-SHA2-128s']);

    const keys = JSON.parse(fs.readFileSync('.intercloud/keys.json', 'utf8'));
    expect(keys.format).toBe('SPHINCS+-SHA2-128s');
  });

  test('show displays key info', async () => {
    await commands.init([]);
    await commands.key(['generate']);

    consoleOutput = [];
    await commands.key(['show']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('Format: ES256');
    expect(output).toContain('Key URI:');
  });

  test('export outputs JSON', async () => {
    await commands.init([]);
    await commands.key(['generate']);

    consoleOutput = [];
    await commands.key(['export']);

    const output = consoleOutput.join('\n');
    const exported = JSON.parse(output);
    expect(exported.format).toBe('ES256');
    expect(exported.publicKey).toBeDefined();
    expect(exported.keyURI).toBeDefined();
    // Secret should NOT be exported
    expect(exported.secret).toBeUndefined();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Activity Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI activity', () => {
  beforeEach(async () => {
    await commands.init([]);
    await commands.key(['generate']);
  });

  test('create creates activity file', async () => {
    await commands.activity(['create', 'test-activity']);

    expect(fs.existsSync('.intercloud/activities/test-activity.json')).toBe(true);

    const data = JSON.parse(fs.readFileSync('.intercloud/activities/test-activity.json', 'utf8'));
    expect(data.id).toBe('test-activity');
    expect(data.actions.length).toBe(1);  // Genesis action
  });

  test('list shows activities', async () => {
    await commands.activity(['create', 'activity-1']);
    await commands.activity(['create', 'activity-2']);

    consoleOutput = [];
    await commands.activity(['list']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('activity-1');
    expect(output).toContain('activity-2');
  });

  test('show displays activity details', async () => {
    await commands.activity(['create', 'my-activity']);

    consoleOutput = [];
    await commands.activity(['show', 'my-activity']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('Activity: my-activity');
    expect(output).toContain('Actions: 1');
    expect(output).toContain('Head hash:');
  });

  test('show --log displays action log', async () => {
    await commands.activity(['create', 'my-activity']);

    consoleOutput = [];
    await commands.activity(['show', 'my-activity', '--log']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('Action log:');
    expect(output).toContain('[0] genesis');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Action Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI action', () => {
  beforeEach(async () => {
    await commands.init([]);
    await commands.key(['generate']);
    await commands.activity(['create', 'test-activity']);
  });

  test('create adds action to activity', async () => {
    await commands.action(['create', 'test-activity', 'update']);

    const data = JSON.parse(fs.readFileSync('.intercloud/activities/test-activity.json', 'utf8'));
    expect(data.actions.length).toBe(2);  // Genesis + update
  });

  test('create with JSON data', async () => {
    await commands.action(['create', 'test-activity', 'transfer', '--data', '{"amount":100}']);

    const data = JSON.parse(fs.readFileSync('.intercloud/activities/test-activity.json', 'utf8'));
    const lastAction = data.actions[data.actions.length - 1];
    expect(lastAction.payload.amount).toBe(100);
  });

  test('verify checks action signature', async () => {
    consoleOutput = [];
    await commands.action(['verify', 'test-activity', '0']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('VALID');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Watcher Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI watcher', () => {
  beforeEach(async () => {
    await commands.init([]);
    await commands.key(['generate']);
    await commands.activity(['create', 'watched-activity']);
  });

  test('attest creates attestation', async () => {
    consoleOutput = [];
    await commands.watcher(['attest', 'watched-activity']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('Created attestation:');
    expect(output).toContain('Activity: watched-activity');
    expect(output).toContain('Hash:');
    expect(output).toContain('Signature:');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Capability Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI capability', () => {
  beforeEach(async () => {
    await commands.init([]);
    await commands.key(['generate']);
  });

  test('create generates capability token', async () => {
    consoleOutput = [];
    await commands.capability(['create', '/test/*', 'read,write']);

    const output = consoleOutput.join('\n');
    expect(output).toContain('Created capability:');
    expect(output).toContain('Resource: /test/*');
    expect(output).toContain('Actions: read,write');
    expect(output).toContain('Token:');
  });

  test('verify decodes capability token', async () => {
    // First create a token
    consoleOutput = [];
    await commands.capability(['create', '/resource', 'read']);

    // Extract token from output (last non-empty line)
    const lines = consoleOutput.filter(l => l.trim());
    const token = lines[lines.length - 1];

    // Verify it
    consoleOutput = [];
    await commands.capability(['verify', token]);

    const output = consoleOutput.join('\n');
    expect(output).toContain('Capability:');
    expect(output).toContain('Resource: /resource');
    expect(output).toContain('Actions: read');
    expect(output).toContain('Signed: Yes');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Hash Command Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI hash', () => {
  test('computes content hash', async () => {
    consoleOutput = [];
    await commands.hash(['hello', 'world']);

    const hash = consoleOutput[0];
    expect(hash).toMatch(/^sha256:[a-f0-9]{64}$/);  // SHA-256 with prefix
  });

  test('hash is deterministic', async () => {
    consoleOutput = [];
    await commands.hash(['test']);
    const hash1 = consoleOutput[0];

    consoleOutput = [];
    await commands.hash(['test']);
    const hash2 = consoleOutput[0];

    expect(hash1).toBe(hash2);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Version and Help Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI version', () => {
  test('shows version info', async () => {
    consoleOutput = [];
    await commands.version();

    const output = consoleOutput.join('\n');
    expect(output).toContain(`Intercloud v${Inter.VERSION}`);
    expect(output).toContain('ES256');
    expect(output).toContain('SPHINCS+');
  });
});

describe('CLI help', () => {
  test('shows help info', async () => {
    consoleOutput = [];
    await commands.help();

    const output = consoleOutput.join('\n');
    expect(output).toContain('Intercloud CLI');
    expect(output).toContain('init');
    expect(output).toContain('key');
    expect(output).toContain('activity');
    expect(output).toContain('action');
    expect(output).toContain('watcher');
    expect(output).toContain('capability');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Integration Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CLI integration', () => {
  test('full workflow: init -> key -> activity -> action -> attest', async () => {
    // Initialize project
    await commands.init([]);

    // Generate keys
    await commands.key(['generate']);

    // Create activity
    await commands.activity(['create', 'my-stream']);

    // Add actions
    await commands.action(['create', 'my-stream', 'post', '--data', '{"content":"Hello"}']);
    await commands.action(['create', 'my-stream', 'post', '--data', '{"content":"World"}']);

    // Verify activity state
    const data = JSON.parse(fs.readFileSync('.intercloud/activities/my-stream.json', 'utf8'));
    expect(data.actions.length).toBe(3);  // Genesis + 2 posts

    // Create attestation
    consoleOutput = [];
    await commands.watcher(['attest', 'my-stream']);
    expect(consoleOutput.join('\n')).toContain('Index: 2');

    // Verify all actions
    for (let i = 0; i < 3; i++) {
      consoleOutput = [];
      await commands.action(['verify', 'my-stream', String(i)]);
      expect(consoleOutput.join('\n')).toContain('VALID');
    }
  });

  test('capability delegation workflow', async () => {
    // Initialize and generate keys
    await commands.init([]);
    await commands.key(['generate']);

    // Create root capability
    consoleOutput = [];
    await commands.capability(['create', '/streams/*', 'read,write,delegate']);

    // Verify it can be decoded
    const lines = consoleOutput.filter(l => l.trim());
    const token = lines[lines.length - 1];

    consoleOutput = [];
    await commands.capability(['verify', token]);
    const output = consoleOutput.join('\n');
    expect(output).toContain('Actions: read, write, delegate');
  });
});
