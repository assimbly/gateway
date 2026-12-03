package org.assimbly.gateway.service.mapper;

import com.datasonnet.Mapper;
import com.datasonnet.MapperBuilder;
import com.datasonnet.document.DefaultDocument;
import com.datasonnet.document.Document;
import com.datasonnet.document.MediaType;
import com.datasonnet.document.MediaTypes;
import jakarta.annotation.PreDestroy;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.assimbly.gateway.service.dto.MapperPreviewRequestDTO;
import org.assimbly.gateway.service.dto.MapperPreviewResponseDTO;
import org.springframework.stereotype.Service;

/**
 * Stateless DataSonnet execution engine for live preview and test mode ({@code POST /api/mapper/preview}).
 * Runs {@code com.datasonnet:datasonnet-mapper} directly on the JVM with size and timeout guardrails.
 */
@Service
public class DataSonnetPreviewService {

    static final int MAX_SCRIPT_CHARS = 256 * 1024;
    static final int MAX_PAYLOAD_CHARS = 1024 * 1024;
    static final long DEFAULT_TIMEOUT_MS = 5_000L;

    private final long timeoutMs;
    private final ExecutorService executor;

    public DataSonnetPreviewService() {
        this(DEFAULT_TIMEOUT_MS);
    }

    DataSonnetPreviewService(long timeoutMs) {
        this.timeoutMs = timeoutMs;
        this.executor = Executors.newCachedThreadPool(runnable -> {
            Thread thread = new Thread(runnable, "datasonnet-preview");
            thread.setDaemon(true);
            return thread;
        });
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdownNow();
    }

    public MapperPreviewResponseDTO preview(MapperPreviewRequestDTO request) {
        long startNanos = System.nanoTime();
        if (request == null || request.script() == null || request.script().isBlank()) {
            return new MapperPreviewResponseDTO(null, elapsedMs(startNanos), "DataSonnet script is required.");
        }
        if (request.script().length() > MAX_SCRIPT_CHARS) {
            return new MapperPreviewResponseDTO(
                null,
                elapsedMs(startNanos),
                "Script exceeds maximum allowed size of " + MAX_SCRIPT_CHARS + " characters."
            );
        }
        String payload = request.payload() != null ? request.payload() : "";
        if (payload.length() > MAX_PAYLOAD_CHARS) {
            return new MapperPreviewResponseDTO(
                null,
                elapsedMs(startNanos),
                "Payload exceeds maximum allowed size of " + MAX_PAYLOAD_CHARS + " characters."
            );
        }

        final MediaType inputType;
        final MediaType outputType;
        try {
            inputType = resolveMediaType(request.inputMimeType(), MediaTypes.APPLICATION_JSON);
            outputType = resolveMediaType(request.outputMimeType(), MediaTypes.APPLICATION_JSON);
        } catch (IllegalArgumentException ex) {
            return new MapperPreviewResponseDTO(null, elapsedMs(startNanos), "Unsupported MIME type: " + ex.getMessage());
        }

        Future<String> future = executor.submit(() -> executeTransform(request.script(), payload, inputType, outputType));
        try {
            String output = future.get(timeoutMs, TimeUnit.MILLISECONDS);
            return new MapperPreviewResponseDTO(output, elapsedMs(startNanos), null);
        } catch (TimeoutException ex) {
            future.cancel(true);
            return new MapperPreviewResponseDTO(
                null,
                elapsedMs(startNanos),
                "DataSonnet transformation timed out after " + timeoutMs + " ms."
            );
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return new MapperPreviewResponseDTO(null, elapsedMs(startNanos), "Transformation interrupted.");
        } catch (ExecutionException ex) {
            Throwable cause = ex.getCause() != null ? ex.getCause() : ex;
            String message =
                cause.getMessage() != null && !cause.getMessage().isBlank() ? cause.getMessage() : cause.getClass().getSimpleName();
            return new MapperPreviewResponseDTO(null, elapsedMs(startNanos), message);
        }
    }

    private String executeTransform(String script, String payload, MediaType inputType, MediaType outputType) {
        Mapper mapper = new MapperBuilder(script).withDefaultOutput(outputType).build();
        Document<String> inputDoc = new DefaultDocument<>(payload, inputType);
        Document<String> result = mapper.transform(inputDoc, Collections.emptyMap(), outputType);
        return result.getContent();
    }

    static MediaType resolveMediaType(String mimeType, MediaType fallback) {
        if (mimeType == null || mimeType.isBlank()) {
            return fallback;
        }
        String normalized = mimeType.trim().toLowerCase(Locale.ROOT);
        return switch (normalized) {
            case "application/json", "text/json" -> MediaTypes.APPLICATION_JSON;
            case "application/xml", "text/xml" -> MediaTypes.APPLICATION_XML;
            case "application/csv", "text/csv" -> MediaTypes.APPLICATION_CSV;
            case "application/yaml", "text/yaml", "application/x-yaml", "text/x-yaml" -> MediaTypes.APPLICATION_YAML;
            case "text/plain" -> MediaTypes.TEXT_PLAIN;
            default -> MediaType.valueOf(mimeType.trim());
        };
    }

    private static long elapsedMs(long startNanos) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNanos);
    }
}
