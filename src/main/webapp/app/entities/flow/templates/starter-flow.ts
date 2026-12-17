import { FlowTemplate } from './flow-templates';

/**
 * What every new Flow starts from: a once Source that sends one message when the Flow starts, so a new Flow runs as
 * created, does something visible with real data, and never keeps firing. Restarting the Flow sends it again.
 */
export const STARTER_SOURCE = { componentType: 'once', uri: 'hello', options: 'body=Hello world' } as const;

/** A new Visual Flow: the starter Source, logged with its body. Not an Example Flow, so it has no card. */
export const STARTER_FLOW: FlowTemplate = {
  id: 'starter',
  title: '',
  description: 'Logs Hello world once when the Flow starts.',
  steps: [
    { key: 'starter-source', kind: 'SOURCE', ...STARTER_SOURCE },
    { key: 'starter-sink', kind: 'SINK', componentType: 'log', uri: 'hello', options: 'showBody=true' },
  ],
  links: [{ from: 'starter-source', to: 'starter-sink', transport: 'sync' }],
};

/**
 * A new Mapper Flow: the starter's Source and Sink with a Mapper Step between them, as the designer adds one. Its mapping
 * is left for the user to choose, so it opens as a Draft that says so. Not an Example Flow either.
 */
export const MAPPER_FLOW: FlowTemplate = {
  id: 'mapper',
  // No title: the user names the new Flow, as any new Visual Flow.
  title: '',
  description: 'Translates the starter message with a mapping the user chooses, and logs the result.',
  steps: [STARTER_FLOW.steps[0], { key: 'mapper-step', kind: 'ACTION', componentType: 'mapper' }, STARTER_FLOW.steps[1]],
  links: [
    { from: 'starter-source', to: 'mapper-step', transport: 'sync' },
    { from: 'mapper-step', to: 'starter-sink', transport: 'sync' },
  ],
};

/**
 * A new Script Flow: the starter's Source and Sink with a Groovy code Step between them. Its Script is left for the user
 * to choose, so it opens as a Draft that says so. Not an Example Flow either.
 */
export const SCRIPT_FLOW: FlowTemplate = {
  id: 'script',
  title: '',
  description: 'Runs a Script the user chooses on the starter message, and logs the result.',
  steps: [STARTER_FLOW.steps[0], { key: 'script-step', kind: 'ACTION', componentType: 'groovy' }, STARTER_FLOW.steps[1]],
  links: [
    { from: 'starter-source', to: 'script-step', transport: 'sync' },
    { from: 'script-step', to: 'starter-sink', transport: 'sync' },
  ],
};

/** A new Camel route, the same starter in XML. One option only: the export escapes `&` in route content itself. */
export const STARTER_ROUTE = [
  '<route>',
  `  <from uri="${STARTER_SOURCE.componentType}:${STARTER_SOURCE.uri}?${STARTER_SOURCE.options}"/>`,
  '  <log message="${body}"/>',
  '</route>',
].join('\n');
