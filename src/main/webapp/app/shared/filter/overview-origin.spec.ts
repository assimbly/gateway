import { overviewAt, overviewInState, overviewPart } from './overview-origin';

describe('Overview origin', () => {
  it('knows the six overviews by their url, also with query params or a fragment', () => {
    expect(overviewAt('/integrations')).toBe('integrations');
    expect(overviewAt('/flow?page=2')).toBe('flows');
    expect(overviewAt('/steps#top')).toBe('steps');
    expect(overviewAt('/rest-apis')).toBe('apis');
    expect(overviewAt('/mappers')).toBe('mappers');
    expect(overviewAt('/scripts')).toBe('scripts');
  });

  it('knows no overview on the pages below or beside them', () => {
    expect(overviewAt('/flow/message-sender')).toBeUndefined();
    expect(overviewAt('/integrations/3')).toBeUndefined();
    expect(overviewAt('/environment-variables')).toBeUndefined();
    expect(overviewAt('/connection')).toBeUndefined();
    expect(overviewAt('/')).toBeUndefined();
  });

  it('reads only an overview the Menu can pass from the navigation state', () => {
    expect(overviewInState({ overview: 'mappers', navigationId: 4 })).toBe('mappers');
    expect(overviewInState({ overview: 'admin' })).toBeUndefined();
    expect(overviewInState({ overview: 'toString' })).toBeUndefined();
    expect(overviewInState({ overview: { label: 'Elsewhere', link: 'https://example.org' } })).toBeUndefined();
    expect(overviewInState({ navigationId: 4 })).toBeUndefined();
    expect(overviewInState(null)).toBeUndefined();
    expect(overviewInState(undefined)).toBeUndefined();
  });

  it('leads up to the overview the state names, else to Flows', () => {
    expect(overviewPart({ overview: 'integrations' })).toEqual({ label: 'Integrations', link: '/integrations' });
    expect(overviewPart({ overview: 'apis' })).toEqual({ label: 'APIs', link: '/rest-apis' });
    expect(overviewPart({ overview: 'scripts' })).toEqual({ label: 'Scripts', link: '/scripts' });
    expect(overviewPart({ overview: '/admin' })).toEqual({ label: 'Flows', link: '/flow' });
    expect(overviewPart(null)).toEqual({ label: 'Flows', link: '/flow' });
  });
});
