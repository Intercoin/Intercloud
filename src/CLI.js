#!/usr/bin/env node
/**
 * Inter.CLI — Command-line interface for Intercloud
 *
 * Commands:
 *   inter init                    Initialize a new Intercloud project
 *   inter activity create <id>    Create a new activity
 *   inter activity list           List all activities
 *   inter activity show <id>      Show activity details
 *   inter action create <actId>   Create and sign an action
 *   inter watcher register        Register as a watcher
 *   inter watcher attest          Create attestation for an activity
 *   inter key generate            Generate a new keypair
 *   inter key show                Show public key info
 *   inter serve                   Start local Intercloud node
 *   inter connect <url>           Connect to a remote cloud
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Inter from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ══════════════════════════════════════════════════════════════════════════════
// Configuration
// ══════════════════════════════════════════════════════════════════════════════

const DEFAULT_CONFIG_DIR = '.intercloud';
const CONFIG_FILE = 'config.json';
const KEYS_FILE = 'keys.json';
const ACTIVITIES_DIR = 'activities';

/**
 * Get configuration directory path
 */
function getConfigDir() {
  return path.join(process.cwd(), DEFAULT_CONFIG_DIR);
}

/**
 * Ensure configuration directory exists
 */
function ensureConfigDir() {
  const configDir = getConfigDir();
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  const activitiesDir = path.join(configDir, ACTIVITIES_DIR);
  if (!fs.existsSync(activitiesDir)) {
    fs.mkdirSync(activitiesDir, { recursive: true });
  }

  return configDir;
}

/**
 * Load configuration
 */
function loadConfig() {
  const configPath = path.join(getConfigDir(), CONFIG_FILE);
  if (!fs.existsSync(configPath)) {
    return {
      version: Inter.VERSION,
      defaultFormat: 'ES256',
      node: {
        port: 7700,
        host: 'localhost'
      }
    };
  }
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

/**
 * Save configuration
 */
function saveConfig(config) {
  const configDir = ensureConfigDir();
  const configPath = path.join(configDir, CONFIG_FILE);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
}

/**
 * Load keys
 */
function loadKeys() {
  const keysPath = path.join(getConfigDir(), KEYS_FILE);
  if (!fs.existsSync(keysPath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(keysPath, 'utf8'));
}

/**
 * Save keys
 */
function saveKeys(keys) {
  const configDir = ensureConfigDir();
  const keysPath = path.join(configDir, KEYS_FILE);
  fs.writeFileSync(keysPath, JSON.stringify(keys, null, 2), { mode: 0o600 });
}

// ══════════════════════════════════════════════════════════════════════════════
// Commands
// ══════════════════════════════════════════════════════════════════════════════

const commands = {
  /**
   * Initialize a new Intercloud project
   */
  async init(args) {
    const configDir = ensureConfigDir();
    const config = loadConfig();
    saveConfig(config);

    console.log(`Initialized Intercloud project in ${configDir}`);
    console.log(`  Version: ${Inter.VERSION}`);
    console.log(`  Config: ${path.join(configDir, CONFIG_FILE)}`);
    console.log(`  Activities: ${path.join(configDir, ACTIVITIES_DIR)}`);
    console.log();
    console.log('Next steps:');
    console.log('  inter key generate    # Generate signing keys');
    console.log('  inter activity create <id>  # Create an activity');
  },

  /**
   * Key management commands
   */
  async key(args) {
    const subcommand = args[0];

    switch (subcommand) {
      case 'generate': {
        const format = args[1] || 'ES256';
        const secret = Inter.Crypto.generateSecret();
        const keypair = await Inter.Crypto.deriveKeypair(secret, format);
        const keyURI = Inter.Crypto.encodeKeyURI(keypair.publicKey, format);

        const keys = {
          format,
          secret: Inter.Hash.toBase64(secret),
          publicKey: Inter.Hash.toBase64(keypair.publicKey),
          keyURI,
          createdAt: new Date().toISOString()
        };

        saveKeys(keys);

        console.log('Generated new keypair:');
        console.log(`  Format: ${format}`);
        console.log(`  Key URI: ${keyURI}`);
        console.log(`  Saved to: ${path.join(getConfigDir(), KEYS_FILE)}`);
        break;
      }

      case 'show': {
        const keys = loadKeys();
        if (!keys) {
          console.error('No keys found. Run: inter key generate');
          process.exit(1);
        }

        console.log('Current keypair:');
        console.log(`  Format: ${keys.format}`);
        console.log(`  Key URI: ${keys.keyURI}`);
        console.log(`  Created: ${keys.createdAt}`);
        break;
      }

      case 'export': {
        const keys = loadKeys();
        if (!keys) {
          console.error('No keys found. Run: inter key generate');
          process.exit(1);
        }

        // Export only public key info
        const exported = {
          format: keys.format,
          publicKey: keys.publicKey,
          keyURI: keys.keyURI
        };

        console.log(JSON.stringify(exported, null, 2));
        break;
      }

      default:
        console.log('Usage: inter key <generate|show|export> [format]');
        console.log('  generate [format]  Generate new keypair (default: ES256)');
        console.log('  show               Show current public key');
        console.log('  export             Export public key as JSON');
    }
  },

  /**
   * Activity management commands
   */
  async activity(args) {
    const subcommand = args[0];

    switch (subcommand) {
      case 'create': {
        const id = args[1];
        if (!id) {
          console.error('Usage: inter activity create <id>');
          process.exit(1);
        }

        const keys = loadKeys();
        if (!keys) {
          console.error('No keys found. Run: inter key generate');
          process.exit(1);
        }

        const secret = Inter.Hash.fromBase64(keys.secret);
        const activity = new Inter.Activity({ id });

        // Create genesis action
        await activity.createAction(
          'genesis',
          { creator: keys.keyURI },
          secret,
          keys.format
        );

        // Save activity
        const activityPath = path.join(getConfigDir(), ACTIVITIES_DIR, `${id}.json`);
        fs.writeFileSync(activityPath, JSON.stringify(activity.toObject(), null, 2));

        console.log(`Created activity: ${id}`);
        console.log(`  Head hash: ${activity.getHead().hash}`);
        console.log(`  Saved to: ${activityPath}`);
        break;
      }

      case 'list': {
        const activitiesDir = path.join(getConfigDir(), ACTIVITIES_DIR);
        if (!fs.existsSync(activitiesDir)) {
          console.log('No activities found.');
          return;
        }

        const files = fs.readdirSync(activitiesDir).filter(f => f.endsWith('.json'));
        if (files.length === 0) {
          console.log('No activities found.');
          return;
        }

        console.log('Activities:');
        for (const file of files) {
          const data = JSON.parse(fs.readFileSync(path.join(activitiesDir, file), 'utf8'));
          console.log(`  ${data.id} (${data.actions.length} actions)`);
        }
        break;
      }

      case 'show': {
        const id = args[1];
        if (!id) {
          console.error('Usage: inter activity show <id>');
          process.exit(1);
        }

        const activityPath = path.join(getConfigDir(), ACTIVITIES_DIR, `${id}.json`);
        if (!fs.existsSync(activityPath)) {
          console.error(`Activity not found: ${id}`);
          process.exit(1);
        }

        const data = JSON.parse(fs.readFileSync(activityPath, 'utf8'));
        const activity = Inter.Activity.fromObject(data);
        const head = activity.getHead();

        console.log(`Activity: ${id}`);
        console.log(`  Actions: ${activity.actions.length}`);
        console.log(`  Head index: ${head.index}`);
        console.log(`  Head hash: ${head.hash}`);
        console.log();

        if (args[2] === '--log') {
          console.log('Action log:');
          for (let i = 0; i < activity.actions.length; i++) {
            const action = activity.actions[i];
            const actionId = action.id || (action.hash ? action.hash() : 'unknown');
            console.log(`  [${i}] ${action.type || action.payload?.type || 'unknown'} - ${actionId.substring(0, 16)}...`);
          }
        }
        break;
      }

      default:
        console.log('Usage: inter activity <create|list|show>');
        console.log('  create <id>        Create new activity');
        console.log('  list               List all activities');
        console.log('  show <id> [--log]  Show activity details');
    }
  },

  /**
   * Action management commands
   */
  async action(args) {
    const subcommand = args[0];

    switch (subcommand) {
      case 'create': {
        const activityId = args[1];
        const type = args[2] || 'update';

        if (!activityId) {
          console.error('Usage: inter action create <activityId> [type] [--data <json>]');
          process.exit(1);
        }

        const keys = loadKeys();
        if (!keys) {
          console.error('No keys found. Run: inter key generate');
          process.exit(1);
        }

        // Load activity
        const activityPath = path.join(getConfigDir(), ACTIVITIES_DIR, `${activityId}.json`);
        if (!fs.existsSync(activityPath)) {
          console.error(`Activity not found: ${activityId}`);
          process.exit(1);
        }

        const data = JSON.parse(fs.readFileSync(activityPath, 'utf8'));
        const activity = Inter.Activity.fromObject(data);

        // Parse payload data
        let payload = {};
        const dataIdx = args.indexOf('--data');
        if (dataIdx !== -1 && args[dataIdx + 1]) {
          try {
            payload = JSON.parse(args[dataIdx + 1]);
          } catch (e) {
            console.error('Invalid JSON data');
            process.exit(1);
          }
        }

        // Create action
        const secret = Inter.Hash.fromBase64(keys.secret);
        const result = await activity.createAction(type, payload, secret, keys.format);

        // Save activity
        fs.writeFileSync(activityPath, JSON.stringify(activity.toObject(), null, 2));

        console.log(`Created action on ${activityId}:`);
        console.log(`  Type: ${type}`);
        console.log(`  Action hash: ${result.action.hash()}`);
        console.log(`  New head: ${activity.getHead().hash}`);
        break;
      }

      case 'verify': {
        const activityId = args[1];
        const actionIndex = parseInt(args[2], 10);

        if (!activityId || isNaN(actionIndex)) {
          console.error('Usage: inter action verify <activityId> <index>');
          process.exit(1);
        }

        const activityPath = path.join(getConfigDir(), ACTIVITIES_DIR, `${activityId}.json`);
        if (!fs.existsSync(activityPath)) {
          console.error(`Activity not found: ${activityId}`);
          process.exit(1);
        }

        const data = JSON.parse(fs.readFileSync(activityPath, 'utf8'));
        const activity = Inter.Activity.fromObject(data);

        if (actionIndex < 0 || actionIndex >= activity.actions.length) {
          console.error(`Invalid action index: ${actionIndex}`);
          process.exit(1);
        }

        const action = activity.actions[actionIndex];
        const valid = await action.verify();

        console.log(`Action ${actionIndex} verification: ${valid ? 'VALID' : 'INVALID'}`);
        break;
      }

      default:
        console.log('Usage: inter action <create|verify>');
        console.log('  create <activityId> [type] [--data <json>]  Create action');
        console.log('  verify <activityId> <index>                 Verify action signature');
    }
  },

  /**
   * Watcher commands
   */
  async watcher(args) {
    const subcommand = args[0];

    switch (subcommand) {
      case 'attest': {
        const activityId = args[1];

        if (!activityId) {
          console.error('Usage: inter watcher attest <activityId>');
          process.exit(1);
        }

        const keys = loadKeys();
        if (!keys) {
          console.error('No keys found. Run: inter key generate');
          process.exit(1);
        }

        // Load activity
        const activityPath = path.join(getConfigDir(), ACTIVITIES_DIR, `${activityId}.json`);
        if (!fs.existsSync(activityPath)) {
          console.error(`Activity not found: ${activityId}`);
          process.exit(1);
        }

        const data = JSON.parse(fs.readFileSync(activityPath, 'utf8'));
        const activity = Inter.Activity.fromObject(data);
        const head = activity.getHead();

        // Create watcher and attestation
        const secret = Inter.Hash.fromBase64(keys.secret);
        const watcher = new Inter.Watcher({
          id: 'cli-watcher',
          secret,
          format: keys.format
        });

        const attestation = await watcher.attest(activity);

        console.log('Created attestation:');
        console.log(`  Activity: ${activityId}`);
        console.log(`  Index: ${head.index}`);
        console.log(`  Hash: ${head.hash}`);
        console.log(`  Watcher: ${watcher.keyURI}`);
        console.log(`  Signature: ${Inter.Hash.toBase64(new Uint8Array(attestation.signature.bytes)).substring(0, 32)}...`);
        break;
      }

      default:
        console.log('Usage: inter watcher <attest>');
        console.log('  attest <activityId>  Create attestation for activity head');
    }
  },

  /**
   * Hash utility
   */
  async hash(args) {
    const input = args.join(' ');
    if (!input) {
      console.error('Usage: inter hash <data>');
      process.exit(1);
    }

    const hash = Inter.Hash.hash(input);
    console.log(hash);
  },

  /**
   * Capability commands
   */
  async capability(args) {
    const subcommand = args[0];

    switch (subcommand) {
      case 'create': {
        const resource = args[1] || '*';
        const actionsStr = args[2] || '*';
        const holder = args[3];

        const keys = loadKeys();
        if (!keys) {
          console.error('No keys found. Run: inter key generate');
          process.exit(1);
        }

        const secret = Inter.Hash.fromBase64(keys.secret);
        const keypair = await Inter.Crypto.deriveKeypair(secret, keys.format);

        const cap = await Inter.createRootCapability({
          issuer: keys.keyURI,
          holder: holder || keys.keyURI,
          resource,
          actions: actionsStr.split(','),
          secret: keypair.privateKey,
          format: keys.format,
          expiresIn: 3600000  // 1 hour
        });

        const token = Inter.toToken(cap);

        console.log('Created capability:');
        console.log(`  Resource: ${resource}`);
        console.log(`  Actions: ${actionsStr}`);
        console.log(`  Holder: ${holder || keys.keyURI}`);
        console.log(`  Expires: ${new Date(cap.constraints.expiresAt).toISOString()}`);
        console.log();
        console.log('Token:');
        console.log(token);
        break;
      }

      case 'verify': {
        const token = args[1];

        if (!token) {
          console.error('Usage: inter capability verify <token>');
          process.exit(1);
        }

        try {
          const cap = Inter.fromToken(token);
          console.log('Capability:');
          console.log(`  ID: ${cap.id}`);
          console.log(`  Issuer: ${cap.issuer}`);
          console.log(`  Holder: ${cap.holder}`);
          console.log(`  Resource: ${cap.resource}`);
          console.log(`  Actions: ${cap.actions.join(', ')}`);
          if (cap.constraints.expiresAt) {
            const expired = Date.now() >= cap.constraints.expiresAt;
            console.log(`  Expires: ${new Date(cap.constraints.expiresAt).toISOString()} ${expired ? '(EXPIRED)' : ''}`);
          }
          console.log(`  Delegation depth: ${cap.delegationDepth}`);
          console.log(`  Signed: ${cap.signature ? 'Yes' : 'No'}`);
        } catch (e) {
          console.error('Invalid token:', e.message);
          process.exit(1);
        }
        break;
      }

      default:
        console.log('Usage: inter capability <create|verify>');
        console.log('  create [resource] [actions] [holder]  Create capability token');
        console.log('  verify <token>                        Decode and show capability');
    }
  },

  /**
   * Version info
   */
  async version() {
    console.log(`Intercloud v${Inter.VERSION}`);
    console.log('Push-based post-blockchain Layer 1');
    console.log();
    console.log('Supported algorithms:');
    console.log('  ES256 (P-256 ECDSA)');
    console.log('  SPHINCS+-SHA2-128f (Post-quantum hash-based)');
    console.log('  AES-256-GCM (Symmetric encryption)');
  },

  /**
   * Help
   */
  async help() {
    console.log('Intercloud CLI');
    console.log();
    console.log('Usage: inter <command> [options]');
    console.log();
    console.log('Commands:');
    console.log('  init                    Initialize project');
    console.log('  key <sub>               Key management (generate, show, export)');
    console.log('  activity <sub>          Activity management (create, list, show)');
    console.log('  action <sub>            Action management (create, verify)');
    console.log('  watcher <sub>           Watcher operations (attest)');
    console.log('  capability <sub>        Capability management (create, verify)');
    console.log('  hash <data>             Compute content hash');
    console.log('  version                 Show version info');
    console.log('  help                    Show this help');
    console.log();
    console.log('Run "inter <command>" for command-specific help.');
  }
};

// ══════════════════════════════════════════════════════════════════════════════
// Main Entry Point
// ══════════════════════════════════════════════════════════════════════════════

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'help';
  const commandArgs = args.slice(1);

  if (commands[command]) {
    try {
      await commands[command](commandArgs);
    } catch (error) {
      console.error('Error:', error.message);
      if (process.env.DEBUG) {
        console.error(error.stack);
      }
      process.exit(1);
    }
  } else {
    console.error(`Unknown command: ${command}`);
    console.error('Run "inter help" for usage.');
    process.exit(1);
  }
}

// Run if invoked directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

export { commands, main };
export default { commands, main };
