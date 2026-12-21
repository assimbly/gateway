package org.assimbly.gateway.service;

import java.nio.charset.StandardCharsets;
import java.util.function.Supplier;
import org.assimbly.integrationrest.IntegrationRuntime;
import org.assimbly.util.EncryptionUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.web.util.UriUtils;

/**
 * Decrypts the ENC(...) secrets a connection test gets, with the key the runtime decrypts a Flow's ENC(...) values with.
 */
@Service
public class ValidationDecryptionService {

    private static final Logger log = LoggerFactory.getLogger(ValidationDecryptionService.class);

    // Why: the runtime binds the key its Flows are decrypted with under this name (ASSIMBLY_ENCRYPTION_SECRET, else the Jasypt key)
    static final String ENCRYPTION_UTIL_BEAN = "encryptionUtil";

    private final Supplier<EncryptionUtil> encryptionUtils;

    @Autowired
    public ValidationDecryptionService(IntegrationRuntime integrationRuntime) {
        this(() -> {
            try {
                return integrationRuntime
                    .getIntegration()
                    .getContext()
                    .getRegistry()
                    .lookupByNameAndType(ENCRYPTION_UTIL_BEAN, EncryptionUtil.class);
            } catch (Exception e) {
                log.warn("Could not get the runtime's encryption key", e);
                return null;
            }
        });
    }

    public ValidationDecryptionService(Supplier<EncryptionUtil> encryptionUtils) {
        this.encryptionUtils = encryptionUtils;
    }

    /**
     * Returns a value that isn't ENC(...) as it is, and an ENC(...) value decrypted.
     *
     * @throws IllegalStateException naming the field, when the value can't be decrypted or no key is set
     */
    public String decrypt(String value, String fieldName) {
        if (value == null || !value.startsWith(EncryptionUtil.ENCODE_PREFIX) || !value.endsWith(EncryptionUtil.ENCODE_SUFFIX)) {
            return value;
        }

        EncryptionUtil encryptionUtil = encryptionUtils.get();
        if (encryptionUtil == null) {
            throw new IllegalStateException("Could not decrypt '" + fieldName + "': no encryption key is set.");
        }

        try {
            return encryptionUtil.decrypt(decodeOnce(value));
        } catch (IllegalArgumentException | IllegalStateException e) {
            // Why: the cause tells a wrong key from a malformed value. Never log the value.
            log.warn("Could not decrypt '{}' for validation", fieldName, e);
            throw new IllegalStateException("Could not decrypt '" + fieldName + "'.", e);
        }
    }

    /**
     * Why: the platform encodes query values twice and Spring decodes them once, so the Base64 + / = of an encrypted
     * value can still arrive percent-encoded. An encrypted value never holds a literal %, so decoding it can't change one.
     */
    private static String decodeOnce(String value) {
        return value.indexOf('%') < 0 ? value : UriUtils.decode(value, StandardCharsets.UTF_8);
    }
}
