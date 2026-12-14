package org.assimbly.gateway.domain.enumeration;

/**
 * Which way messages go on the line between a System and a Flow on an Integration's canvas.
 */
public enum LineDirection {
    /** The System sends to the Flow. */
    TO_FLOW,
    /** The Flow sends to the System. */
    FROM_FLOW,
}
