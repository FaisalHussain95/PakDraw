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
  SHARED_PREFS_ALLOWED,
  appSources,
  checkAppStorageBoundary,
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

// --- ADR-0005 §2 / ADR-0004 §16 (M7): refs and keys, SQLCipher, noBackupFilesDir.

const REFS = 'mobile/android/app/src/main/java/pk/pakdraw/refs/X.kt';
const STORE = 'mobile/android/app/src/main/java/pk/pakdraw/store/X.kt';
const APP = 'mobile/android/app/src/main/java/pk/pakdraw/app/X.kt';
const storePkg = 'package pk.pakdraw.store\n';
const boundary = (content, p) =>
  checkAppStorageBoundary([{ path: p, content }]).map(v => v.rule);

test('scanner may use pk.pakdraw.refs and pk.pakdraw.keys only', () => {
  assert.deepEqual(
    rules('import pk.pakdraw.refs.Ref\nimport pk.pakdraw.keys.Hmac\n'),
    [],
  );
  for (const pkg of ['store', 'event', 'auth', 'app']) {
    assert.ok(
      rules(`import pk.pakdraw.${pkg}.Thing`).includes('SCAN-IO-IMPORT'),
      pkg,
    );
  }
  assert.ok(rules('import pk.pakdraw.refsx.Thing').includes('SCAN-IO-IMPORT'));
});

test('scanner, refs and keys never touch SQLCipher', () => {
  for (const line of [
    'import net.zetetic.database.sqlcipher.SQLiteDatabase',
    'val h = net.zetetic.database.Logger',
  ]) {
    assert.ok(rules(line).includes('SCAN-IO-SQLCIPHER'), line);
    assert.ok(rules(line, REFS).includes('SCAN-IO-SQLCIPHER'), line);
  }
});

test('refs and keys are I/O-free like the scanner', () => {
  assert.equal(isScannerSource(REFS, 'package pk.pakdraw.refs\n'), true);
  assert.equal(
    isScannerSource(
      'mobile/android/app/src/main/java/x/K.kt',
      'package pk.pakdraw.keys\n',
    ),
    true,
  );
  assert.equal(isScannerSource(STORE, storePkg), false);
  assert.ok(rules('val f = File(d, "x")', REFS).includes('SCAN-IO-FILE'));
  assert.ok(rules('ctx.noBackupFilesDir', REFS).includes('SCAN-IO-APP-DIR'));
});

test('only pk.pakdraw.store resolves noBackupFilesDir or uses SQLCipher', () => {
  assert.deepEqual(
    boundary(
      `${storePkg}import net.zetetic.database.sqlcipher.SQLiteDatabase\nval d = ctx.noBackupFilesDir\n`,
      STORE,
    ),
    [],
  );
  const cases = [
    [APP, 'val d = ctx.noBackupFilesDir', 'STORE-NO-BACKUP-DIR'],
    [APP, 'val d = context.getNoBackupFilesDir()', 'STORE-NO-BACKUP-DIR'],
    [
      APP,
      'import net.zetetic.database.sqlcipher.SQLiteDatabase',
      'STORE-SQLCIPHER',
    ],
    [
      'mobile/android/app/src/field/java/pk/pakdraw/event/E.kt',
      'val d = ctx.noBackupFilesDir',
      'STORE-NO-BACKUP-DIR',
    ],
    // A file under store/ that declares another package is not PakStore.
    [
      STORE,
      'package pk.pakdraw.app\nval d = ctx.noBackupFilesDir',
      'STORE-NO-BACKUP-DIR',
    ],
    // A store package declared outside the store directory is not PakStore.
    [APP, `${storePkg}val d = ctx.noBackupFilesDir`, 'STORE-NO-BACKUP-DIR'],
  ];
  for (const [p, content, rule] of cases) {
    assert.ok(boundary(content, p).includes(rule), `${rule}: ${p}`);
  }
  assert.deepEqual(boundary('// noBackupFilesDir in a comment\n', APP), []);
});

test('review L6: Android SQLite, SharedPreferences and app files stay in the store', () => {
  const cases = [
    ['import android.database.sqlite.SQLiteDatabase', 'STORE-ANDROID-SQLITE'],
    ['val p: SharedPreferences = x', 'STORE-SHARED-PREFS'],
    ['ctx.getSharedPreferences("ui", 0)', 'STORE-SHARED-PREFS'],
    [
      'PreferenceManager.getDefaultSharedPreferences(ctx)',
      'STORE-SHARED-PREFS',
    ],
    ['ctx.openFileOutput("x", 0)', 'STORE-FILE-OUTPUT'],
    ['ctx.getDatabasePath("x.db")', 'STORE-DATABASE-PATH'],
  ];
  for (const [line, rule] of cases) {
    assert.ok(boundary(line, APP).includes(rule), `${rule}: ${line}`);
    assert.deepEqual(boundary(`${storePkg}${line}`, STORE), [], line);
  }
  // An exact-path allowance lifts the SharedPreferences rule for that file only.
  SHARED_PREFS_ALLOWED.add(APP);
  try {
    assert.deepEqual(boundary('ctx.getSharedPreferences("ui", 0)', APP), []);
    assert.ok(
      boundary(
        'ctx.getSharedPreferences("ui", 0)',
        'mobile/android/app/src/main/java/pk/pakdraw/app/Y.kt',
      ).includes('STORE-SHARED-PREFS'),
    );
  } finally {
    SHARED_PREFS_ALLOWED.delete(APP);
  }
});

test('review L4: connection configuration only in store/SqlCipher.kt', () => {
  const SQLC = 'mobile/android/app/src/main/java/pk/pakdraw/store/SqlCipher.kt';
  for (const line of [
    'db.setForeignKeyConstraintsEnabled(false)',
    'db.setLocale(Locale.ROOT)',
    'db.enableWriteAheadLogging()',
  ]) {
    assert.deepEqual(boundary(`${storePkg}${line}`, SQLC), [], line);
    assert.ok(
      boundary(`${storePkg}${line}`, STORE).includes('STORE-SQLITE-CONFIG'),
      `store file: ${line}`,
    );
    assert.ok(boundary(line, APP).includes('STORE-SQLITE-CONFIG'), line);
  }
});

test('the real app module keeps the storage boundary', () => {
  const files = appSources(ROOT);
  assert.ok(files.some(f => f.path.includes('/pk/pakdraw/store/')));
  assert.ok(!files.some(f => /\/src\/(?:test|androidTest)/.test(f.path)));
  assert.deepEqual(checkAppStorageBoundary(files), []);
});
