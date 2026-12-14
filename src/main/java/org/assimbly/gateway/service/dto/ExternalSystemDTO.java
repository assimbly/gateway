package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * A System: an outside application, such as SAP, defined once and placed on any Integration's canvas.
 *
 * @param id           its id; null for a new System
 * @param name         required and unique, whatever its case
 * @param description  optional, at most 2000 characters
 * @param integrations the Integrations whose canvas it is placed on, by name; read-only, ignored on create and update
 */
public record ExternalSystemDTO(Long id, String name, String description, List<PlacedOn> integrations) {
    /** A System as a create or update takes it. */
    public ExternalSystemDTO(Long id, String name, String description) {
        this(id, name, description, List.of());
    }

    /** An Integration a System is placed on. */
    public record PlacedOn(Long id, String name) {}
}
