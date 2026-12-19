import { Component, input, output, signal } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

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

/** A heading with the cards under it. */
interface FlowTypeGroup {
  id: string;
  heading: string;
  choices: readonly FlowTypeChoice[];
}

const FLOW_TYPE_GROUPS: readonly FlowTypeGroup[] = [
  {
    id: 'generic',
    heading: 'Flow',
    choices: [
      {
        title: 'Visual',
        level: 'No code · recommended',
        audience: 'Connect Steps on a canvas. For anyone who knows the systems they integrate.',
        icon: 'sitemap',
        link: '/flow/editor',
        editor: 'flow',
      },
    ],
  },
  {
    id: 'specialized',
    heading: 'Specialized',
    choices: [
      {
        title: 'API',
        level: 'Design',
        audience: 'Design an OpenAPI contract-first REST API.',
        icon: 'plug',
        link: '/rest-apis/new',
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
        title: 'Script',
        level: 'Code',
        audience: 'A Source, a code Step that runs a Script, and a Sink. For when a few lines of code are quicker.',
        icon: 'file-alt',
        link: '/flow/editor',
        editor: 'flow',
        template: 'script',
      },
      {
        title: 'Camel route',
        level: 'Low code',
        audience: 'A hand-written Apache Camel route, always a Standalone Flow. For Camel engineers.',
        icon: 'code',
        link: '/flow/editor',
        editor: 'route',
      },
    ],
  },
];

let nextId = 0;

/**
 * The Flow types as cards that open the editor for a new Flow, Visual apart as the normal way, and the Example Flows a
 * Visual Flow can start from. It first takes an optional name for the new Flow. The new Flow is a Standalone Flow: a Flow
 * for a process is added on its Integration's canvas, where it gets its Channel.
 */
@Component({
  selector: 'jhi-flow-type-choices',
  templateUrl: './flow-type-choices.component.html',
  styleUrl: './flow-type-choices.component.scss',
  imports: [RouterLink, FontAwesomeModule],
})
export class FlowTypeChoicesComponent {
  /** Where the editor of the new Flow leads back to; none for the Flows list. */
  readonly returnTo = input<string>();
  readonly chosen = output<void>();
  readonly groups = FLOW_TYPE_GROUPS;
  readonly examples = FLOW_TEMPLATES;
  protected readonly headingId = `new-flow-types-${nextId}`;
  protected readonly nameId = `new-flow-name-${nextId++}`;
  protected readonly name = signal('');

  /** The `name` query parameter the new Flow or API starts with; none while the field is blank. */
  protected nameQuery(): Params {
    return { name: this.name().trim() || undefined };
  }

  /** The query parameters of a link to the editor; an absent one is left out of the link. */
  protected editorQuery(editor: string, template?: string): Params {
    return { mode: 'edit', editor, template, ...this.nameQuery(), returnTo: this.returnTo() };
  }

  protected onNameInput(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }
}
