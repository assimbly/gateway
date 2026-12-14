package org.assimbly.gateway.service.dto;

/**
 * A Link of a changed Flow, between two of its Steps by their keys.
 *
 * @param from       the key of the sending Step
 * @param to         the key of the receiving Step
 * @param transport  how the Link carries the message
 * @param rule       the name of a Router's Branch (DIL's {@code rule})
 * @param language   the language of the Condition
 * @param expression the Condition of a Router's Branch
 * @param pattern    the exchange pattern
 */
public record KeyedLinkDTO(String from, String to, String transport, String rule, String language, String expression, String pattern) {}
