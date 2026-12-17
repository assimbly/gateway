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
    void anActionOrSinkThatNoOtherFlowSendsToIsUnfed() {
        ChannelFlow source = withRole(1L, "source", callFlow(2L));
        ChannelFlow action = withRole(2L, "action", callFlow(3L));
        ChannelFlow sink = withRole(3L, "sink");

        assertThat(IntegrationChannels.unfedFlows(List.of(source, action, sink))).isEmpty();
        assertThat(IntegrationChannels.unfedFlows(List.of(sink, action)))
            .as("the Source deleted")
            .containsExactly(action);
        assertThat(IntegrationChannels.unfedFlows(List.of(withRole(2L, "action", callFlow(2L), callFlow(3L)), sink)))
            .as("an Action that only sends to itself")
            .extracting(ChannelFlow::id)
            .containsExactly(2L);
        assertThat(IntegrationChannels.unfedFlows(List.of(flow(2L, null, callFlow(3L)), sink)))
            .as("a Flow without a role")
            .isEmpty();
        assertThat(IntegrationChannels.unfedFlows(List.of(withRole(1L, "source"), withRole(2L, "other"))))
            .as("a Source and an unknown role")
            .isEmpty();
    }

    @Test
    void aCamelRouteFlowFeedsNothingAndIsLeftOut() {
        ChannelFlow route = new ChannelFlow(1L, "Route", true, null, "action", List.of(callFlow(3L)));
        ChannelFlow sink = withRole(2L, "sink");
        ChannelFlow action = withRole(3L, "action");

        assertThat(IntegrationChannels.unfedFlows(List.of(action, route, sink)))
            .as("in ascending id")
            .containsExactly(sink, action);
    }

    @Test
    void aTopicFeedsTheFlowsListeningOnIt() {
        ChannelFlow source = withRole(1L, "source", sink("activemq", "topic:orders", null));
        ChannelFlow listener = withRole(2L, "sink", source("activemq", "topic:orders"));

        assertThat(IntegrationChannels.unfedFlows(List.of(source, listener))).isEmpty();
    }

    private static Optional<HandOver> handOver(String componentType, String uri, String options) {
        return IntegrationChannels.handOverOf(new ChannelStep(StepType.SINK, componentType, uri, options));
    }

    private static ChannelFlow flow(Long id, Long apiId, ChannelStep... steps) {
        return new ChannelFlow(id, "Flow " + id, false, apiId, null, List.of(steps));
    }

    private static ChannelFlow withRole(Long id, String role, ChannelStep... steps) {
        return new ChannelFlow(id, "Flow " + id, false, null, role, List.of(steps));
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
