/**
 * PD-020 AC4: Jest reporter that writes every console message produced by the
 * code under test to a log file, so scripts/scan-pii.js can scan it.
 *
 * Test titles and assertion messages are NOT captured (they legitimately
 * contain fictitious IDs); only what the code logged through console.*.
 * Requires the buffered console, i.e. `--verbose=false` and not `--silent`.
 *
 * Output: $PAKDRAW_LOG_CAPTURE_DIR/<rootDir basename>.log
 */
'use strict';

const fs = require('fs');
const path = require('path');

class JestLogCaptureReporter {
  constructor(globalConfig) {
    const dir = process.env.PAKDRAW_LOG_CAPTURE_DIR;
    if (!dir) {
      throw new Error('PAKDRAW_LOG_CAPTURE_DIR is not set');
    }
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, `${path.basename(globalConfig.rootDir)}.log`);
    this.messages = 0;
    this.files = 0;
    fs.writeFileSync(this.file, '');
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
    // Counts only, no values: proves the reporter ran.
    fs.appendFileSync(
      this.file,
      `# pakdraw-log-capture files=${this.files} messages=${this.messages}\n`,
    );
  }
}

module.exports = JestLogCaptureReporter;
