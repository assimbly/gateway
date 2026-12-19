import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { FlowService } from 'app/entities/flow/flow.service';
import { categoryTitle, labelsOf } from 'app/shared/camel/catalogue';
import { Components } from 'app/shared/camel/component-type';
import { OptionHeading, OptionSchema, groupOptions } from 'app/shared/camel/endpoint';
import { EditorPath, EditorPathPart } from 'app/shared/editor';
import { DocsUrlService, EmptyState } from 'app/shared/empty-state';
import { CatalogStepType, STEP_TYPE_LABELS, catalogTiles, documentationLinks, optionsRoles, routerBranches } from './step-catalog';

interface ComponentSchema {
  component?: { syntax?: string };
  properties?: Record<string, Omit<OptionSchema, 'name'>>;
}

const CATALOG_PATH: EditorPathPart[] = [{ label: 'Steps', link: '/steps' }];
const HEADINGS: OptionHeading[] = ['Common', 'Advanced', 'Security'];

/** Steps → one Component or Router kind: what it is, and its Options as a knowledge base. */
@Component({
  selector: 'jhi-step-detail',
  templateUrl: './step-detail.component.html',
  styleUrl: './step-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EditorPath, EmptyState, RouterLink],
})
export class StepDetailComponent {
  /** The Component's or Router kind's id, from the address. */
  readonly component = input<string>();
  /** The Step type whose Options are shown, from the `role` query parameter; none is the first the Component has. */
  readonly role = input<string>();

  readonly path = CATALOG_PATH;
  readonly stepTypeLabels = STEP_TYPE_LABELS;
  readonly categoryTitle = categoryTitle;
  readonly labelsOf = labelsOf;

  private readonly router = inject(Router);
  private readonly flowService = inject(FlowService);
  private readonly components = inject(Components);
  private readonly docsUrl = inject(DocsUrlService);
  private readonly tiles = catalogTiles(this.components.types);
  private readonly camelUrl = toSignal(
    this.flowService.getCamelDocUrl().pipe(
      map(response => (response.body ?? '').trim()),
      catchError(() => of('')),
    ),
    { initialValue: '' },
  );

  /** Looked up in the Catalog's own list, so a page exists for every tile and for nothing else. */
  readonly tile = computed(() => this.tiles.find(tile => tile.name === this.component()));
  readonly isRouter = computed(() => !!this.tile()?.stepTypes.includes('router'));
  readonly missingText = computed(() => `There is no Component or Router named "${this.component() ?? ''}".`);
  readonly links = computed(() => {
    const tile = this.tile();
    return tile ? documentationLinks(tile.name, this.components, { camel: this.camelUrl(), wiki: this.docsUrl.url() }) : {};
  });
  readonly branches = computed(() => (this.isRouter() ? routerBranches(this.tile()!.name) : undefined));

  readonly roles = computed(() => {
    const tile = this.tile();
    return tile ? optionsRoles(tile) : [];
  });
  readonly activeRole = computed(() => this.roles().find(role => role.id === this.role()) ?? this.roles().at(0));

  readonly schema = rxResource({
    params: () => {
      const tile = this.tile();
      const role = this.activeRole();
      return tile && role ? { name: tile.name, type: role.id } : undefined;
    },
    stream: ({ params }) =>
      this.flowService
        .getComponentOptions(this.components.getCamelComponentType(params.name), params.type)
        .pipe(map(response => (response.body ?? {}) as ComponentSchema)),
  });

  /** The path syntax and the Options under their headings: the path parts first, then Common, Advanced and Security. */
  readonly options = computed(() => {
    if (!this.schema.hasValue()) {
      return undefined;
    }
    const schema = this.schema.value();
    const properties: OptionSchema[] = Object.entries(schema.properties ?? {})
      // A name the runtime doesn't know is answered with one nameless placeholder property.
      .filter(([name]) => name !== '')
      .map(([name, property]) => ({ name, ...property }));
    const grouped = groupOptions(properties, this.activeRole()?.endpointRole ?? 'producer');
    // A Router has no path: its Branches are its Links.
    const pathParts = this.isRouter() ? [] : properties.filter(property => property.kind === 'path');
    const sections = [
      { heading: 'Path', options: pathParts },
      ...HEADINGS.map(heading => ({ heading, options: grouped.filter(option => option.heading === heading) })),
    ].filter(section => section.options.length > 0);
    const catalogueSyntax = this.components.types.find(type => type.name === this.tile()?.name)?.syntax;
    return { syntax: this.isRouter() ? undefined : (schema.component?.syntax ?? catalogueSyntax), sections };
  });

  /** Routers show Options only once there are some: a kind without a template of its own has none. */
  readonly showOptions = computed(() => !this.isRouter() || !!this.options()?.sections.length);

  constructor() {
    this.docsUrl.load();
  }

  chooseRole(id: CatalogStepType): void {
    const role = id === this.roles().at(0)?.id ? null : id;
    void this.router.navigate([], { queryParams: { role }, queryParamsHandling: 'merge' });
  }

  defaultOf(option: OptionSchema): string {
    const value = option.defaultValue;
    return value === undefined || value === null ? '' : `${value}`;
  }
}
