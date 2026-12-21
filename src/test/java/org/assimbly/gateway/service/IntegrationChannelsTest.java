package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.service.IntegrationChannels.ChannelFlow;
import org.assimbly.gateway.service.IntegrationChannels.ChannelStep;
import org.assimbly.gateway.service.IntegrationChannels.HandOver;
import org.junit.jupiter.api.Test;

/** Reading a hand-over from a Step as the canvas reads it (integration-graph.ts), and the loose and unfed Flows of an Integration. */
class IntegrationChannelsTest {

    @Test
    void aCallFlowHandsOverByItsTransportOrByItsComponent() {
        assertThat(handOver("flowlink", null, "targetFlowId=12")).contains(new HandOver(false, "12"));
        assertThat(handOver("flowlink-async", null, "targetFlowId= 12 ")).contains(new HandOver(false, "12"));
        assertThat(handOver("flowlink", null, "transport=async&targetFlowId=12")).isPresent();
        assertThat(handOver("FlowLink", null, "transport=&targetFlowId=12"))
            .as("an empty transport is the default")
            .isPresent();
        assertThat(handOver("flowlink", null, "transport=direct&targetFlowId=12"))
            .as("an unknown transport")
            .isEmpty();
        assertThat(handOver("flowlink", null, "transport=sync"))
            .as("no target")
            .isEmpty();
        assertThat(handOver("flowlink", null, "targetFlowId="))
            .as("an empty target")
            .isEmpty();
        assertThat(handOver("flowlink", null, "targetQueueId=12"))
            .as("a queue's target")
            .isEmpty();
    }

    @Test
    void anImportedStepMayKeepItsComponentInItsUri() {
        assertThat(handOver(null, "flowlink:orders", "targetFlowId=12")).contains(new HandOver(false, "12"));
        assertThat(handOver("", "Flowlink-Async:orders", "targetFlowId=12")).contains(new HandOver(false, "12"));
        assertThat(handOver("", "activemq:topic:orders ", null))
            .as("the path is after the first colon")
            .contains(new HandOver(true, "topic:orders"));
    }

    @Test
    void aQueueHandsOverByItsTargetQueueIdAndATopicByItsPath() {
        assertThat(handOver("queue", null, "targetQueueId=7")).contains(new HandOver(false, "7"));
        assertThat(handOver("queue-async", null, "size=10&targetQueueId=7")).contains(new HandOver(false, "7"));
        assertThat(handOver("queue", null, "targetFlowId=7")).isEmpty();
        assertThat(handOver("activemq", " topic:orders ", null)).contains(new HandOver(true, "topic:orders"));
        assertThat(handOver("activemq", "queue:orders", null))
            .as("a queue of the broker")
            .isEmpty();
        assertThat(handOver("log", null, "targetFlowId=12")).isEmpty();
    }

    @Test
    void onlyAnActionOrSinkHandsOver() {
        for (StepType type : List.of(StepType.SOURCE, StepType.ROUTER, StepType.ERROR, StepType.ROUTE)) {
            assertThat(IntegrationChannels.handOverOf(new ChannelStep(type, "flowlink", null, "targetFlowId=12")))
                .as(type.name())
                .isEmpty();
        }
        assertThat(IntegrationChannels.handOverOf(new ChannelStep(StepType.ACTION, "flowlink", null, "targetFlowId=12"))).isPresent();
        assertThat(handOver("flowlink", null, "targetFlowId=12"))
            .as("a Sink")
            .isPresent();
    }

    @Test
    void aTopicReachesTheOtherFlowsWhoseSourceListensOnItsPath() {
        ChannelFlow sender = flow(1L, null, source("activemq", "topic:orders"), sink("activemq", "topic:orders", null));
        ChannelFlow listener = flow(2L, null, source("activemq", "topic:orders"));
        ChannelFlow other = flow(3L, null, source("activemq", "topic:invoices"));
        ChannelFlow queue = flow(4L, null, source("activemq", "queue:orders"));

        assertThat(IntegrationChannels.receiversOf(sender, List.of(sender, listener, other, queue))).containsExactly(2L);
    }

    @Test
    void theLargestGroupIsTheWholeAndOnATieTheGroupOfTheLowestId() {
        ChannelFlow a = flow(1L, null);
        ChannelFlow b = flow(2L, null, callFlow(1L));
        ChannelFlow c = flow(3L, null);
        ChannelFlow d = flow(4L, null, callFlow(3L));
        ChannelFlow e = flow(5L, null);

        assertThat(IntegrationChannels.looseFlows(List.of(e, d, c, b, a))).containsExactly(c, d, e);
        assertThat(IntegrationChannels.looseFlows(List.of(a, b, c, d, flow(6L, null, callFlow(4L)))))
            .as("now larger")
            .extracting(ChannelFlow::id)
            .containsExactly(1L, 2L);
    }

    @Test
    void handlerFlowsOfOneApiAreJoinedAndACamelRouteFlowJoinsNothing() {
        ChannelFlow intake = flow(1L, 9L);
        ChannelFlow returns = flow(2L, 9L);
        ChannelFlow other = flow(3L, 8L);
        ChannelFlow route = new ChannelFlow(4L, "Route", true, null, null, List.of(callFlow(3L)));
        ChannelFlow callsTheRoute = flow(5L, null, callFlow(4L));

        assertThat(IntegrationChannels.looseFlows(List.of(intake, returns, other, route, callsTheRoute))).containsExactly(
            other,
            callsTheRoute
        );
        assertThat(IntegrationChannels.looseFlows(List.of(flow(1L, null, callFlow(99L)), route)))
            .as("one Flow, besides a route")
            .isEmpty();
        assertThat(IntegrationChannels.looseFlows(List.of())).isEmpty();
    }

    @Test
    void startOrderStartsReceiversBeforeSendersAndBreaksCycles() {
        ChannelFlow sender = flow(1L, null, callFlow(2L));
        ChannelFlow middle = flow(2L, null, callFlow(3L));
        ChannelFlow receiver = flow(3L, null);
        assertThat(IntegrationChannels.startOrder(List.of(sender, middle, receiver))).containsExactly(3L, 2L, 1L);

        // Cycle: 1 -> 2 -> 1
        ChannelFlow loopA = flow(1L, null, callFlow(2L));
        ChannelFlow loopB = flow(2L, null, callFlow(1L));
        assertThat(IntegrationChannels.startOrder(List.of(loopA, loopB))).containsExactly(2L, 1L);
    }

    @Test
    void routeStepsReadsSyncAsyncQueueAndTopicEndpoints() {
        String xml =
            "<route>" +
            "<from uri=\"activemq:topic:orders\"/>" +
            "<to uri=\"sync:2\"/>" +
            "<toD uri=\"async:3?size=100\"/>" +
            "<toD uri=\"sync:${header.target}\"/>" +
            "<wireTap uri=\"activemq:queue:4\"/>" +
            "</route>";
        List<ChannelStep> steps = IntegrationChannels.routeSteps(xml);

        ChannelFlow routeFlow = new ChannelFlow(1L, "Route", true, null, null, steps);
        ChannelFlow f2 = flow(2L, null);
        ChannelFlow f3 = flow(3L, null);
        ChannelFlow f4 = flow(4L, null);
        assertThat(IntegrationChannels.receiversOf(routeFlow, List.of(routeFlow, f2, f3, f4))).containsExactlyInAnyOrder(2L, 3L, 4L);
        assertThat(IntegrationChannels.startOrder(List.of(routeFlow, f2, f3, f4))).containsExactly(2L, 3L, 4L, 1L);
    }

    private static Optional<HandOver> handOver(String componentType, String uri, String options) {
        return IntegrationChannels.handOverOf(new ChannelStep(StepType.SINK, componentType, uri, options));
    }

    private static ChannelFlow flow(Long id, Long apiId, ChannelStep... steps) {
        return new ChannelFlow(id, "Flow " + id, false, apiId, null, List.of(steps));
    }

    private static ChannelStep source(String componentType, String uri) {
        return new ChannelStep(StepType.SOURCE, componentType, uri, null);
    }

    private static ChannelStep sink(String componentType, String uri, String options) {
        return new ChannelStep(StepType.SINK, componentType, uri, options);
    }

    private static ChannelStep callFlow(Long target) {
        return sink("flowlink", null, "targetFlowId=" + target);
    }
}
