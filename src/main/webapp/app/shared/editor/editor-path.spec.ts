import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import EditorPath from './editor-path';

describe('Editor path', () => {
  let fixture: ComponentFixture<EditorPath>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [EditorPath], providers: [provideRouter([])] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(EditorPath);
  });

  it('leads a level up by each part, in order, each with its full name as a tooltip', () => {
    fixture.componentRef.setInput('parts', [
      { label: 'Integrations', link: '/integrations' },
      { label: 'Order process', link: ['/integrations', 3], queryParams: { view: 'test', tab: 'stats' } },
      { label: 'Orders', link: ['/flow/editor', 7], queryParams: { mode: 'edit', editor: 'flow', id: 7 } },
    ]);
    fixture.detectChanges();

    const nav: HTMLElement = fixture.nativeElement.querySelector('nav');
    const links = Array.from<HTMLAnchorElement>(nav.querySelectorAll('li.breadcrumb-item > a'));
    expect(nav.getAttribute('aria-label')).toBe('Breadcrumb');
    expect(links.map(link => [link.textContent!.trim(), link.getAttribute('href'), link.title])).toEqual([
      ['Integrations', '/integrations', 'Integrations'],
      ['Order process', '/integrations/3?view=test&tab=stats', 'Order process'],
      ['Orders', '/flow/editor/7?mode=edit&editor=flow&id=7', 'Orders'],
    ]);
  });

  it('has a menu after each part that says what is under it, read when it opens', () => {
    const read = jest.fn(() => of([{ label: 'Orders', link: ['/flow/editor', 7] }]));
    fixture.componentRef.setInput('parts', [
      { label: 'Integrations', link: '/integrations' },
      { label: 'Order process', link: ['/integrations', 3], children: { label: 'Flows of Order process', read } },
    ]);
    fixture.detectChanges();

    const items = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('li.breadcrumb-item'));
    expect(items.map(item => item.querySelector('[data-cy="path-menu"]')?.getAttribute('aria-label') ?? null)).toEqual([
      null,
      'Flows of Order process',
    ]);
    expect(read).not.toHaveBeenCalled();

    items[1].querySelector<HTMLButtonElement>('[data-cy="path-menu"]')!.click();
    fixture.detectChanges();

    expect(read).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-cy="path-menu-items"] a')!.getAttribute('href')).toBe('/flow/editor/7');
  });

  it('shows nothing without parts', () => {
    fixture.componentRef.setInput('parts', []);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
  });
});
