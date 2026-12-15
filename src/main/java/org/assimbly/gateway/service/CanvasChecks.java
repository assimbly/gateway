package org.assimbly.gateway.service;

import java.util.List;
import java.util.Objects;
import org.assimbly.gateway.service.api.ApiRuleException;

/** What holds for every list and every position in a request that changes an Integration's canvas. */
public final class CanvasChecks {

    private CanvasChecks() {}

    /** The list, or an empty one when the request leaves it out. Refused when one of its entries is null. */
    public static <T> List<T> orEmpty(List<T> list) {
        if (list == null) {
            return List.of();
        }
        if (list.stream().anyMatch(Objects::isNull)) {
            throw new ApiRuleException("A list in the request has an empty (null) entry.");
        }
        return list;
    }

    /** Refuses NaN and infinity, which JSON can carry as text or as 1e999. A coordinate that is left out passes. */
    public static void checkCoordinates(String what, Double x, Double y) {
        if ((x != null && !Double.isFinite(x)) || (y != null && !Double.isFinite(y))) {
            throw new ApiRuleException(what + " needs finite numbers for its x and y.");
        }
    }
}
