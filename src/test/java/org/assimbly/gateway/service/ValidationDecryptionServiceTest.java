package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.assimbly.util.EncryptionUtil;
import org.junit.jupiter.api.Test;

class ValidationDecryptionServiceTest {

    private final EncryptionUtil encryptionUtil = new EncryptionUtil("test-secret");
    private final ValidationDecryptionService service = new ValidationDecryptionService(() -> encryptionUtil);

    @Test
    void leavesPlainValuesAsTheyAre() {
        assertThat(service.decrypt("s3cret%20with+chars", "pwd")).isEqualTo("s3cret%20with+chars");
        assertThat(service.decrypt(null, "pwd")).isNull();
        assertThat(service.decrypt("", "pwd")).isEmpty();
    }

    @Test
    void decryptsAnEncryptedValue() {
        assertThat(service.decrypt(encryptionUtil.encrypt("s3cret"), "pwd")).isEqualTo("s3cret");
    }

    @Test
    void decryptsAnEncryptedValueThatIsStillPercentEncoded() {
        String encrypted = encryptedWithBase64Specials();
        // What the platform's encodeURIComponent makes of it, which Spring's one decode gives back
        String encodedOnce = URLEncoder.encode(encrypted, StandardCharsets.UTF_8).replace("%28", "(").replace("%29", ")");

        assertThat(encodedOnce).contains("%");
        assertThat(service.decrypt(encodedOnce, "pwd")).isEqualTo("p@ss word&=");
    }

    @Test
    void namesTheFieldWhenTheValueDoesNotDecrypt() {
        assertThatThrownBy(() -> service.decrypt("ENC(notvalid)", "pwd"))
            .isInstanceOf(IllegalStateException.class)
            .hasMessage("Could not decrypt 'pwd'.");

        String otherKey = new EncryptionUtil("another-secret").encrypt("s3cret");
        assertThatThrownBy(() -> service.decrypt(otherKey, "pwd"))
            .isInstanceOf(IllegalStateException.class)
            .hasMessage("Could not decrypt 'pwd'.");
    }

    @Test
    void namesTheFieldWhenNoKeyIsSet() {
        ValidationDecryptionService withoutKey = new ValidationDecryptionService(() -> null);

        assertThatThrownBy(() -> withoutKey.decrypt(encryptionUtil.encrypt("s3cret"), "pwd"))
            .isInstanceOf(IllegalStateException.class)
            .hasMessage("Could not decrypt 'pwd': no encryption key is set.");
        assertThat(withoutKey.decrypt("s3cret", "pwd")).isEqualTo("s3cret");
    }

    /** An encrypted value with a + / or = in it, which percent-encoding changes. */
    private String encryptedWithBase64Specials() {
        for (int i = 0; i < 100; i++) {
            String encrypted = encryptionUtil.encrypt("p@ss word&=");
            if (encrypted.contains("+") || encrypted.contains("/") || encrypted.contains("=")) {
                return encrypted;
            }
        }
        throw new AssertionError("No encrypted value with a Base64 + / or =");
    }
}
