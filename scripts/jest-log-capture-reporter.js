/**
 * PD-020 AC4: Jest reporter that writes every console message produced by the
 * code under test to a log file, so scripts/scan-pii.js can scan it.
 *
 * Test titles and assertion messages are NOT captured (they legitimately
 * contain fictitious IDs); only what the code logged through console.*, plus
 * process.stdout / process.stderr writes when installStdioCapture() runs as a
 * Jest setup file (scripts/test-pii-logs.js adds it).
 * Requires the buffered console, i.e. `--verbose=false` and not `--silent`.
 *
 * Output: $PAKDRAW_LOG_CAPTURE_DIR/<name>.log, where <name> is
 * $PAKDRAW_LOG_CAPTURE_NAME or the rootDir basename. stdio writes go first to
 * <name>.stdio.log (one record per write) and are appended by the reporter.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const STDIO_RECORD_END = '\n# pakdraw-stdio-end\n';

function captureName(rootDir) {
  return process.env.PAKDRAW_LOG_CAPTURE_NAME || path.basename(rootDir);
}

class JestLogCaptureReporter {
  constructor(globalConfig) {
    const dir = process.env.PAKDRAW_LOG_CAPTURE_DIR;
    if (!dir) {
      throw new Error('PAKDRAW_LOG_CAPTURE_DIR is not set');
    }
    fs.mkdirSync(dir, { recursive: true });
    const name = captureName(globalConfig.rootDir);
    this.file = path.join(dir, `${name}.log`);
    this.stdioFile = path.join(dir, `${name}.stdio.log`);
    this.messages = 0;
    this.files = 0;
    fs.writeFileSync(this.file, '');
    fs.rmSync(this.stdioFile, { force: true });
  }

  onTestResult(test, testResult) {
    this.files += 1;
    const lines = (testResult.console || []).map(
      entry => `${entry.type}: ${entry.message}`,
    );
    this.messages += lines.length;
    if (lines.length) {
      fs.appendFileSync(this.file, `${lines.join('\n')}\n`);
    }
  }

  onRunComplete() {
    let stdio = 0;
    if (fs.existsSync(this.stdioFile)) {
      const raw = fs.readFileSync(this.stdioFile, 'utf8');
      stdio = raw.split(STDIO_RECORD_END).length - 1;
      fs.appendFileSync(this.file, raw);
      fs.rmSync(this.stdioFile, { force: true });
    }
    // Counts only, no values: proves the reporter ran.
    fs.appendFileSync(
      this.file,
      `# pakdraw-log-capture files=${this.files} messages=${this.messages} stdio=${stdio}\n`,
    );
  }
}

/**
 * Jest setup file helper: replaces `process.stdout` / `process.stderr` of the
 * test environment (not of the Jest process) by proxies that also append each
 * write to $PAKDRAW_LOG_CAPTURE_DIR/<name>.stdio.log. Works in workers and in
 * band, since Jest's own output does not go through the sandbox `process`.
 */
function installStdioCapture() {
  const dir = process.env.PAKDRAW_LOG_CAPTURE_DIR;
  if (!dir) {
    return;
  }
  const name = process.env.PAKDRAW_LOG_CAPTURE_NAME || path.basename(dir);
  const file = path.join(dir, `${name}.stdio.log`);
  for (const key of ['stdout', 'stderr']) {
    const real = process[key];
    const write = function write(chunk, ...rest) {
      const text = Buffer.isBuffer(chunk)
        ? chunk.toString('utf8')
        : String(chunk);
      fs.appendFileSync(file, `${key}: ${text}${STDIO_RECORD_END}`);
      return real.write(chunk, ...rest);
    };
    const proxy = new Proxy(real, {
      get(target, prop) {
        if (prop === 'write') {
          return write;
        }
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    Object.defineProperty(process, key, {
      configurable: true,
      enumerable: true,
      get: () => proxy,
    });
  }
}

module.exports = JestLogCaptureReporter;
module.exports.installStdioCapture = installStdioCapture;
