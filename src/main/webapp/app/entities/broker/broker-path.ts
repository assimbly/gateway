import { of } from 'rxjs';

import { EditorPathPart } from 'app/shared/editor';

/** The lists of the Broker's endpoints, by the endpoint type a link names. */
export const ENDPOINT_LISTS = new Map<string, EditorPathPart>([
  ['queue', { label: 'Queues', link: '/queue' }],
  ['topic', { label: 'Topics', link: '/topic' }],
]);

/** Broker in a path, with a menu of its Queues and Topics; `current` marks the list the path goes on to or the page is. */
export function brokerPart(current?: string): EditorPathPart {
  return {
    label: 'Broker',
    link: '/broker',
    children: {
      label: 'Queues and Topics',
      read: () => of(Array.from(ENDPOINT_LISTS, ([type, list]) => ({ ...list, current: type === current }))),
    },
  };
}
