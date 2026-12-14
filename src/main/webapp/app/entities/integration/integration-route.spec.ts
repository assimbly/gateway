import { IFlow } from 'app/shared/model/flow.model';
import { IStep } from 'app/shared/model/step.model';

import { RouteHandOver, RouteRead, endpointElement, handOverUri, readRouteFlow } from './integration-route';

const routeStep = (id: number, routeId: number): IStep => ({ id, stepType: 'ROUTE', routeId }) as IStep;

/** Camel route Flow 7 with a Route Step per XML: Step 70 holds Route 1, Step 71 Route 2, and so on. */
const read = (...xml: string[]): RouteRead => {
  const flow: IFlow = { id: 7, name: 'Order route', editorType: 'route', steps: xml.map((_, i) => routeStep(70 + i, i + 1)) };
  return readRouteFlow(flow, new Map(xml.map((content, i) => [i + 1, content])));
};
const route = (from: string, ...to: string[]): string =>
  `<routes><route><from uri="${from}"/>${to.map(uri => `<to uri="${uri}"/>`).join('')}</route></routes>`;

/** A hand-over as the reader gives it, by the element in Route Step 70 unless said otherwise. */
const handOver = (
  kind: RouteHandOver['kind'],
  target: string,
  uri: string,
  element = 'to',
  extra: Partial<RouteHandOver> = {},
): RouteHandOver => ({ kind, target, reply: false, stepId: 70, element, uri, ...extra });

describe('Camel route reader', () => {
  it('reads what a route receives on each kind of hand-over that names its own Flow', () => {
    expect([
      read(route('sync:7')).receives,
      read(route('async:7?concurrentConsumers=2')).receives,
      read(route('activemq:7')).receives,
      read(route('activemq:queue:7')).receives,
      read(route('activemq:topic:orders')).receives,
    ]).toEqual([
      handOver('Sync', '7', 'sync:7', 'from'),
      handOver('Async', '7', 'async:7?concurrentConsumers=2', 'from'),
      handOver('Queue', '7', 'activemq:7', 'from'),
      handOver('Queue', '7', 'activemq:queue:7', 'from'),
      handOver('Topic', 'topic:orders', 'activemq:topic:orders', 'from'),
    ]);
  });

  it('reads every hand-over a route sends, by to, toD and wireTap, in document order', () => {
    const xml = `<route>
      <from uri="timer:tick"/>
      <to uri="sync:5502"/>
      <wireTap uri="async:5503?size=10"/>
      <toD uri="activemq:queue:5504"/>
      <to uri="activemq:5505"/>
      <to uri="activemq:topic:orders"/>
    </route>`;

    expect(read(xml)).toEqual({
      receives: undefined,
      sends: [
        handOver('Sync', '5502', 'sync:5502'),
        handOver('Async', '5503', 'async:5503?size=10', 'wireTap'),
        handOver('Queue', '5504', 'activemq:queue:5504', 'toD'),
        handOver('Queue', '5505', 'activemq:5505'),
        handOver('Topic', 'topic:orders', 'activemq:topic:orders'),
      ],
    });
  });

  it('reads the scheme://path form', () => {
    expect(read(route('activemq://topic:orders', 'sync://5502', 'activemq://queue:5504'))).toEqual({
      receives: handOver('Topic', 'topic:orders', 'activemq://topic:orders', 'from'),
      sends: [handOver('Sync', '5502', 'sync://5502'), handOver('Queue', '5504', 'activemq://queue:5504')],
    });
  });

  it('marks a hand-over with exchangePattern=InOut as waiting for the answer, also after an escaped &', () => {
    expect(read(route('timer:tick', 'sync:5502?timeout=5000&amp;exchangePattern=InOut', 'sync:5503?exchangePattern=InOnly')).sends).toEqual(
      [
        handOver('Sync', '5502', 'sync:5502?timeout=5000&exchangePattern=InOut', 'to', { reply: true }),
        handOver('Sync', '5503', 'sync:5503?exchangePattern=InOnly'),
      ],
    );
  });

  it('reads routes in the Camel namespace, wrapped in a camelContext, keeping the prefix of each element', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <camel:camelContext xmlns:camel="http://camel.apache.org/schema/spring">
        <camel:route><camel:from uri="sync:7"/><camel:to uri="async:5502"/></camel:route>
      </camel:camelContext>`;

    expect(read(xml)).toEqual({
      receives: handOver('Sync', '7', 'sync:7', 'camel:from'),
      sends: [handOver('Async', '5502', 'async:5502', 'camel:to')],
    });
  });

  it('reads only what is inside a route, not what a routeConfiguration does for every route', () => {
    const xml = `<camel>
      <routeConfiguration id="errors">
        <onException><exception>java.lang.Exception</exception><to uri="sync:5509"/></onException>
      </routeConfiguration>
      <route><from uri="sync:7"/><onException><exception>java.io.IOException</exception><to uri="async:5508"/></onException><to uri="sync:5502"/></route>
    </camel>`;

    expect(read(xml)).toEqual({
      receives: handOver('Sync', '7', 'sync:7', 'from'),
      sends: [handOver('Async', '5508', 'async:5508'), handOver('Sync', '5502', 'sync:5502')],
    });
  });

  it('receives nothing from Flows on a from that names another Flow or an Endpoint that is no hand-over', () => {
    expect([
      read(route('sync:8')).receives,
      read(route('activemq:queue:orders')).receives,
      read(route('direct:7')).receives,
      read(route('seda:7')).receives,
      read(route('jms:queue:7')).receives,
    ]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('sends nothing to Flows by Endpoints that are no hand-over, nor by a toD whose uri is made per message', () => {
    const xml = `<route>
      <from uri="timer:tick"/>
      <to uri="direct:5502"/>
      <to uri="seda:5502"/>
      <to uri="jms:queue:5502"/>
      <to uri="sjms:5502"/>
      <to uri="activemq:temp-queue:5502"/>
      <to uri="log:sync:5502"/>
      <toD uri="sync:\${header.target}"/>
    </route>`;

    expect(read(xml).sends).toEqual([]);
  });

  it('reads nothing from XML it cannot parse, nor from a Route it was not given', () => {
    const flow: IFlow = { id: 7, editorType: 'route', steps: [routeStep(70, 1), routeStep(71, 9)] };

    expect(read('<route><from uri="sync:7"><to uri="sync:5502"/></route>')).toEqual({ receives: undefined, sends: [] });
    expect(read('<route><from uri="sync:7"/><to uri="sync:5502&exchangePattern=InOut"/></route>')).toEqual({
      receives: undefined,
      sends: [],
    });
    expect(readRouteFlow(flow, new Map())).toEqual({ receives: undefined, sends: [] });
  });

  it('takes the first from that receives from Flows over several routes, and the sends of each Route Step', () => {
    const first = `<routes><route><from uri="file:in"/><to uri="sync:5502"/></route><route><from uri="async:7"/></route></routes>`;
    const second = `<route><from uri="sync:7"/><to uri="activemq:5503"/></route>`;

    expect(read(first, second)).toEqual({
      receives: handOver('Async', '7', 'async:7', 'from'),
      sends: [handOver('Sync', '5502', 'sync:5502'), handOver('Queue', '5503', 'activemq:5503', 'to', { stepId: 71 })],
    });
  });
});

describe('Endpoints for a Camel route', () => {
  it('hands over in the shortest form the runtime takes, to a Flow by its id or to a Topic by its name', () => {
    expect([handOverUri('Sync', 12), handOverUri('Async', 12), handOverUri('Queue', 12), handOverUri('Topic', 12, 'orders')]).toEqual([
      'sync:12',
      'async:12?size=10000',
      'activemq:12',
      'activemq:topic:orders',
    ]);
  });

  it('writes an Endpoint as XML, with what the uri holds escaped as in the route', () => {
    expect(endpointElement('to', 'async:12?size=10000')).toBe('<to uri="async:12?size=10000"/>');
    expect(endpointElement('camel:to', 'sync:12?timeout=5000&exchangePattern=InOut')).toBe(
      '<camel:to uri="sync:12?timeout=5000&amp;exchangePattern=InOut"/>',
    );
  });
});
