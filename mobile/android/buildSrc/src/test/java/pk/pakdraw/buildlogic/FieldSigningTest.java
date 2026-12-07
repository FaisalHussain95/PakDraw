package pk.pakdraw.buildlogic;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.BeforeClass;
import org.junit.ClassRule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/**
 * PD-008 AC1 and AC4: a seeded debug keystore is refused, a fictitious non-debug
 * keystore passes. Every keystore is generated with the JDK keytool in a temp folder
 * (deleted by JUnit), with dummy passwords. No keystore is in the repo.
 */
public class FieldSigningTest {

    @ClassRule public static final TemporaryFolder TMP = new TemporaryFolder();

    /** Dummy, test-only. Not a secret: it protects a throwaway fictitious key. */
    private static final String TEST_PASSWORD = "fictitious-test-only-123";

    /** Same shape as AGP's ~/.android/debug.keystore (alias, password, DN). */
    private static File debugKeystore;
    private static File fictitiousKeystore;
    private static File androidPasswordKeystore;

    @BeforeClass
    public static void setUp() throws Exception {
        debugKeystore = genKeystore("debug.keystore", "androiddebugkey", "android",
                "CN=Android Debug, O=Android, C=US");
        fictitiousKeystore = genKeystore("fictitious.p12", "pakdraw-field", TEST_PASSWORD,
                "CN=PakDraw Fictitious Test Key, O=Test Only");
        androidPasswordKeystore = genKeystore("android-pw.p12", "pakdraw-field", "android",
                "CN=PakDraw Fictitious Test Key 2, O=Test Only");
    }

    private static File genKeystore(String name, String alias, String password, String dname)
            throws Exception {
        File ks = new File(TMP.getRoot(), name);
        Process p = new ProcessBuilder(System.getProperty("pakdraw.keytool"),
                "-genkeypair", "-keystore", ks.getPath(), "-storetype", "PKCS12",
                "-alias", alias, "-keyalg", "RSA", "-keysize", "2048", "-validity", "2",
                "-dname", dname, "-storepass", password, "-keypass", password, "-noprompt")
                .redirectErrorStream(true).start();
        String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertEquals("keytool failed: " + out, 0, p.waitFor());
        return ks;
    }

    private static File props(String name, String body) throws IOException {
        File f = new File(TMP.newFolder(), name);
        Files.writeString(f.toPath(), body, StandardCharsets.UTF_8);
        return f;
    }

    private static File propsFor(File store, String password, String alias) throws IOException {
        return props("keystore.properties",
                "storeFile=" + store.getAbsolutePath().replace("\\", "\\\\") + "\n"
                        + "storePassword=" + password + "\n"
                        + "keyAlias=" + alias + "\n"
                        + "keyPassword=" + password + "\n");
    }

    private static List<String> rules(File properties, List<File> debugStores, String pin) {
        return names(FieldSigning.check(FieldSigning.load(properties), debugStores, pin));
    }

    private static List<String> names(List<FieldSigning.Violation> v) {
        return v.stream().map(x -> x.rule).collect(Collectors.toList());
    }

    private static String sha(File store, String password, String alias) throws Exception {
        return FieldSigning.certSha256(store, password.toCharArray(), alias);
    }

    @Test
    public void publicTemplateDebugFingerprintIsPinned() {
        assertTrue(FieldSigning.KNOWN_DEBUG_CERT_SHA256.contains(FieldSigning.normalizeSha256(
                "FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:"
                        + "9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C")));
    }

    @Test
    public void missingPropertiesFileFailsWithNamedRule() {
        assertEquals(List.of("FIELD-SIGN-NO-CONFIG"),
                rules(new File(TMP.getRoot(), "absent/keystore.properties"), List.of(), null));
    }

    @Test
    public void incompletePropertiesFailWithBadConfig() throws Exception {
        File p = props("keystore.properties", "storeFile=nope.jks\nkeyAlias=x\n");
        List<String> r = rules(p, List.of(), null);
        assertFalse(r.isEmpty());
        assertTrue(r.stream().allMatch("FIELD-SIGN-BAD-CONFIG"::equals));
    }

    @Test
    public void seededLocalDebugKeystoreIsRefused() throws Exception {
        List<String> r = rules(propsFor(debugKeystore, "android", "androiddebugkey"),
                List.of(debugKeystore), null);
        assertTrue(r.toString(), r.containsAll(List.of("FIELD-SIGN-DEBUG-PASSWORD",
                "FIELD-SIGN-DEBUG-ALIAS", "FIELD-SIGN-DEBUG-STORE", "FIELD-SIGN-DEBUG-CERT")));
    }

    @Test
    public void copiedDebugKeystoreIsRefusedByCertificate() throws Exception {
        File copy = new File(TMP.newFolder(), "renamed.jks");
        Files.copy(debugKeystore.toPath(), copy.toPath(), StandardCopyOption.REPLACE_EXISTING);
        // The copy's path is not a known debug store: its certificate still is.
        assertTrue(rules(propsFor(copy, "android", "androiddebugkey"), List.of(debugKeystore),
                null).contains("FIELD-SIGN-DEBUG-CERT"));
    }

    @Test
    public void knownPublicDebugCertificateIsRefusedWithoutAnyLocalDebugStore()
            throws Exception {
        // Stands in for the RN template cert (whose keystore is no longer in the repo):
        // a certificate in the known-public set fails even with a non-debug password.
        File p = propsFor(fictitiousKeystore, TEST_PASSWORD, "pakdraw-field");
        Set<String> known = Set.of(sha(fictitiousKeystore, TEST_PASSWORD, "pakdraw-field"));
        assertEquals(List.of("FIELD-SIGN-DEBUG-CERT"),
                names(FieldSigning.check(FieldSigning.load(p), List.of(), null, known)));
    }

    @Test
    public void anyKeystoreWithPasswordAndroidIsRefused() throws Exception {
        assertEquals(List.of("FIELD-SIGN-DEBUG-PASSWORD"),
                rules(propsFor(androidPasswordKeystore, "android", "pakdraw-field"),
                        List.of(debugKeystore), null));
    }

    @Test
    public void fictitiousNonDebugKeystorePasses() throws Exception {
        File p = propsFor(fictitiousKeystore, TEST_PASSWORD, "pakdraw-field");
        assertEquals(List.of(), rules(p, List.of(debugKeystore), null));
        String sha = FieldSigning.verify(p, List.of(debugKeystore), "");
        assertTrue(sha, sha.matches("([0-9A-F]{2}:){31}[0-9A-F]{2}"));
    }

    @Test
    public void relativeStoreFileResolvesNextToProperties() throws Exception {
        File dir = TMP.newFolder();
        Files.copy(fictitiousKeystore.toPath(), new File(dir, "pakdraw-field.p12").toPath());
        File p = new File(dir, "keystore.properties");
        Files.writeString(p.toPath(), "storeFile=pakdraw-field.p12\nstorePassword="
                + TEST_PASSWORD + "\nkeyAlias=pakdraw-field\nkeyPassword=" + TEST_PASSWORD
                + "\n");
        assertEquals(List.of(), rules(p, List.of(), null));
    }

    @Test
    public void pd080PinMatchPassesAndMismatchFails() throws Exception {
        File p = propsFor(fictitiousKeystore, TEST_PASSWORD, "pakdraw-field");
        String sha = sha(fictitiousKeystore, TEST_PASSWORD, "pakdraw-field");
        assertEquals(List.of(), rules(p, List.of(), sha.toLowerCase()));
        assertEquals(List.of("FIELD-SIGN-PIN-MISMATCH"),
                rules(p, List.of(), "00".repeat(32)));
        assertEquals(List.of("FIELD-SIGN-BAD-PIN"), rules(p, List.of(), "not-a-hash"));
    }

    @Test
    public void wrongPasswordFailsWithoutEchoingIt() throws Exception {
        String wrong = "wrong-dummy-password-xyz";
        File p = props("keystore.properties", "storeFile="
                + fictitiousKeystore.getAbsolutePath().replace("\\", "\\\\")
                + "\nstorePassword=" + wrong + "\nkeyAlias=pakdraw-field\nkeyPassword=" + wrong
                + "\n");
        try {
            FieldSigning.verify(p, List.of(), null);
            fail("expected refusal");
        } catch (IllegalStateException e) {
            assertTrue(e.getMessage().contains("FIELD-SIGN-BAD-CONFIG"));
            assertFalse(e.getMessage().contains(wrong));
        }
    }

    @Test
    public void configToStringRedactsPasswords() throws Exception {
        String s = FieldSigning.load(propsFor(fictitiousKeystore, TEST_PASSWORD,
                "pakdraw-field")).toString();
        assertFalse(s.contains(TEST_PASSWORD));
    }
}
