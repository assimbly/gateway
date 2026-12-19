import { IApiHandler } from 'app/entities/api/api.model';
import { FlowGraph, PathRules, isDraft, loadFlowGraph, opensOnCanvas, stepsToSave } from 'app/entities/flow/designer/flow-graph';
import { FlowRole, IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement, LineDirection } from 'app/shared/model/integration.model';
import { IStep, StepType } from 'app/shared/model/step.model';
import { NodePosition } from './integration-graph';

/** A Step of a changed Flow under the key its Links name it by; mirrors `KeyedStepDTO`. */
export interface KeyedStep {
  key: string;
  /** Updated when it has an id, created in the Flow when not. */
  step: IStep;
}

/** A Link between two Steps of a changed Flow, by their keys; mirrors `KeyedLinkDTO`. */
export interface KeyedLink {
  from: string;
  to: string;
  transport: string;
  rule?: string;
  language?: string;
  expression?: string;
  pattern?: string;
}

/** A Flow the Integration canvas changed, as `PUT /api/integrations/{id}/canvas` takes it; mirrors `ChangedFlowDTO`. */
export interface ChangedFlow {
  id: number;
  /** A Draft can't run, so the server switches its auto-start off. */
  draft: boolean;
  /** Every Step of the Flow's picture; the error handler Step is not one of them, so the server leaves it alone. */
  steps: KeyedStep[];
  deletedStepIds: number[];
  /** They replace every Link of the Steps above. */
  links: KeyedLink[];
}

/**
 * What Save sends for the Flows the canvas changed (story 30): each Flow of `edited` that is not the same object as
 * the Flow with its id in `saved`, as the edits of integration-edit.ts return them. Steps the edits added have a
 * temporary negative id, which is left out so the server creates them. `pathRules` tell a Draft as the canvas does.
 */
export function changedFlowsToSave(
  saved: IFlow[],
  edited: IFlow[],
  handlers: Record<number, IApiHandler>,
  pathRules: PathRules,
): ChangedFlow[] {
  return edited
    .map(flow => ({ flow, before: saved.find(other => other.id === flow.id) }))
    .filter(({ flow, before }) => flow !== before)
    .map(({ flow, before }) => changedFlow(flow, before, loadFlowGraph(flow, handlers[flow.id!]), pathRules));
}

function changedFlow(flow: IFlow, before: IFlow | undefined, graph: FlowGraph, pathRules: PathRules): ChangedFlow {
  const kept = new Set((flow.steps ?? []).map(step => step.id));
  return {
    id: flow.id!,
    // As the Integration canvas marks a Draft.
    draft: opensOnCanvas(flow.editorType) && isDraft(graph, pathRules),
    steps: stepsToSave(graph, flow.id!).map(({ key, step }) => ({ key, step: isTemporary(step.id) ? { ...step, id: undefined } : step })),
    deletedStepIds: (before?.steps ?? [])
      .filter(step => step.stepType !== StepType.ERROR && !isTemporary(step.id) && !kept.has(step.id))
      .map(step => step.id!),
    links: graph.links.map(({ from, to, transport, rule, language, expression, pattern }) => ({
      from,
      to,
      transport,
      rule,
      language,
      expression,
      pattern,
    })),
  };
}

/** A Flow's role as `PUT /api/integrations/{id}/canvas` takes it; mirrors `FlowRoleDTO`. */
export interface RoleToSave {
  id: number;
  type: FlowRole;
}

/** What Save sends for the roles chosen on the canvas: only those that differ from the role the Flow was read or saved with. */
export function rolesToSave(saved: IFlow[], chosen: Map<number, FlowRole>): RoleToSave[] {
  return [...chosen].filter(([id, type]) => saved.find(flow => flow.id === id)?.type !== type).map(([id, type]) => ({ id, type }));
}

/** A System on the canvas as `PUT /api/integrations/{id}/canvas` takes it; mirrors `ExternalSystemPlacementDTO`. */
export interface PlacementToSave {
  /** Unset for a System placed since the last save. */
  id?: number;
  systemId: number;
  x: number;
  y: number;
  lines: { flowId: number; direction: LineDirection }[];
}

/**
 * Whether Systems were placed on the canvas, moved or taken off it, or lines drawn, reversed or deleted, since the last
 * save. A new name or description is stored at once, Gateway-wide, so it doesn't count.
 */
export function systemsChanged(saved: ISystemPlacement[], edited: ISystemPlacement[]): boolean {
  return (
    saved.length !== edited.length ||
    edited.some(placement => {
      const before = saved.find(other => other.systemId === placement.systemId);
      return !before || before.id !== placement.id || before.x !== placement.x || before.y !== placement.y || !sameLines(before, placement);
    })
  );
}

/** Save sends a line by its Flow and direction only, so a line deleted and drawn again, or reversed twice, is the same. */
function sameLines(saved: ISystemPlacement, edited: ISystemPlacement): boolean {
  const keys = (placement: ISystemPlacement): Set<string> => new Set(placement.lines.map(line => `${line.flowId} ${line.direction}`));
  const before = keys(saved);
  const after = keys(edited);
  return before.size === after.size && [...after].every(key => before.has(key));
}

/**
 * What Save sends for the Systems. Unset while none was placed, moved or taken off and no line changed, so the server
 * leaves them alone.
 * Otherwise every System on the canvas where `shown` puts it, with its lines as they are: the server makes the canvas
 * exactly that, so a System left out is taken off.
 */
export function systemsToSave(
  saved: ISystemPlacement[],
  edited: ISystemPlacement[],
  shown: Map<number, NodePosition>,
): PlacementToSave[] | undefined {
  if (!systemsChanged(saved, edited)) {
    return undefined;
  }
  return edited.map(({ id, systemId, lines }) => ({
    id,
    systemId,
    ...shown.get(systemId)!,
    lines: lines.map(({ flowId, direction }) => ({ flowId, direction })),
  }));
}

function isTemporary(id: number | undefined): boolean {
  return id !== undefined && id < 0;
}
