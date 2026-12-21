import { CatalogueEntry, EndpointRole, labelsOf } from 'app/shared/camel/catalogue';
import { Components } from 'app/shared/camel/component-type';
import { ROUTER_KINDS, routerKindDescription, routerKindTitle, routerShape } from 'app/entities/flow/designer/flow-graph';

export type CatalogStepType = 'source' | 'action' | 'router' | 'sink';

export const STEP_TYPE_LABELS: Record<CatalogStepType, string> = { source: 'Source', action: 'Action', router: 'Router', sink: 'Sink' };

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

/**
 * A Component's pages in the Camel documentation and in the wiki, by the rule the Flow editor's setTypeLinks builds
 * them with: only for a name the catalogue has, so a Router kind it doesn't list gets none. A base address the Gateway
 * isn't configured with gives no link rather than a broken one.
 */
export function documentationLinks(
  name: string,
  components: Components,
  bases: { camel: string; wiki: string },
): { camel?: string; wiki?: string } {
  if (!components.types.some(type => type.name === name)) {
    return {};
  }
  return {
    camel: bases.camel ? `${bases.camel}/${components.getCamelComponentType(name)}-component.html` : undefined,
    wiki: bases.wiki ? `${bases.wiki}/component-${name}` : undefined,
  };
}

/** A Step type whose Options a Component's page shows: `id` is the `type` the schema is asked with. */
export interface OptionsRole {
  id: CatalogStepType;
  label: string;
  endpointRole: EndpointRole;
}

/**
 * The Step types whose Options differ, the first one shown by default. The runtime answers a Sink with the Options of
 * the Action (the same catalogue schema, or the Action's kamelet), so the two share one entry.
 */
export function optionsRoles(tile: CatalogTile): OptionsRole[] {
  if (tile.stepTypes.includes('router')) {
    return [{ id: 'router', label: 'Router', endpointRole: 'producer' }];
  }
  const roles: OptionsRole[] = [];
  if (tile.stepTypes.includes('source')) {
    roles.push({ id: 'source', label: 'Source', endpointRole: 'consumer' });
  }
  if (tile.stepTypes.includes('sink')) {
    roles.push({ id: 'sink', label: 'Action and Sink', endpointRole: 'producer' });
  } else if (tile.stepTypes.includes('action')) {
    roles.push({ id: 'action', label: 'Action', endpointRole: 'producer' });
  }
  return roles;
}

/** What a Router kind's Branches are, in the words of the glossary. */
export function routerBranches(kind: string): { shape: string; branches: string[] } {
  const shape = routerShape({ componentType: kind });
  if (shape.slots === 'fixed') {
    const named = `The ${shape.branch} Branch${shape.takesCondition ? ', which has a Condition' : ''}`;
    let fallback = `which carries on without waiting for the ${shape.branch} Branch`;
    if (shape.returnsToRouter) {
      fallback = `which carries on once the ${shape.branch} Branch is done`;
    } else if (shape.takesCondition) {
      fallback = "taken when the Condition doesn't hold";
    }
    return {
      shape: 'A Fixed-slot Router: its kind sets its Branches, one named Branch plus the Default branch.',
      branches: [named, `The Default branch, ${fallback}`],
    };
  }
  const added = `Any number of Branches you add${shape.takesCondition ? ', each with a Condition' : ''}`;
  return {
    shape: 'A List Router: any number of equal Branches that you add.',
    branches: shape.hasDefault ? [added, 'The Default branch, taken when no other Branch applies'] : [added],
  };
}
