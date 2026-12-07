#!/usr/bin/env node
/**
 * PD-020 AC4 / PD-005 AC3: run the Jest suites of every workspace (read from
 * the root package.json "workspaces") with log capture, then scan the
 * captured logs with scan-pii. Fails if a suite fails or dies, if capture did
 * not happen, if a workspace captured fewer messages than required, or if the
 * scanner finds any hit (or dies).
 *
 * Capture covers console.* (Jest buffered console) AND process.stdout /
 * process.stderr writes made by code under test (a setup file added through a
 * wrapper Jest config that extends the workspace config).
 *
 * Minimum captured messages (console + stdio) per workspace: the `mobile`
 * workspace must log at least PAKDRAW_PII_MIN_MESSAGES (default 1) so the gate
 * cannot pass by scanning nothing; others have no minimum. Set it to 0 only
 * locally, until the unmocked logger test (rn-dev) lands.
 *
 * Usage: node scripts/test-pii-logs.js [extra paths to scan, e.g. export files]
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const JEST = path.join(ROOT, 'node_modules', 'jest', 'bin', 'jest.js');
const REPORTER = path.join(__dirname, 'jest-log-capture-reporter.js');
const MIN_MESSAGES_WORKSPACE = 'mobile';

/**
 * Workspaces from the root package.json, in order. Supports explicit paths
 * and a trailing "/*" glob. Keeps only workspaces whose test script is Jest.
 * @param {string} root
 * @returns {string[]} repo-relative POSIX paths
 */
function readWorkspaces(root) {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const patterns = Array.isArray(pkg.workspaces)
    ? pkg.workspaces
    : (pkg.workspaces && pkg.workspaces.packages) || [];
  const dirs = [];
  for (const p of patterns) {
    if (p.endsWith('/*')) {
      const base = p.slice(0, -2);
      const abs = path.join(root, base);
      if (fs.existsSync(abs)) {
        for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
          if (e.isDirectory()) {
            dirs.push(`${base}/${e.name}`);
          }
        }
      }
    } else {
      dirs.push(p);
    }
  }
  return dirs.filter(ws => {
    const file = path.join(root, ws, 'package.json');
    if (!fs.existsSync(file)) {
      return false;
    }
    const test = (JSON.parse(fs.readFileSync(file, 'utf8')).scripts || {}).test;
    return typeof test === 'string' && /\bjest\b/.test(test);
  });
}

/** Minimum captured messages for a workspace (see header). */
function minMessagesFor(ws, env = process.env) {
  if (path.basename(ws) !== MIN_MESSAGES_WORKSPACE) {
    return 0;
  }
  const raw = env.PAKDRAW_PII_MIN_MESSAGES;
  if (raw === undefined || raw === '') {
    return 1;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error('PAKDRAW_PII_MIN_MESSAGES must be an integer >= 0');
  }
  return n;
}

/**
 * Writes a Jest config that extends the workspace config with the stdio
 * capture setup file. Returns its path.
 */
function writeWrapperConfig(wsDir, workDir, name) {
  const setup = path.join(workDir, `${name}.stdio-setup.js`);
  fs.writeFileSync(
    setup,
    `require(${JSON.stringify(REPORTER)}).installStdioCapture();\n`,
  );
  const config = path.join(workDir, `${name}.jest.config.js`);
  const baseFile = path.join(wsDir, 'jest.config.js');
  fs.writeFileSync(
    config,
    [
      "'use strict';",
      `const base = ${
        fs.existsSync(baseFile)
          ? `require(${JSON.stringify(baseFile)})`
          : `require(${JSON.stringify(
              path.join(wsDir, 'package.json'),
            )}).jest || {}`
      };`,
      'module.exports = {',
      '  ...base,',
      `  rootDir: ${JSON.stringify(wsDir)},`,
      `  setupFiles: [...(base.setupFiles || []), ${JSON.stringify(setup)}],`,
      '};',
      '',
    ].join('\n'),
  );
  return config;
}

/**
 * Runs one workspace's Jest with capture. Returns null on success or an
 * error message.
 */
function runWorkspace(ws, { root = ROOT, logDir, workDir, env = process.env }) {
  const wsDir = path.join(root, ws);
  const name = path.basename(ws);
  const config = writeWrapperConfig(wsDir, workDir, name);
  const r = spawnSync(
    process.execPath,
    [
      JEST,
      '--ci',
      '--config',
      config,
      '--verbose=false',
      '--silent=false',
      '--reporters=default',
      `--reporters=${REPORTER}`,
    ],
    {
      cwd: wsDir,
      env: {
        ...env,
        PAKDRAW_LOG_CAPTURE_DIR: logDir,
        PAKDRAW_LOG_CAPTURE_NAME: name,
      },
      stdio: 'inherit',
    },
  );
  if (exitCodeOf(r) !== 0) {
    return `Jest failed in ${ws} (status ${r.status}, signal ${r.signal})`;
  }
  const log = path.join(logDir, `${name}.log`);
  const summary =
    fs.existsSync(log) &&
    /# pakdraw-log-capture files=(\d+) messages=(\d+) stdio=(\d+)/.exec(
      fs.readFileSync(log, 'utf8'),
    );
  if (!summary || +summary[1] < 1) {
    return `no log capture for ${ws}`;
  }
  const captured = +summary[2] + +summary[3];
  const min = minMessagesFor(ws, env);
  if (captured < min) {
    return `${ws} captured ${captured} message(s), at least ${min} required (PAKDRAW_PII_MIN_MESSAGES)`;
  }
  return null;
}

/** A child killed by a signal has status null: that is a failure. */
function exitCodeOf(result) {
  return result.status ?? 1;
}

function main(argv) {
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pakdraw-test-logs-'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pakdraw-test-work-'));
  try {
    const workspaces = readWorkspaces(ROOT);
    if (workspaces.length === 0) {
      console.error('test-pii-logs: no Jest workspace found');
      return 1;
    }
    for (const ws of workspaces) {
      let err;
      try {
        err = runWorkspace(ws, { logDir, workDir });
      } catch (e) {
        err = e.message;
      }
      if (err) {
        console.error(`test-pii-logs: ${err}`);
        return 1;
      }
    }
    const scan = spawnSync(
      process.execPath,
      [path.join(__dirname, 'scan-pii.js'), logDir, ...argv.slice(2)],
      { stdio: 'inherit' },
    );
    return exitCodeOf(scan);
  } finally {
    fs.rmSync(logDir, { recursive: true, force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

module.exports = {
  exitCodeOf,
  readWorkspaces,
  minMessagesFor,
  runWorkspace,
  writeWrapperConfig,
};

if (require.main === module) {
  process.exitCode = main(process.argv);
}
