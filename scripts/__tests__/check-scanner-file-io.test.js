'use strict';

/**
 * PD-003 AC4 self-tests: one seeded violation per rule, string-aware comment
 * stripping, selection by source set and package, the ScannerStorage seam
 * allowed, and the real repository passes. All seeded code is fictitious.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const {
  checkScannerFileIo,
  isScannerSource,
  scannerSources,
  stripComments,
  ALLOWED,
} = require('../check-scanner-file-io');

const ROOT = path.resolve(__dirname, '../..');
const MODULE = 'mobile/android/app/src/main/java/pk/pakdraw/scanner/X.kt';
const CORE = 'mobile/android/scanner-core/src/main/kotlin/pk/pakdraw/X.kt';
const SEAM = [...ALLOWED][0];

const rules = (content, p = MODULE) =>
  checkScannerFileIo([{ path: p, content }]).map(v => v.rule);

test('ordinary scanner code passes', () => {
  assert.deepEqual(
    rules(
      [
        'package pk.pakdraw.scanner',
        'import pk.pakdraw.scanner.core.ScannerCore',
        'import com.facebook.react.bridge.Arguments',
        'val info = ops.info()',
        'val profile = filesize + 1',
        'val out = ByteArrayOutputStream()',
        'val d = resolver.openFileDescriptor(uri, "r")',
        'val s = resolver.openInputStream(uri)',
      ].join('\n'),
    ),
    [],
  );
  assert.deepEqual(rules('fun parse(s: String) = s.trim()\n', CORE), []);
});

test('each rule fires on a seeded violation', () => {
  const cases = [
    ['val f = File(dir, "x")', 'SCAN-IO-FILE'],
    ['import java.io.File', 'SCAN-IO-FILE'],
    ['import java.io.*', 'SCAN-IO-FILE'],
    ['FileOutputStream(f).use {}', 'SCAN-IO-FILE'],
    ['val mk = ::FileOutputStream', 'SCAN-IO-FILE'],
    ['RandomAccessFile(f, "rw")', 'SCAN-IO-FILE'],
    ['import java.nio.file.Path', 'SCAN-IO-NIO'],
    ['import kotlin.io.path.writeText', 'SCAN-IO-NIO'],
    ['Files.write(p, b)', 'SCAN-IO-NIO'],
    ['val p = Paths.get("x")', 'SCAN-IO-NIO'],
    ['val p = Path.of("x")', 'SCAN-IO-NIO'],
    ['FileSystems.getDefault()', 'SCAN-IO-NIO'],
    ['kotlin.io.createTempFile()', 'SCAN-IO-TEMP'],
    ['val d = ctx.cacheDir', 'SCAN-IO-APP-DIR'],
    ['val d = ctx.filesDir', 'SCAN-IO-APP-DIR'],
    ['val d = context.getCacheDir()', 'SCAN-IO-APP-DIR'],
    ['val d = ctx.noBackupFilesDir', 'SCAN-IO-APP-DIR'],
    ['ctx.openFileOutput("x", 0)', 'SCAN-IO-APP-DIR'],
    ['ctx.getSharedPreferences("x", 0)', 'SCAN-IO-APP-DIR'],
    ['ctx.openOrCreateDatabase("x", 0, null)', 'SCAN-IO-DB'],
    ['SQLiteDatabase.openDatabase(p, null, 0)', 'SCAN-IO-DB'],
    ['ctx.getExternalFilesDir(null)', 'SCAN-IO-EXTERNAL'],
    ['ctx.externalCacheDir', 'SCAN-IO-EXTERNAL'],
    ['MediaStore.Images.Media.EXTERNAL_CONTENT_URI', 'SCAN-IO-EXTERNAL'],
    ['ctx.contentResolver.openOutputStream(uri)', 'SCAN-IO-RESOLVER'],
    ['resolver.openOutputStream(uri, "wt")', 'SCAN-IO-RESOLVER'],
    ['resolver.openFileDescriptor(uri, "w")', 'SCAN-IO-RESOLVER'],
    ['resolver.openFileDescriptor(uri, "rw")', 'SCAN-IO-RESOLVER'],
    ['resolver.openFileDescriptor(uri, mode)', 'SCAN-IO-RESOLVER'],
    ['resolver.openAssetFileDescriptor(uri, "wa")', 'SCAN-IO-RESOLVER'],
    ['resolver.openFileDescriptor(', 'SCAN-IO-RESOLVER'],
    ['ParcelFileDescriptor.open(f, m)', 'SCAN-IO-RESOLVER'],
    ['val m = ParcelFileDescriptor.MODE_WRITE_ONLY', 'SCAN-IO-RESOLVER'],
    ['ImageCapture.OutputFileOptions.Builder(f).build()', 'SCAN-IO-CAMERAX'],
    ['FileOutputOptions.Builder(f).build()', 'SCAN-IO-CAMERAX'],
    ['MediaStoreOutputOptions.Builder(r, u).build()', 'SCAN-IO-CAMERAX'],
    ['import android.system.Os', 'SCAN-IO-OS'],
    ['Os.open(p, flags, 0)', 'SCAN-IO-OS'],
    ['f.writeBytes(b)', 'SCAN-IO-KOTLIN'],
    ['with(f) { writeText(s) }', 'SCAN-IO-KOTLIN'],
    ['f.appendText(s)', 'SCAN-IO-KOTLIN'],
    ['f.outputStream().use {}', 'SCAN-IO-KOTLIN'],
    ['f.bufferedWriter().use {}', 'SCAN-IO-KOTLIN'],
    ['out.writer().use {}', 'SCAN-IO-KOTLIN'],
    ['input.copyTo(out)', 'SCAN-IO-KOTLIN'],
    ['src.copyTo(dst, overwrite = true)', 'SCAN-IO-KOTLIN'],
    ['import pk.pakdraw.app.Helper', 'SCAN-IO-IMPORT'],
    ['import pk.pakdraw.util.*', 'SCAN-IO-IMPORT'],
    ['pk.pakdraw.app.Helper.save(ctx)', 'SCAN-IO-IMPORT'],
    ['import pk.pakdraw.scannerx.Helper', 'SCAN-IO-IMPORT'],
  ];
  for (const [line, rule] of cases) {
    assert.ok(rules(line).includes(rule), `${rule} on: ${line}`);
    assert.ok(rules(line, CORE).includes(rule), `${rule} (core) on: ${line}`);
  }
});

test('scanner packages and scanner-core may be referenced', () => {
  assert.deepEqual(
    rules(
      'import pk.pakdraw.scanner.core.id.IdMatcher\nimport pk.pakdraw.scanner.camera.Session\n',
    ),
    [],
  );
});

test('violation detail is path:line, never the source text', () => {
  const v = checkScannerFileIo([
    { path: MODULE, content: 'package x\n\nval d = ctx.cacheDir\n' },
  ]);
  assert.deepEqual(v, [{ rule: 'SCAN-IO-APP-DIR', detail: `${MODULE}:3` }]);
});

test('comments are ignored, line numbers kept', () => {
  assert.deepEqual(rules('// never write to cacheDir\nval x = 1\n'), []);
  assert.deepEqual(
    rules('/* File( filesDir\n createTempFile */ val x = 1'),
    [],
  );
  assert.deepEqual(rules('/* a /* nested */ File(x) still comment */'), []);
  const v = checkScannerFileIo([
    { path: MODULE, content: '/*\n a\n*/\nval f = File("x")\n' },
  ]);
  assert.deepEqual(v, [{ rule: 'SCAN-IO-FILE', detail: `${MODULE}:4` }]);
  assert.equal(stripComments('a /* b\nc */ d').split('\n').length, 2);
});

test('comment stripping is string-aware (security review item 2)', () => {
  const hidden = [
    'val u = "a//b"; FileOutputStream(x)',
    'val u = "/*"; FileOutputStream(x) // "*/"',
    'val q = \'"\'; val u = "//"; FileOutputStream(x)',
    'val e = "\\"//"; FileOutputStream(x)',
    'val r = """a//b"""; FileOutputStream(x)',
    'val t = "${"//"}"; FileOutputStream(x)',
    'val t = "${m.get("k") /* c */}//"; FileOutputStream(x)',
  ];
  for (const line of hidden) {
    assert.ok(rules(line).includes('SCAN-IO-FILE'), line);
  }
  assert.equal(stripComments('val u = "a//b" // c'), 'val u = "a//b"     ');
  // Strings are kept, so a forbidden name inside a string still fires.
  assert.ok(rules('val k = "cacheDir"').includes('SCAN-IO-APP-DIR'));
});

test('selection: non-test source sets, by path or by package', () => {
  const pkg = 'package pk.pakdraw.scanner\n';
  const sub = 'package pk.pakdraw.scanner.camera\n';
  const other = 'package pk.pakdraw.app\n';
  const yes = [
    ['mobile/android/app/src/main/java/pk/pakdraw/scanner/A.kt', other],
    ['mobile/android/app/src/debug/java/pk/pakdraw/scanner/A.kt', pkg],
    ['mobile/android/app/src/field/kotlin/x/A.kt', pkg],
    ['mobile/android/app/src/main/java/elsewhere/A.kt', sub],
    [
      'mobile/android/app/src/main/java/x/A.java',
      'package pk.pakdraw.scanner;\n',
    ],
    [CORE, 'package anything\n'],
  ];
  const no = [
    ['mobile/android/app/src/main/java/pk/pakdraw/app/A.kt', other],
    ['mobile/android/app/src/test/java/pk/pakdraw/scanner/A.kt', pkg],
    ['mobile/android/app/src/testDebug/java/x/A.kt', pkg],
    ['mobile/android/app/src/androidTest/java/x/A.kt', pkg],
    [
      'mobile/android/app/src/main/java/x/A.kt',
      '// package pk.pakdraw.scanner\n',
    ],
    [
      'mobile/android/app/src/main/java/x/A.kt',
      'package pk.pakdraw.scannerx\n',
    ],
    ['mobile/android/scanner-core/src/test/kotlin/A.kt', pkg],
  ];
  for (const [p, c] of yes) {
    assert.equal(isScannerSource(p, c), true, p);
  }
  for (const [p, c] of no) {
    assert.equal(isScannerSource(p, c), false, p);
  }
});

test('only the ScannerStorage seam may touch files', () => {
  assert.deepEqual(rules('import java.io.File\nFile(d, n)\n', SEAM), []);
  assert.ok(
    rules(
      'import java.io.File\n',
      'mobile/android/app/src/main/java/pk/pakdraw/scanner/sub/ScannerStorage.kt',
    ).includes('SCAN-IO-FILE'),
  );
  assert.ok(
    rules(
      'import java.io.File\n',
      'mobile/android/app/src/debug/java/pk/pakdraw/scanner/ScannerStorage.kt',
    ).includes('SCAN-IO-FILE'),
  );
});

test('the real repository passes and contains the seam', () => {
  const files = scannerSources(ROOT);
  assert.ok(
    files.some(f => f.path === SEAM),
    'ScannerStorage.kt scanned',
  );
  assert.ok(files.some(f => f.path.startsWith('mobile/android/scanner-core/')));
  assert.ok(!files.some(f => f.path.includes('/src/test/')), 'tests excluded');
  assert.deepEqual(checkScannerFileIo(files), []);
});
