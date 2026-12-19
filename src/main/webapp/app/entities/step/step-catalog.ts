import { CatalogueEntry, labelsOf } from 'app/shared/camel/catalogue';
import { ROUTER_KINDS, routerKindDescription, routerKindTitle } from 'app/entities/flow/designer/flow-graph';

export type CatalogStepType = 'source' | 'action' | 'router' | 'sink';

/** The parts of a catalogue component that say which Step types it can be. */
export interface CatalogComponent extends CatalogueEntry {
  kind?: string;
  supportLevel?: string;
  deprecated?: boolean;
}

/** One tile of the Catalog: a Component or a Router kind, with the Step types it can be. */
export interface CatalogTile extends CatalogueEntry {
  stepTypes: CatalogStepType[];
  supportLevel?: string;
  deprecated?: boolean;
}

/**
 * The Step types a Component can be, by the rule the Flow editor builds the step picker's lists with (its
 * setComponents): a Source when it can receive, a Sink when it can send, and an Action when it can send or is an
 * Action of its own. The strict `=== false` matters: a component that doesn't say is offered as neither.
 */
export function componentStepTypes(component: CatalogComponent): CatalogStepType[] {
  const types: CatalogStepType[] = [];
  if (component.producerOnly === false) {
    types.push('source');
  }
  if (component.kind === 'action' || component.consumerOnly === false) {
    types.push('action');
  }
  if (component.consumerOnly === false) {
    types.push('sink');
  }
  return types;
}

/**
 * A tile for every Component a Step can use and for every Router kind, by title. An id that is a Router kind is only a
 * Router, as in the step picker, even when the catalogue has a component of that name.
 */
export function catalogTiles(components: CatalogComponent[]): CatalogTile[] {
  const tiles: CatalogTile[] = components
    .filter(component => !ROUTER_KINDS.includes(component.name))
    .map(component => ({
      name: component.name,
      title: component.title,
      description: component.description,
      // A few catalogue components name a label twice, such as `cloud,cloud`.
      label: [...new Set(labelsOf(component))].join(','),
      supportLevel: component.supportLevel,
      deprecated: component.deprecated,
      stepTypes: componentStepTypes(component),
    }))
    .filter(tile => tile.stepTypes.length > 0);
  const routers: CatalogTile[] = ROUTER_KINDS.map(name => ({
    name,
    title: routerKindTitle(name),
    description: routerKindDescription(name),
    stepTypes: ['router'],
  }));
  return [...tiles, ...routers].sort((a, b) => (a.title ?? a.name).localeCompare(b.title ?? b.name));
}
