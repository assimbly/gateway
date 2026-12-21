import { ISystem, ISystemPlacement, LineDirection } from 'app/shared/model/integration.model';
import { SystemLine } from './integration-graph';

/** What drawing or reversing a line to a System comes to: the placements with the change, or why not. */
export type SystemLineEditResult = { outcome: 'done'; placements: ISystemPlacement[] } | { outcome: 'refused'; reason: string };

/**
 * Adds a line between a System on the canvas and a Flow. A line only documents who sends to whom, so nothing is checked
 * against the Flow's Steps; the same line twice would only be drawn on top of itself, so that is refused.
 */
export function drawSystemLine(placements: ISystemPlacement[], line: SystemLine, flowName: string): SystemLineEditResult {
  const already = alreadyLined(placements, line, flowName);
  if (already) {
    return { outcome: 'refused', reason: already };
  }
  return {
    outcome: 'done',
    placements: withLines(placements, line.systemId, lines => [...lines, { flowId: line.flowId, direction: line.direction }]),
  };
}

/**
 * Turns a line around, unless the line the other way is there already: a System and a Flow have at most one each way.
 * A line that enriches already goes both ways, so it has no other way round.
 */
export function reverseSystemLine(placements: ISystemPlacement[], line: SystemLine, flowName: string): SystemLineEditResult {
  if (line.direction === 'ENRICH') {
    return { outcome: 'refused', reason: 'A line that enriches goes both ways.' };
  }
  const direction: LineDirection = line.direction === 'TO_FLOW' ? 'FROM_FLOW' : 'TO_FLOW';
  const already = alreadyLined(placements, { ...line, direction }, flowName);
  if (already) {
    return { outcome: 'refused', reason: already };
  }
  const reversed = withLines(placements, line.systemId, lines =>
    lines.map(other => (isLine(other, line) ? { flowId: line.flowId, direction } : other)),
  );
  return { outcome: 'done', placements: reversed };
}

export function deleteSystemLine(placements: ISystemPlacement[], line: SystemLine): ISystemPlacement[] {
  return withLines(placements, line.systemId, lines => lines.filter(other => !isLine(other, line)));
}

/**
 * The placement of a System put on the canvas. One taken off since the last save comes back as it was saved, with its id
 * and its lines to the Flows still drawn, so placing it again undoes taking it off. Any other starts without lines and
 * without a place, until the layout gives it one.
 */
export function systemToPlace(system: ISystem, saved: ISystemPlacement | undefined, drawnFlowIds: Set<number>): ISystemPlacement {
  const { name, description, url } = system;
  if (!saved) {
    return { systemId: system.id!, name, description, url, lines: [] };
  }
  return { ...saved, name, description, url, lines: saved.lines.filter(line => drawnFlowIds.has(line.flowId)) };
}

function alreadyLined(placements: ISystemPlacement[], line: SystemLine, flowName: string): string | undefined {
  const placement = placements.find(other => other.systemId === line.systemId);
  if (!placement?.lines.some(other => isLine(other, line))) {
    return undefined;
  }
  switch (line.direction) {
    case 'TO_FLOW':
      return `${placement.name} already sends to ${flowName}.`;
    case 'FROM_FLOW':
      return `${flowName} already sends to ${placement.name}.`;
    case 'ENRICH':
      return `${placement.name} already enriches ${flowName}.`;
  }
}

function isLine(saved: { flowId: number; direction: LineDirection }, line: SystemLine): boolean {
  return saved.flowId === line.flowId && saved.direction === line.direction;
}

function withLines(
  placements: ISystemPlacement[],
  systemId: number,
  change: (lines: ISystemPlacement['lines']) => ISystemPlacement['lines'],
): ISystemPlacement[] {
  return placements.map(placement => (placement.systemId === systemId ? { ...placement, lines: change(placement.lines) } : placement));
}
