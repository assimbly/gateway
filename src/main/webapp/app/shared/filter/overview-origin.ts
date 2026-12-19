import { EditorPathPart } from 'app/shared/editor';

/** The overviews with the Menu that opens Variables and Connections, by the key the Menu passes to those pages. */
const OVERVIEWS = {
  integrations: { label: 'Integrations', link: '/integrations' },
  flows: { label: 'Flows', link: '/flow' },
  steps: { label: 'Steps', link: '/steps' },
  apis: { label: 'APIs', link: '/rest-apis' },
  mappers: { label: 'Mappers', link: '/mappers' },
  scripts: { label: 'Scripts', link: '/scripts' },
} satisfies Record<string, EditorPathPart>;

export type OverviewOrigin = keyof typeof OVERVIEWS;

/** The overview a router url is on, such as `flows` for `/flow?page=2`; none on any other page. */
export function overviewAt(url: string): OverviewOrigin | undefined {
  const path = url.split('#')[0].split('?')[0];
  return (Object.keys(OVERVIEWS) as OverviewOrigin[]).find(key => OVERVIEWS[key].link === path);
}

/** The overview the navigation state names; anything that is not one of the overviews names none. */
export function overviewInState(state: unknown): OverviewOrigin | undefined {
  const key = (state as { overview?: unknown } | null | undefined)?.overview;
  return typeof key === 'string' && Object.hasOwn(OVERVIEWS, key) ? (key as OverviewOrigin) : undefined;
}

/** Where a page opened from the Menu leads up to: the overview the state names, else Flows. */
export function overviewPart(state: unknown): EditorPathPart {
  return { ...OVERVIEWS[overviewInState(state) ?? 'flows'] };
}
