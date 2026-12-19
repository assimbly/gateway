import { IFlow } from 'app/shared/model/flow.model';
import { IRoute } from 'app/shared/model/route.model';
import { StepType } from 'app/shared/model/step.model';
import type { ChannelKind } from './integration-graph';

/**
 * A hand-over a Camel route makes or takes: the kind, and the Flow id or, for a Topic, the topic path (`topic:<name>`),
 * as the Integration graph reads a Visual Step's.
 */
export interface RouteHandOver {
  kind: ChannelKind;
  target: string;
  /** The route waits for the answer: its Endpoint has `exchangePattern=InOut`. */
  reply: boolean;
  /** The Route Step whose Route holds the Endpoint. */
  stepId: number;
  /** The Endpoint as the route has it: the element's name, such as `to` or `camel:from`, and its uri. */
  element: string;
  uri: string;
}

/** What a Camel route Flow receives from Flows and sends to them, read from the XML of its Routes. */
export interface RouteRead {
  /** Unset when no `<from>` takes messages from Flows. */
  receives?: RouteHandOver;
  /** Every hand-over in the order of the Route Steps and, in each Route, of the document. */
  sends: RouteHandOver[];
}

/** The elements of the Camel XML DSL that send to an Endpoint by its uri. */
const SENDING = ['to', 'toD', 'wireTap'];
const TOPIC = 'topic:';
const QUEUE = 'queue:';

/** The XML of each Route by id, as `GET /api/routes` returns them. */
export function xmlByRoute(routes: IRoute[]): Map<number, string> {
  return new Map(routes.flatMap(route => (route.id != null && route.content ? [[route.id, String(route.content)] as const] : [])));
}

/**
 * Reads where a Camel route Flow receives from and sends to; `routes` holds the XML of each Route by id. A route
 * interoperates with Visual Flows only through the runtime's own hand-overs, so only those count: `sync:` and `async:`
 * to a Flow id, and `activemq:` to the queue named after a Flow or to a Topic. A `<from>` receives from Flows when it
 * names this Flow's own id or a Topic; Routes that can't be read, or aren't given, read as nothing.
 */
export function readRouteFlow(flow: IFlow, routes: Map<number, string>): RouteRead {
  const read: RouteRead = { sends: [] };
  for (const step of (flow.steps ?? []).filter(s => s.stepType === StepType.ROUTE && s.id !== undefined)) {
    const xml = step.routeId != null ? routes.get(step.routeId) : undefined;
    for (const element of xml ? elementsOf(xml) : []) {
      const uri = element.getAttribute('uri') ?? '';
      // A dynamic uri names its Endpoint only when the message passes.
      const handOver = element.localName === 'toD' && uri.includes('${') ? undefined : handOverOf(uri);
      if (!handOver) {
        continue;
      }
      const found = { ...handOver, stepId: step.id!, element: element.tagName, uri };
      if (element.localName === 'from') {
        const own = handOver.kind === 'Topic' || handOver.target === String(flow.id);
        read.receives ??= own ? found : undefined;
      } else {
        read.sends.push(found);
      }
    }
  }
  return read;
}

/**
 * The uri a route hands messages over with, to Flow `flowId` or, for a Topic, to the Topic `topic`, in the shortest
 * form the runtime takes; a route that receives uses its own Flow id.
 */
export function handOverUri(kind: ChannelKind, flowId: number, topic?: string): string {
  switch (kind) {
    case 'Sync':
      return `sync:${flowId}`;
    case 'Async':
      return `async:${flowId}?size=10000`;
    case 'Queue':
      return `activemq:${flowId}`;
    case 'Topic':
      return `activemq:${TOPIC}${topic}`;
  }
}

/** An Endpoint as XML in a route, such as `<to uri="sync:12"/>`; an `&` in the uri is written `&amp;`, as in the route. */
export function endpointElement(element: string, uri: string): string {
  const escaped = uri.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return `<${element} uri="${escaped}"/>`;
}

/**
 * The `<from>` and sending elements inside a `<route>`, in document order, whatever namespace the XML uses; none when
 * it isn't XML. A `<routeConfiguration>` holds what every route does on an error and the like, not where one sends to.
 */
function elementsOf(xml: string): Element[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    return [];
  }
  return Array.from(doc.getElementsByTagName('*')).filter(
    element => (element.localName === 'from' || SENDING.includes(element.localName)) && insideRoute(element),
  );
}

function insideRoute(element: Element): boolean {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.localName === 'route') {
      return true;
    }
  }
  return false;
}

/** The hand-over an Endpoint uri makes, in the `scheme:path` or `scheme://path` form; undefined for any other Endpoint. */
function handOverOf(uri: string): Pick<RouteHandOver, 'kind' | 'target' | 'reply'> | undefined {
  const trimmed = uri.trim();
  const colon = trimmed.indexOf(':');
  const scheme = trimmed.slice(0, Math.max(colon, 0)).toLowerCase();
  const rest = trimmed.slice(colon + 1).replace(/^\/\//, '');
  const query = rest.indexOf('?');
  const path = (query < 0 ? rest : rest.slice(0, query)).trim();
  const reply = (query < 0 ? '' : rest.slice(query + 1)).split('&').some(option => option.trim() === 'exchangePattern=InOut');
  const target = (kind: ChannelKind, name: string): Pick<RouteHandOver, 'kind' | 'target' | 'reply'> | undefined =>
    name ? { kind, target: name, reply } : undefined;
  if (scheme === 'sync') {
    return target('Sync', path);
  }
  if (scheme === 'async') {
    return target('Async', path);
  }
  if (scheme !== 'activemq') {
    return undefined;
  }
  if (path.startsWith(TOPIC)) {
    const name = path.slice(TOPIC.length).trim();
    return name ? { kind: 'Topic', target: TOPIC + name, reply } : undefined;
  }
  const queue = path.startsWith(QUEUE) ? path.slice(QUEUE.length).trim() : path;
  // Any other prefix, such as temp-queue:, names no Flow's queue.
  return queue.includes(':') ? undefined : target('Queue', queue);
}
