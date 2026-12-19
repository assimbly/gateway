import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import { EditorPathPart } from './editor-path';
import PathMenu from './path-menu';

describe('Path menu', () => {
  let fixture: ComponentFixture<PathMenu>;
  let read: jest.Mock<Observable<EditorPathPart[]>>;

  const toggle = (): HTMLButtonElement => fixture.nativeElement.querySelector('[data-cy="path-menu"]');
  const menu = (): HTMLElement => document.querySelector('[data-cy="path-menu-items"]')!;
  const click = (): void => {
    toggle().click();
    fixture.detectChanges();
  };
  /** The items as their text, where they lead and whether they are the page the user is on. */
  const items = (): (string | null)[][] =>
    Array.from<HTMLAnchorElement>(menu().querySelectorAll('a')).map(item => [
      item.textContent!.trim(),
      item.getAttribute('href'),
      item.getAttribute('aria-current'),
    ]);

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PathMenu], providers: [provideRouter([])] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(PathMenu);
    read = jest.fn(() =>
      of([
        { label: 'default', link: ['/integrations', 1] },
        { label: 'Order process', link: ['/integrations', 3], queryParams: { view: 'test' }, current: true },
      ]),
    );
    fixture.componentRef.setInput('children', { label: 'Integrations', read });
    fixture.detectChanges();
  });

  it('is a button that names its menu, and reads nothing before it opens', () => {
    expect(toggle().getAttribute('type')).toBe('button');
    expect(toggle().getAttribute('aria-label')).toBe('Integrations');
    expect(toggle().getAttribute('aria-haspopup')).toBe('true');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(read).not.toHaveBeenCalled();
  });

  it('lists what is under the part when it opens, the page the user is on marked', () => {
    click();

    expect(read).toHaveBeenCalledTimes(1);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(items()).toEqual([
      ['default', '/integrations/1', null],
      ['Order process', '/integrations/3?view=test', 'page'],
    ]);
    expect(menu().querySelector('a[aria-current="page"]')!.classList).toContain('active');
    expect(menu().querySelector('a')!.title).toBe('default');
  });

  it('reads again each time it opens, and has no links while closed', () => {
    click();
    click();
    expect(fixture.nativeElement.querySelectorAll('a').length).toBe(0);

    click();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('says it is loading until the list arrives', () => {
    const answer = new Subject<EditorPathPart[]>();
    read.mockReturnValue(answer);
    click();
    expect(menu().textContent!.trim()).toBe('Loading…');

    answer.next([{ label: 'Orders', link: ['/flow/editor', 7] }]);
    fixture.detectChanges();
    expect(items()).toEqual([['Orders', '/flow/editor/7', null]]);
  });

  it('says when there is nothing under the part', () => {
    read.mockReturnValue(of([]));
    click();

    expect(menu().textContent!.trim()).toBe('Nothing here yet');
  });

  it('says when the list could not be read', () => {
    read.mockReturnValue(throwError(() => new Error('offline')));
    click();

    expect(menu().textContent!.trim()).toBe('Could not be read');
  });
});
