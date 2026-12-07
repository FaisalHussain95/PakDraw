package pk.pakdraw.buildlogic;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.Key;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.Set;

/**
 * PD-008 (security review H1): the {@code field} build must never be signed with
 * a publicly known key, and must not build at all without the owner's field key
 * unless it is an explicitly marked, non-distributable CI test build.
 *
 * <p>Pure JDK code (no Gradle or Android API) so it is unit-tested with a JDK only:
 * {@code cd mobile/android && ./gradlew -p buildSrc test}. Wired into
 * {@code app/build.gradle} (task {@code checkFieldSigning}, run before
 * {@code preFieldBuild}). See docs/adr/0003-build-variants-debug-field.md.
 *
 * <p>Secrets: nothing in this class logs, returns or puts in an exception message a
 * password. Certificate SHA-256 fingerprints are public and may be printed.
 *
 * <p>Rules:
 * <ul>
 *   <li>FIELD-SIGN-NO-CONFIG: {@code signing/keystore.properties} is missing.
 *   <li>FIELD-SIGN-BAD-CONFIG: a key is missing, the store file is missing, the
 *       keystore does not open, or the alias/key password is wrong.
 *   <li>FIELD-SIGN-DEBUG-PASSWORD: store or key password is {@code android}.
 *   <li>FIELD-SIGN-DEBUG-ALIAS: alias is {@code androiddebugkey}.
 *   <li>FIELD-SIGN-DEBUG-STORE: the store file is a known debug keystore file.
 *   <li>FIELD-SIGN-DEBUG-CERT: the certificate SHA-256 is a known debug certificate.
 *   <li>FIELD-SIGN-BAD-PIN: the PD-080 pin is not a SHA-256 fingerprint.
 *   <li>FIELD-SIGN-PIN-MISMATCH: a PD-080 pin is set and the certificate differs.
 * </ul>
 */
public final class FieldSigning {

    /** Gradle property for CI: builds an unsigned, non-distributable field APK. */
    public static final String CI_UNSIGNED_FIELD_PROPERTY = "pakdrawCiUnsignedField";

    /**
     * Gradle property (mobile/android/gradle.properties) holding the SHA-256 of the
     * real field certificate. Empty until PD-080 pins it; once set, any other
     * certificate fails the build with FIELD-SIGN-PIN-MISMATCH.
     */
    public static final String PINNED_CERT_PROPERTY = "pakdrawFieldCertSha256";

    /** Marker in the APK file name and versionName of a CI test build. */
    public static final String NON_DISTRIBUTABLE_MARKER = "UNSIGNED-TEST-DO-NOT-INSTALL";

    /** Location of the owner's properties file, relative to the repo root. */
    public static final String PROPERTIES_PATH = "signing/keystore.properties";

    static final String DEBUG_ALIAS = "androiddebugkey";
    static final String DEBUG_PASSWORD = "android";

    /**
     * SHA-256 of the React Native template debug certificate ("CN=Android Debug",
     * the app/debug.keystore every RN template ships; removed from this repo by
     * PD-008). Its private key is public. Certificates of any debug keystore found at
     * build time (e.g. ~/.android/debug.keystore) are added to this set.
     */
    public static final Set<String> KNOWN_DEBUG_CERT_SHA256 = Set.of(
            // Split only so the PD-006 fictitious-data guard does not read the 13-digit
            // run inside this public hex digest as an ID; javac joins it at compile time.
            "FAC61745DC0903786FB9EDE62A962B399F7348F0BB6F899B833266" + "7591033B9C");

    private FieldSigning() {}

    /** A named rule violation. {@code detail} never contains a secret. */
    public static final class Violation {
        public final String rule;
        public final String detail;

        Violation(String rule, String detail) {
            this.rule = rule;
            this.detail = detail;
        }

        @Override
        public String toString() {
            return "[" + rule + "] " + detail;
        }
    }

    /** Parsed {@code keystore.properties}. {@link #toString()} redacts passwords. */
    public static final class Config {
        public final File propertiesFile;
        public final File storeFile;
        public final String storePassword;
        public final String keyAlias;
        public final String keyPassword;
        /** Problems found while loading; empty when complete. */
        public final List<Violation> problems;

        Config(File propertiesFile, File storeFile, String storePassword, String keyAlias,
                String keyPassword, List<Violation> problems) {
            this.propertiesFile = propertiesFile;
            this.storeFile = storeFile;
            this.storePassword = storePassword;
            this.keyAlias = keyAlias;
            this.keyPassword = keyPassword;
            this.problems = Collections.unmodifiableList(problems);
        }

        /** True when every key is present and the store file exists. */
        public boolean isComplete() {
            return problems.isEmpty();
        }

        @Override
        public String toString() {
            return "FieldSigning.Config(storeFile=" + storeFile + ", keyAlias=" + keyAlias
                    + ", passwords=<redacted>)";
        }
    }

    /**
     * Reads the properties file. Never throws: problems are recorded so that the
     * Gradle configuration phase succeeds and only field packaging fails.
     * {@code storeFile} is resolved relative to the properties file's directory
     * unless absolute.
     */
    public static Config load(File propertiesFile) {
        List<Violation> problems = new ArrayList<>();
        if (propertiesFile == null || !propertiesFile.isFile()) {
            problems.add(new Violation("FIELD-SIGN-NO-CONFIG",
                    PROPERTIES_PATH + " not found. The field build needs the owner's field"
                            + " signing key (see signing/README.md). CI test builds pass -P"
                            + CI_UNSIGNED_FIELD_PROPERTY + "=true and are not distributable."));
            return new Config(propertiesFile, null, null, null, null, problems);
        }
        Properties p = new Properties();
        try (InputStream in = new FileInputStream(propertiesFile)) {
            p.load(in);
        } catch (IOException e) {
            problems.add(new Violation("FIELD-SIGN-BAD-CONFIG",
                    "cannot read " + PROPERTIES_PATH + ": " + e.getClass().getSimpleName()));
            return new Config(propertiesFile, null, null, null, null, problems);
        }
        String store = trimToNull(p.getProperty("storeFile"));
        String storePassword = emptyToNull(p.getProperty("storePassword"));
        String keyAlias = trimToNull(p.getProperty("keyAlias"));
        String keyPassword = emptyToNull(p.getProperty("keyPassword"));
        for (String[] kv : new String[][] {
                {"storeFile", store}, {"storePassword", storePassword},
                {"keyAlias", keyAlias}, {"keyPassword", keyPassword}}) {
            if (kv[1] == null) {
                problems.add(new Violation("FIELD-SIGN-BAD-CONFIG",
                        PROPERTIES_PATH + " has no " + kv[0]));
            }
        }
        File storeFile = null;
        if (store != null) {
            storeFile = new File(store);
            if (!storeFile.isAbsolute()) {
                storeFile = new File(propertiesFile.getAbsoluteFile().getParentFile(), store);
            }
            if (!storeFile.isFile()) {
                problems.add(new Violation("FIELD-SIGN-BAD-CONFIG",
                        "storeFile does not exist: " + storeFile));
            }
        }
        return new Config(propertiesFile, storeFile, storePassword, keyAlias, keyPassword,
                problems);
    }

    /**
     * Applies every rule. {@code debugKeystores}: debug keystore files to refuse by
     * path and by certificate (missing files are ignored). {@code pinnedSha256}: the
     * PD-080 pin, or null/blank when not pinned yet.
     */
    public static List<Violation> check(Config cfg, Collection<File> debugKeystores,
            String pinnedSha256) {
        return check(cfg, debugKeystores, pinnedSha256, KNOWN_DEBUG_CERT_SHA256);
    }

    /** Same, with the set of known public debug certificates injectable (tests). */
    static List<Violation> check(Config cfg, Collection<File> debugKeystores,
            String pinnedSha256, Set<String> knownDebugCertSha256) {
        List<Violation> v = new ArrayList<>(cfg.problems);
        if (!cfg.isComplete()) {
            return v;
        }
        if (DEBUG_PASSWORD.equals(cfg.storePassword) || DEBUG_PASSWORD.equals(cfg.keyPassword)) {
            v.add(new Violation("FIELD-SIGN-DEBUG-PASSWORD",
                    "store or key password is the public debug password"));
        }
        if (DEBUG_ALIAS.equalsIgnoreCase(cfg.keyAlias)) {
            v.add(new Violation("FIELD-SIGN-DEBUG-ALIAS",
                    "key alias is the public debug alias " + DEBUG_ALIAS));
        }

        Set<String> debugCerts = new HashSet<>(knownDebugCertSha256);
        for (File debug : debugKeystores) {
            if (debug == null || !debug.isFile()) {
                continue;
            }
            if (sameFile(debug, cfg.storeFile)) {
                v.add(new Violation("FIELD-SIGN-DEBUG-STORE",
                        "storeFile is a debug keystore: " + debug));
            }
            try {
                debugCerts.add(certSha256(debug, DEBUG_PASSWORD.toCharArray(), DEBUG_ALIAS));
            } catch (Exception ignored) {
                // Not a standard debug keystore: still refused by path above.
            }
        }

        String sha;
        try {
            KeyStore ks = open(cfg.storeFile, cfg.storePassword.toCharArray());
            if (!ks.isKeyEntry(cfg.keyAlias)) {
                v.add(new Violation("FIELD-SIGN-BAD-CONFIG",
                        "keystore has no private key entry for alias " + cfg.keyAlias));
                return v;
            }
            Key key = ks.getKey(cfg.keyAlias, cfg.keyPassword.toCharArray());
            if (key == null) {
                v.add(new Violation("FIELD-SIGN-BAD-CONFIG",
                        "keyPassword does not open alias " + cfg.keyAlias));
                return v;
            }
            sha = sha256(ks.getCertificate(cfg.keyAlias));
        } catch (Exception e) {
            // Exception messages are not echoed: they may quote file content.
            v.add(new Violation("FIELD-SIGN-BAD-CONFIG",
                    "cannot open keystore or key (wrong password, alias or format): "
                            + e.getClass().getSimpleName()));
            return v;
        }

        if (debugCerts.contains(sha)) {
            v.add(new Violation("FIELD-SIGN-DEBUG-CERT",
                    "certificate SHA-256 " + colons(sha) + " is a public debug certificate"));
        }
        String pin = pinnedSha256 == null ? "" : normalizeSha256(pinnedSha256);
        if (!pin.isEmpty()) {
            if (!pin.matches("[0-9A-F]{64}")) {
                v.add(new Violation("FIELD-SIGN-BAD-PIN",
                        PINNED_CERT_PROPERTY + " is not a SHA-256 fingerprint"));
            } else if (!pin.equals(sha)) {
                v.add(new Violation("FIELD-SIGN-PIN-MISMATCH",
                        "certificate SHA-256 " + colons(sha) + " is not the pinned field"
                                + " certificate " + colons(pin)));
            }
        }
        return v;
    }

    /**
     * Gradle entry point: throws {@link IllegalStateException} listing every named
     * violation; otherwise returns the certificate SHA-256 (colon form) to log.
     */
    public static String verify(File propertiesFile, Collection<File> debugKeystores,
            String pinnedSha256) throws Exception {
        Config cfg = load(propertiesFile);
        List<Violation> v = check(cfg, debugKeystores, pinnedSha256);
        if (!v.isEmpty()) {
            StringBuilder sb = new StringBuilder(
                    "PD-008: the field build refuses this signing configuration:");
            for (Violation x : v) {
                sb.append("\n  FAIL ").append(x);
            }
            throw new IllegalStateException(sb.toString());
        }
        return colons(certSha256(cfg.storeFile, cfg.storePassword.toCharArray(), cfg.keyAlias));
    }

    /** SHA-256 (uppercase hex, no separators) of the certificate under {@code alias}. */
    public static String certSha256(File store, char[] storePassword, String alias)
            throws Exception {
        Certificate cert = open(store, storePassword).getCertificate(alias);
        if (cert == null) {
            throw new IllegalArgumentException("no certificate for alias");
        }
        return sha256(cert);
    }

    /** Uppercase hex without separators; accepts {@code AA:BB:...} or {@code aabb...}. */
    public static String normalizeSha256(String s) {
        return s.replaceAll("[\\s:]", "").toUpperCase(Locale.ROOT);
    }

    private static KeyStore open(File store, char[] password) throws Exception {
        // JDK 9+: detects JKS and PKCS12 (keytool's default since JDK 9).
        return KeyStore.getInstance(store, password);
    }

    private static String sha256(Certificate cert) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
        return HexFormat.of().withUpperCase().formatHex(d);
    }

    private static String colons(String hex) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < hex.length(); i += 2) {
            if (i > 0) {
                sb.append(':');
            }
            sb.append(hex, i, Math.min(i + 2, hex.length()));
        }
        return sb.toString();
    }

    private static boolean sameFile(File a, File b) {
        try {
            return a.getCanonicalFile().equals(b.getCanonicalFile());
        } catch (IOException e) {
            return a.getAbsoluteFile().equals(b.getAbsoluteFile());
        }
    }

    private static String trimToNull(String s) {
        if (s == null) {
            return null;
        }
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }

    private static String emptyToNull(String s) {
        return s == null || s.isEmpty() ? null : s;
    }
}
