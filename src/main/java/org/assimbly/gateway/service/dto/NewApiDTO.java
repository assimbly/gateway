package org.assimbly.gateway.service.dto;

/**
 * An API added on an Integration's canvas (docs/specs/integrations.md). It is created with one Operation, POST /, whose
 * Handler Flow stands on the canvas as a Source.
 *
 * @param name     the API's name, which no other API has, and its Handler Flow's, which no other Flow has
 * @param basePath the API's base path, starting with /, which no other API has
 * @param x        where the Handler Flow stands on the canvas, horizontally; give both x and y, or neither
 * @param y        where the Handler Flow stands on the canvas, vertically
 */
public record NewApiDTO(String name, String basePath, Double x, Double y) {}
