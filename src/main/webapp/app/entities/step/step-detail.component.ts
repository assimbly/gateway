import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { Params, Router, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { flowEditorQuery } from 'app/entities/flow/flow-path';
import { FlowService } from 'app/entities/flow/flow.service';
import { categoryTitle, labelsOf } from 'app/shared/camel/catalogue';
import { Components } from 'app/shared/camel/component-type';
import { OptionHeading, OptionSchema, groupOptions } from 'app/shared/camel/endpoint';
import { EditorPath, EditorPathPart } from 'app/shared/editor';
import { DocsUrlService, EmptyState } from 'app/shared/empty-state';
import { CatalogStepType, STEP_TYPE_LABELS, catalogTiles, documentationLinks, optionsRoles, routerBranches } from './step-catalog';
import { StepService } from './step.service';
import { IStepUse, holdsOption, looksSecret, optionKeyCounts, optionValueCounts, optionsOf, stepTypeLabel } from './step-uses';

interface ComponentSchema {
  component?: { syntax?: string };
  properties?: Record<string, Omit<OptionSchema, 'name'>>;
}

const CATALOG_PATH: EditorPathPart[] = [{ label: 'Steps', link: '/steps' }];
const HEADINGS: OptionHeading[] = ['Common', 'Advanced', 'Security'];
const MASK = '••••';

/** Steps → one Component or Router kind: what it is, and its Options as a knowledge base. */
@Component({
  selector: 'jhi-step-detail',
  templateUrl: './step-detail.component.html',
  styleUrl: './step-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EditorPath, EmptyState, RouterLink, NgTemplateOutlet],
})
export class StepDetailComponent {
  /** The Component's or Router kind's id, from the address. */
  readonly component = input<string>();
  /** The Step type whose Options are shown, from the `role` query parameter; none is the first the Component has. */
  readonly role = input<string>();
  /** `used` shows the Used in tab; none is Options. */
  readonly tab = input<string>();
  /** The Option key and value Used in narrows the Steps to, from the address so that a search can be sent on. */
  readonly option = input<string>();
  readonly value = input<string>();

  readonly path = CATALOG_PATH;
  readonly stepTypeLabels = STEP_TYPE_LABELS;
  readonly categoryTitle = categoryTitle;
  readonly labelsOf = labelsOf;
  readonly stepTypeLabel = stepTypeLabel;

  private readonly router = inject(Router);
  private readonly flowService = inject(FlowService);
  private readonly components = inject(Components);
  private readonly docsUrl = inject(DocsUrlService);
  private readonly stepService = inject(StepService);
  private readonly accountService = inject(AccountService);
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

  /** Asked when the page opens, whatever the tab, so that the tab can say how many there are. */
  readonly uses = rxResource({
    params: () => this.tile()?.name,
    stream: ({ params }) => this.stepService.uses(params),
  });
  /** The Flow editor is for an Admin, so only an Admin gets links into it. */
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));
  readonly usedTab = computed(() => this.tab() === 'used');
  /** What is typed, kept apart from the address so that a keystroke is never undone by a navigation still on its way. */
  readonly optionKey = linkedSignal(() => this.option() ?? '');
  readonly optionValue = linkedSignal(() => (this.isSecret((this.option() ?? '').trim()) ? '' : (this.value() ?? '')));

  readonly allUses = computed(() => (this.uses.hasValue() ? this.uses.value() : []));
  readonly shownUses = computed(() => {
    const key = this.optionKey().trim();
    // A secret's value is never matched: the list would confirm a guess.
    const value = this.isSecret(key) ? undefined : this.optionValue();
    return key ? this.allUses().filter(use => holdsOption(use, key, value)) : this.allUses();
  });
  readonly keySuggestions = computed(() => optionKeyCounts(this.allUses()));
  readonly valueSuggestions = computed(() => {
    const key = this.optionKey().trim();
    return key && !this.isSecret(key) ? optionValueCounts(this.allUses(), key) : [];
  });
  readonly defaultNote = computed(() => {
    const property = this.schemaProperty(this.optionKey().trim());
    const value = property ? this.defaultOf(property) : '';
    const note = 'Only Steps that set this Option are listed. A Step that leaves it at its default is not.';
    return value ? `${note} (default: ${value})` : note;
  });

  constructor() {
    this.docsUrl.load();
  }

  chooseTab(used: boolean): void {
    void this.router.navigate([], { queryParams: { tab: used ? 'used' : null }, queryParamsHandling: 'merge' });
  }

  /** Clearing the key clears its value too: a value means nothing without its key. A secret key takes no value. */
  filterBy(key: string, value: string): void {
    const kept = key && !this.isSecret(key.trim()) ? value : '';
    this.optionKey.set(key);
    this.optionValue.set(kept);
    void this.router.navigate([], {
      queryParams: { option: key || null, value: kept || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** The schema says which Options are secret; for a key it doesn't describe, or before it loads, the name decides. */
  isSecret(key: string): boolean {
    const property = this.schemaProperty(key);
    return property ? !!property.secret : looksSecret(key);
  }

  valueOf(use: IStepUse): string {
    const key = this.optionKey().trim();
    return this.isSecret(key) ? MASK : (optionsOf(use).get(key) ?? '');
  }

  inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  stepsText(count: number): string {
    return `${count} ${count === 1 ? 'Step' : 'Steps'}`;
  }

  flowQuery(use: IStepUse): Params {
    return flowEditorQuery({ id: use.flowId });
  }

  /** The Step editor is the Flow editor with the Step named (docs/specs/steps.md, slice 6). */
  stepQuery(use: IStepUse): Params {
    return { ...this.flowQuery(use), step: use.id };
  }

  private schemaProperty(key: string): Omit<OptionSchema, 'name'> | undefined {
    const properties = this.schema.hasValue() ? (this.schema.value().properties ?? {}) : {};
    return Object.hasOwn(properties, key) ? properties[key] : undefined;
  }

  chooseRole(id: CatalogStepType): void {
    const role = id === this.roles().at(0)?.id ? null : id;
    void this.router.navigate([], { queryParams: { role }, queryParamsHandling: 'merge' });
  }

  defaultOf(option: Pick<OptionSchema, 'defaultValue'>): string {
    const value = option.defaultValue;
    return value === undefined || value === null ? '' : `${value}`;
  }
}
