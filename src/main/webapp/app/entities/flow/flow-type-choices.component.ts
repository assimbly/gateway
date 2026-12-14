import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { IIntegration } from 'app/shared/model/integration.model';

import { FLOW_TEMPLATES } from './templates/flow-templates';

/**
 * What a card opens: the editor for a new Flow of a type (the `editor` query parameter), started from a `template`
 * when it has one, or the API designer.
 */
interface FlowTypeChoice {
  title: string;
  level: string;
  audience: string;
  icon: IconProp;
  link: string;
  editor?: 'flow' | 'script' | 'route';
  template?: string;
}

const FLOW_TYPES: readonly FlowTypeChoice[] = [
  {
    title: 'Visual',
    level: 'No code · recommended',
    audience: 'Connect Steps on a canvas. For anyone who knows the systems they integrate.',
    icon: 'sitemap',
    link: '/flow/editor',
    editor: 'flow',
  },
  {
    title: 'Mapper',
    level: 'No code',
    audience: 'Translate a message from one format to another: a Source, a Mapper Step and a Sink.',
    icon: 'wand-magic-sparkles',
    link: '/flow/editor',
    editor: 'flow',
    template: 'mapper',
  },
  {
    title: 'Camel route',
    level: 'Low code',
    audience: 'A hand-written Apache Camel route. For Camel engineers.',
    icon: 'code',
    link: '/flow/editor',
    editor: 'route',
  },
  {
    title: 'Script',
    level: 'Code',
    audience: 'A Source, a script and an error handler. For when a few lines of code are quicker.',
    icon: 'file-alt',
    link: '/flow/editor',
    editor: 'script',
  },
  {
    title: 'API',
    level: 'Design',
    audience: 'Design an OpenAPI contract-first REST API.',
    icon: 'plug',
    link: '/rest-apis/new',
  },
];

let nextId = 0;

/**
 * The Flow types as cards that open the editor for a new Flow, and the Example Flows a Visual Flow can start from.
 * It first takes an optional name for the new Flow and, with more than one Integration, asks which one it belongs to.
 */
@Component({
  selector: 'jhi-flow-type-choices',
  templateUrl: './flow-type-choices.component.html',
  styleUrl: './flow-type-choices.component.scss',
  imports: [RouterLink, FontAwesomeModule],
})
export class FlowTypeChoicesComponent {
  readonly integrations = input<IIntegration[]>([]);
  /** The Integration to preselect, such as the one the Flows list is filtered on. */
  readonly integrationId = input<number>();
  /** Where the editor of the new Flow leads back to, such as the Integration canvas it was added from; none for the Flows list. */
  readonly returnTo = input<string>();
  readonly chosen = output<void>();
  readonly flowTypes = FLOW_TYPES;
  readonly examples = FLOW_TEMPLATES;
  protected readonly selectId = `new-flow-integration-${nextId}`;
  protected readonly nameId = `new-flow-name-${nextId++}`;
  protected readonly name = signal('');

  protected readonly showIntegrations = computed(() => this.integrations().length > 1);
  protected readonly integrationOptions = computed(() =>
    [...this.integrations()].sort((a, b) => (a.name ?? '').toLocaleLowerCase().localeCompare((b.name ?? '').toLocaleLowerCase())),
  );
  // Without a preselection a new Flow goes to the first Integration, the oldest, where new Flows have always gone.
  protected readonly chosenIntegration = linkedSignal(
    () => (this.integrations().find(integration => integration.id === this.integrationId()) ?? this.integrations()[0])?.id,
  );
  /** The `integration` query parameter of the editor links; none while there is only one Integration to go to. */
  protected readonly integrationParam = computed(() => (this.showIntegrations() ? this.chosenIntegration() : undefined));

  /** The `name` query parameter the new Flow or API starts with; none while the field is blank. */
  protected nameQuery(): Params {
    return { name: this.name().trim() || undefined };
  }

  /** The query parameters of a link to the editor; an absent one is left out of the link. */
  protected editorQuery(editor: string, template?: string): Params {
    return { mode: 'edit', editor, template, ...this.nameQuery(), integration: this.integrationParam(), returnTo: this.returnTo() };
  }

  protected onNameInput(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected onIntegrationChange(event: Event): void {
    this.chosenIntegration.set(Number((event.target as HTMLSelectElement).value));
  }
}
