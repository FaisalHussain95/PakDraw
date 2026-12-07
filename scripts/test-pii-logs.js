#!/usr/bin/env node
/**
 * PD-020 AC4 / PD-005 AC3: run the Jest suites (domain + mobile) with console
 * capture, then scan the captured logs with scan-pii. Fails if a suite fails,
 * if capture did not happen, or if the scanner finds any hit.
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
const WORKSPACES = ['packages/domain', 'mobile'];

function main(argv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pakdraw-test-logs-'));
  try {
    for (const ws of WORKSPACES) {
      const r = spawnSync(
        process.execPath,
        [
          JEST,
          '--ci',
          '--verbose=false',
          '--silent=false',
          '--reporters=default',
          `--reporters=${REPORTER}`,
        ],
        {
          cwd: path.join(ROOT, ws),
          env: { ...process.env, PAKDRAW_LOG_CAPTURE_DIR: dir },
          stdio: 'inherit',
        },
      );
      if (r.status !== 0) {
        console.error(`test-pii-logs: Jest failed in ${ws}`);
        return r.status || 1;
      }
      const log = path.join(dir, `${path.basename(ws)}.log`);
      if (
        !fs.existsSync(log) ||
        !/# pakdraw-log-capture files=[1-9]/.test(fs.readFileSync(log, 'utf8'))
      ) {
        console.error(`test-pii-logs: no log capture for ${ws}`);
        return 1;
      }
    }
    const scan = spawnSync(
      process.execPath,
      [path.join(__dirname, 'scan-pii.js'), dir, ...argv.slice(2)],
      { stdio: 'inherit' },
    );
    return scan.status;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv);
}
