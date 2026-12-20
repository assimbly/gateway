import { HandOverSink, receiverSource } from 'app/entities/integration/integration-edit';
import { KeyedLink, KeyedStep } from 'app/entities/integration/integration-save';
import { EditorType, FlowRole } from 'app/shared/model/flow.model';

import { DesignLink, DesignStep, newFlowGraph, stepsToSave } from '../designer/flow-graph';
import { MAPPER_FLOW, STARTER_FLOW, STARTER_SOURCE } from './starter-flow';

/** The editor types a Flow added on an Integration's canvas can have; Script, Camel route and API Flows open their editor. */
export type CanvasEditorType = Extract<EditorType, 'visual' | 'mapper'>;

/** How an Action or Sink Flow takes messages in from the Flows that send to it: the Channel kind it receives. */
export type ReceivingChannel =
  | { kind: 'Sync' }
  | { kind: 'Async' }
  /** A queue Source on the Broker of this Connection, listening on the queue named after its Flow. */
  | { kind: 'Queue'; connectionId: number }
  /** An activemq Source on the Broker of this Connection, listening on the Topic of this name. */
  | { kind: 'Topic'; connectionId: number; topic: string };

/** A Flow added on an Integration's canvas, as `POST /api/integrations/{id}/flows` takes it; mirrors `NewFlowDTO`. */
export interface NewFlow {
  name: string;
  editorType: CanvasEditorType;
  /** The Flow's role. */
  type: FlowRole;
  x?: number;
  y?: number;
  steps: KeyedStep[];
  links: KeyedLink[];
}

/** What a Flow added on the canvas is: its name, role and editor type, how it receives, and where it stands. */
export interface RoleFlowChoice {
  name: string;
  role: FlowRole;
  editorType?: CanvasEditorType;
  /** For an Action or Sink Flow; Sync when left out. A Source Flow takes messages in from outside, never from a Flow. */
  receiving?: ReceivingChannel;
  position?: { x: number; y: number };
}

const SOURCE_KEY = 'role-source';
const MAPPER_STEP = MAPPER_FLOW.steps.find(step => step.componentType === 'mapper')!;
const STARTER_SINK = STARTER_FLOW.steps.find(step => step.kind === 'SINK')!;

/**
 * The Flow to create for a role, with the Steps that fit it. A Source Flow starts with the starter Source and an open
 * end, so it is a Draft until a Channel or Sink follows. An Action Flow and a Sink Flow receive by the Source of their
 * Channel kind and end in the starter Sink, so an Action runs as created: it logs its result until a Flow is added
 * after it, whose hand-over then takes the place of that Sink. A Mapper Flow has a Mapper Step right after its Source.
 */
export function roleFlow({ name, role, editorType = 'visual', receiving = { kind: 'Sync' }, position }: RoleFlowChoice): NewFlow {
  const source: DesignStep = { key: SOURCE_KEY, kind: 'SOURCE', ...(role === 'source' ? STARTER_SOURCE : receivingSource(receiving)) };
  const steps: DesignStep[] = [
    source,
    ...(editorType === 'mapper' ? [{ ...MAPPER_STEP }] : []),
    ...(role === 'source' ? [] : [{ ...STARTER_SINK }]),
  ];
  const links: DesignLink[] = steps.slice(1).map((step, i) => ({ from: steps[i].key, to: step.key, transport: 'sync' }));
  const graph = newFlowGraph(steps, links);
  return {
    name,
    editorType,
    type: role,
    ...position,
    // The server creates every Step in the new Flow, whatever Flow id they name
    steps: stepsToSave(graph, 0).map(({ key, step }) => ({ key, step: { ...step, flowId: undefined } })),
    links: graph.links.map(({ from, to, transport }) => ({ from, to, transport })),
  };
}

function receivingSource(receiving: ReceivingChannel): HandOverSink {
  switch (receiving.kind) {
    case 'Queue':
      return receiverSource('Queue', receiving.connectionId);
    case 'Topic':
      return receiverSource('Topic', receiving.connectionId, receiving.topic);
    default:
      return receiverSource(receiving.kind, undefined);
  }
}

const ROLE_NAMES: Record<FlowRole, string> = { source: 'Source', action: 'Action', sink: 'Sink' };

/**
 * The name a new Flow of the role gets: `<Integration> <Role> <n>`, such as Order Source 1, with n the first number from 1
 * no Flow has yet, in any case. Without an Integration name, as for the default Integration, it is Source 1.
 */
export function newFlowName(role: FlowRole, taken: (string | null | undefined)[], integrationName?: string | null): string {
  const used = new Set(taken.map(name => name?.trim().toLowerCase()).filter(name => !!name));
  const prefix = integrationName?.trim() ? `${integrationName.trim()} ` : '';
  const base = `${prefix}${ROLE_NAMES[role]}`;
  let n = 1;
  while (used.has(`${base} ${n}`.toLowerCase())) {
    n++;
  }
  return `${base} ${n}`;
}
