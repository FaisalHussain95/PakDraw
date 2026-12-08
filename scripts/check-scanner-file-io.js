#!/usr/bin/env node
/**
 * PD-003 AC4 static guard: the scanner module never touches the file system
 * except through its single I/O seam, ScannerStorage.kt, whose production
 * implementation refuses every create/write (CLAUDE.md "No temp files").
 *
 * Usage (repo root):
 *   node scripts/check-scanner-file-io.js
 *
 * Files checked (Kotlin/Java):
 * - every non-test source set of the app, mobile/android/app/src/<set>/{java,kotlin}
 *   (main, debug, field, ...; test* and androidTest* may use temp dirs), when the
 *   file declares `package pk.pakdraw.scanner[.*]` or lives under pk/pakdraw/scanner/;
 * - all of mobile/android/scanner-core/src/main (pure, no I/O by design).
 * Allowed: mobile/android/app/src/main/java/pk/pakdraw/scanner/ScannerStorage.kt
 *
 * Comments are ignored (string-aware: "a//b" is a string, not a comment);
 * string literals are still checked. Reports path:line only, never source text.
 * Rules:
 *   SCAN-IO-FILE      File( / FileOutputStream / FileWriter / RandomAccessFile ...,
 *                     ::FileOutputStream, java.io.File*, import java.io.*
 *   SCAN-IO-NIO       java.nio.file / kotlin.io.path / Files. / Paths. / Path.of /
 *                     FileSystems.
 *   SCAN-IO-TEMP      createTempFile / createTempDirectory
 *   SCAN-IO-APP-DIR   cacheDir / filesDir / noBackupFilesDir / dataDir / codeCacheDir /
 *                     getDir( / openFileOutput / openFileInput / getSharedPreferences
 *   SCAN-IO-DB        openOrCreateDatabase / getDatabasePath / SQLiteDatabase /
 *                     SQLiteOpenHelper / Room.databaseBuilder
 *   SCAN-IO-EXTERNAL  getExternal* / externalCacheDir / externalMediaDirs / MediaStore
 *   SCAN-IO-RESOLVER  openOutputStream; openFileDescriptor / openAssetFileDescriptor /
 *                     openTypedAssetFileDescriptor unless the mode is the literal "r";
 *                     ParcelFileDescriptor.open; ParcelFileDescriptor MODE_* write flags
 *   SCAN-IO-CAMERAX   ImageCapture.OutputFileOptions and the video File/MediaStore/
 *                     FileDescriptor OutputOptions (CameraX writing to storage)
 *   SCAN-IO-OS        android.system.Os / Os.open|creat|write|mkdir|rename
 *   SCAN-IO-KOTLIN    writeBytes( / writeText( / appendBytes( / appendText( /
 *                     outputStream( / bufferedWriter( / printWriter( / .writer( /
 *                     copyTo( / copyRecursively(
 *   SCAN-IO-IMPORT    reference to any pk.pakdraw.* package outside pk.pakdraw.scanner
 *                     (import or fully-qualified), so a helper in another package
 *                     cannot do the I/O. pk.pakdraw.scanner.* is allowed because this
 *                     guard checks all of it (scanner-core included).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');

const APP_SRC = 'mobile/android/app/src';
const CORE_MAIN = 'mobile/android/scanner-core/src/main';
const SCANNER_PATH_SEGMENT = '/pk/pakdraw/scanner/';
const ALLOWED = new Set([
  'mobile/android/app/src/main/java/pk/pakdraw/scanner/ScannerStorage.kt',
]);
const SOURCE_EXT = new Set(['.kt', '.kts', '.java']);
const TEST_SOURCE_SET = /^(?:test|androidTest)/;
const SCANNER_PACKAGE =
  /^\s*package\s+pk\.pakdraw\.scanner(?:\.[\w.]+)?\s*;?\s*$/m;

const IO_CLASSES =
  'File|FileOutputStream|FileInputStream|FileWriter|FileReader|RandomAccessFile|PrintWriter|PrintStream';

const RULES = [
  {
    rule: 'SCAN-IO-FILE',
    re: new RegExp(
      `\\b(?:${IO_CLASSES})\\s*\\(|::(?:${IO_CLASSES})\\b|\\bjava\\.io\\.(?:${IO_CLASSES})\\b|\\bimport\\s+java\\.io\\.\\*`,
    ),
  },
  {
    rule: 'SCAN-IO-NIO',
    re: /\bjava\.nio\.file\b|\bkotlin\.io\.path\b|\bFiles\.|\bPaths\.|\bPath\.of\b|\bFileSystems\./,
  },
  { rule: 'SCAN-IO-TEMP', re: /\bcreateTemp(?:File|Directory)\b/ },
  {
    rule: 'SCAN-IO-APP-DIR',
    re: /\b(?:cacheDir|getCacheDir|filesDir|getFilesDir|noBackupFilesDir|getNoBackupFilesDir|dataDir|getDataDir|codeCacheDir|getCodeCacheDir|getDir|openFileOutput|openFileInput|getSharedPreferences)\b/,
  },
  {
    rule: 'SCAN-IO-DB',
    re: /\b(?:openOrCreateDatabase|getDatabasePath|SQLiteDatabase|SQLiteOpenHelper)\b|\bRoom\.databaseBuilder\b/,
  },
  {
    rule: 'SCAN-IO-EXTERNAL',
    re: /\bgetExternal\w*|\bexternal(?:Cache|Files|Media)Dirs?\b|\bMediaStore\b/,
  },
  {
    rule: 'SCAN-IO-RESOLVER',
    test: line =>
      /\bopenOutputStream\b|\bParcelFileDescriptor\.open\b|\bMODE_(?:WRITE_ONLY|READ_WRITE|CREATE|TRUNCATE|APPEND)\b/.test(
        line,
      ) || hasNonReadOnlyFdOpen(line),
  },
  {
    rule: 'SCAN-IO-CAMERAX',
    re: /\bOutputFileOptions\b|\b(?:File|MediaStore|FileDescriptor)OutputOptions\b/,
  },
  {
    rule: 'SCAN-IO-OS',
    re: /\bandroid\.system\.Os\b|\bOs\.(?:open|creat|write|pwrite|mkdir|rename|link|symlink)\b/,
  },
  {
    rule: 'SCAN-IO-KOTLIN',
    re: /\b(?:writeBytes|writeText|appendBytes|appendText|outputStream|bufferedWriter|printWriter|copyTo|copyRecursively)\s*\(|\.writer\s*\(/,
  },
  {
    rule: 'SCAN-IO-IMPORT',
    re: /\bpk\.pakdraw\.(?!scanner\b)\w/,
  },
];

const FD_OPEN =
  /\b(?:openFileDescriptor|openAssetFileDescriptor|openTypedAssetFileDescriptor)\s*\(/g;

/** True if an fd-opening call on this line is not provably read-only ("r"). */
function hasNonReadOnlyFdOpen(line) {
  for (const m of line.matchAll(FD_OPEN)) {
    const rest = line.slice(m.index + m[0].length);
    const close = rest.indexOf(')');
    if (close < 0) {
      return true; // arguments span lines: cannot prove read-only
    }
    if (!/,\s*"r"\s*$/.test(rest.slice(0, close))) {
      return true;
    }
  }
  return false;
}

/**
 * Replaces comments with spaces (line breaks kept, so line numbers hold).
 * String-aware: "..." (with escapes), """raw""" and Kotlin ${...} templates
 * (recursively), and char literals ('"'), so "a//b" or "/*" in a string never
 * starts a comment. Kotlin block comments nest.
 */
function stripComments(src) {
  const n = src.length;
  let i = 0;
  let out = '';
  const blank = s => s.replace(/[^\n]/g, ' ');

  function code(inTemplate) {
    let depth = 0;
    while (i < n) {
      const c = src[i];
      const d = src[i + 1];
      if (c === '/' && d === '/') {
        const j = src.indexOf('\n', i);
        const end = j < 0 ? n : j;
        out += blank(src.slice(i, end));
        i = end;
      } else if (c === '/' && d === '*') {
        const start = i;
        let level = 0;
        while (i < n) {
          if (src.startsWith('/*', i)) {
            level++;
            i += 2;
          } else if (src.startsWith('*/', i)) {
            level--;
            i += 2;
            if (level === 0) {
              break;
            }
          } else {
            i++;
          }
        }
        out += blank(src.slice(start, i));
      } else if (c === '"') {
        string();
      } else if (c === "'") {
        charLiteral();
      } else {
        if (inTemplate) {
          if (c === '{') {
            depth++;
          } else if (c === '}') {
            if (depth === 0) {
              return;
            }
            depth--;
          }
        }
        out += c;
        i++;
      }
    }
  }

  function string() {
    const raw = src.startsWith('"""', i);
    const quote = raw ? '"""' : '"';
    out += quote;
    i += quote.length;
    while (i < n) {
      if (!raw && src[i] === '\\') {
        out += src.slice(i, i + 2);
        i += 2;
      } else if (src.startsWith(quote, i)) {
        out += quote;
        i += quote.length;
        while (raw && src[i] === '"') {
          out += '"';
          i++;
        }
        return;
      } else if (src[i] === '$' && src[i + 1] === '{') {
        out += '${';
        i += 2;
        code(true);
        if (i < n) {
          out += '}';
          i++;
        }
      } else if (!raw && src[i] === '\n') {
        return; // unterminated string: resume as code on the next line
      } else {
        out += src[i];
        i++;
      }
    }
  }

  function charLiteral() {
    const m = /^'(?:\\u[0-9a-fA-F]{4}|\\.|[^'\\\n])'/.exec(src.slice(i, i + 8));
    const lit = m ? m[0] : "'";
    out += lit;
    i += lit.length;
  }

  code(false);
  return out;
}

/** Whether a source file belongs to the scanner and must be checked. */
function isScannerSource(relPath, content) {
  if (relPath.startsWith(`${CORE_MAIN}/`)) {
    return true;
  }
  const m = relPath.match(
    /^mobile\/android\/app\/src\/([^/]+)\/(?:java|kotlin)\//,
  );
  if (!m || TEST_SOURCE_SET.test(m[1])) {
    return false;
  }
  return (
    relPath.includes(SCANNER_PATH_SEGMENT) ||
    SCANNER_PACKAGE.test(stripComments(content))
  );
}

/**
 * @param {{ path: string, content: string }[]} files repo-relative POSIX paths,
 *   already selected with isScannerSource
 * @returns {{ rule: string, detail: string }[]}
 */
function checkScannerFileIo(files) {
  const violations = [];
  for (const file of files) {
    if (ALLOWED.has(file.path)) {
      continue;
    }
    const lines = stripComments(file.content).split('\n');
    lines.forEach((line, i) => {
      for (const r of RULES) {
        if (r.re ? r.re.test(line) : r.test(line)) {
          violations.push({ rule: r.rule, detail: `${file.path}:${i + 1}` });
        }
      }
    });
  }
  return violations;
}

function listSources(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    return [];
  }
  const out = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const childRel = path.posix.join(rel, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSources(root, childRel));
    } else if (SOURCE_EXT.has(path.extname(entry.name))) {
      out.push(childRel);
    }
  }
  return out;
}

/** Scanner sources of the repo at `root`. */
function scannerSources(root) {
  return [...listSources(root, APP_SRC), ...listSources(root, CORE_MAIN)]
    .map(p => ({
      path: p,
      content: fs.readFileSync(path.join(root, p), 'utf8'),
    }))
    .filter(f => isScannerSource(f.path, f.content));
}

function main() {
  const files = scannerSources(REPO_ROOT);
  if (!files.some(f => ALLOWED.has(f.path))) {
    console.error('FAIL [SCAN-IO-SEAM-MISSING] ScannerStorage.kt not found');
    return 1;
  }
  const violations = checkScannerFileIo(files);
  if (violations.length === 0) {
    console.log(
      `PASS scanner file I/O only through ScannerStorage (${files.length} files)`,
    );
    return 0;
  }
  for (const v of violations) {
    console.error(`FAIL [${v.rule}] ${v.detail}`);
  }
  console.error(
    'Scanner file access must go through ScannerStorage (PD-003 AC4, CLAUDE.md "No temp files").',
  );
  return 1;
}

module.exports = {
  checkScannerFileIo,
  isScannerSource,
  scannerSources,
  stripComments,
  ALLOWED,
};

if (require.main === module) {
  process.exitCode = main();
}
