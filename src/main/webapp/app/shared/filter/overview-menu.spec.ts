import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterLink, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';

import OverviewMenu from './overview-menu';

@Component({ template: '' })
class Blank {}

describe('OverviewMenu', () => {
  const account = signal<{ authorities: string[] } | null>(null);

  function configure(): void {
    account.set({ authorities: ['ROLE_USER'] });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  }

  function open(inputs: Record<string, unknown> = {}): ComponentFixture<OverviewMenu> {
    configure();
    const fixture = TestBed.createComponent(OverviewMenu);
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
    return fixture;
  }

  const asAdmin = (fixture: ComponentFixture<OverviewMenu>): void => {
    account.set({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
    fixture.detectChanges();
  };

  const items = (fixture: ComponentFixture<OverviewMenu>): string[][] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.btn-fx-dropdown-item')).map(item => [
      item.textContent!.trim(),
      item.getAttribute('href') ?? '',
    ]);

  it('opens the central Variables and Connections pages, and Send only for admins, to the message sender by default', () => {
    const fixture = open();
    expect(fixture.nativeElement.querySelector('[aria-label="Menu"]').textContent.trim()).toBe('Menu');
    expect(items(fixture)).toEqual([
      ['Variables', '/environment-variables'],
      ['Connections', '/connection'],
      ['Import', ''],
    ]);

    asAdmin(fixture);
    expect(items(fixture)[3]).toEqual(['Send', '/flow/message-sender']);
  });

  it('opens the given Import and Send pages', () => {
    const fixture = open({ importLink: '/rest-apis/import', sendLink: '/rest-apis/send' });
    asAdmin(fixture);

    expect(items(fixture).slice(2)).toEqual([
      ['Import', '/rest-apis/import'],
      ['Send', '/rest-apis/send'],
    ]);
  });

  it('asks the page to import when it has no Import page', () => {
    const fixture = open();
    const importClick = jest.fn();
    fixture.componentInstance.importClick.subscribe(importClick);

    fixture.nativeElement.querySelectorAll('.btn-fx-dropdown-item')[2].click();

    expect(importClick).toHaveBeenCalled();
  });

  it('offers Import to admins only when the page asks for that', () => {
    const fixture = open({ importAdminOnly: true });
    expect(items(fixture).map(([label]) => label)).toEqual(['Variables', 'Connections']);
    expect(fixture.nativeElement.querySelector('.dropdown-divider')).toBeNull();

    asAdmin(fixture);
    expect(items(fixture).map(([label]) => label)).toEqual(['Variables', 'Connections', 'Import', 'Send']);
  });

  it('leaves Import out on a page with nothing to import', () => {
    const fixture = open({ withImport: false });
    expect(items(fixture).map(([label]) => label)).toEqual(['Variables', 'Connections']);
    expect(fixture.nativeElement.querySelector('.dropdown-divider')).toBeNull();

    asAdmin(fixture);
    expect(items(fixture).map(([label]) => label)).toEqual(['Variables', 'Connections', 'Send']);
    expect(fixture.nativeElement.querySelector('.dropdown-divider')).not.toBeNull();
  });

  describe('the overview it passes to Variables and Connections', () => {
    /** The Menu on the page at the url, reached with the navigation state given. */
    async function openOn(url: string, state?: Record<string, unknown>): Promise<ComponentFixture<OverviewMenu>> {
      configure();
      await TestBed.inject(Router).navigateByUrl(url, { state });
      const fixture = TestBed.createComponent(OverviewMenu);
      fixture.detectChanges();
      return fixture;
    }

    /** The state on the Variables and on the Connections link. */
    const passed = (fixture: ComponentFixture<OverviewMenu>): unknown[] =>
      fixture.debugElement
        .queryAll(By.directive(RouterLink))
        .slice(0, 2)
        .map(link => link.injector.get(RouterLink).state);

    it.each([
      ['/integrations', 'integrations'],
      ['/flow?page=2', 'flows'],
      ['/steps', 'steps'],
      ['/rest-apis', 'apis'],
      ['/mappers', 'mappers'],
      ['/scripts', 'scripts'],
    ])('passes the overview it is on, %s', async (url, overview) => {
      const fixture = await openOn(url);

      expect(passed(fixture)).toEqual([{ overview }, { overview }]);
    });

    it('passes on, from Variables, the overview that page was opened from', async () => {
      const fixture = await openOn('/environment-variables', { overview: 'mappers' });

      expect(passed(fixture)).toEqual([{ overview: 'mappers' }, { overview: 'mappers' }]);
    });

    it('passes on, from Connections, the overview that page was opened from', async () => {
      const fixture = await openOn('/connection', { overview: 'apis' });

      expect(passed(fixture)).toEqual([{ overview: 'apis' }, { overview: 'apis' }]);
    });

    it('passes no overview when its page was not opened from one', async () => {
      const fixture = await openOn('/flow/message-sender');

      expect(passed(fixture)).toEqual([{ overview: undefined }, { overview: undefined }]);
    });

    it('passes no overview when the state names none of them', async () => {
      const fixture = await openOn('/connection', { overview: 'admin' });

      expect(passed(fixture)).toEqual([{ overview: undefined }, { overview: undefined }]);
    });

    it('opens Variables with the overview in the navigation state', async () => {
      const fixture = await openOn('/scripts');

      fixture.nativeElement.querySelector('a[href="/environment-variables"]').click();
      await fixture.whenStable();

      expect(TestBed.inject(Router).url).toBe('/environment-variables');
      expect(TestBed.inject(Location).getState()).toEqual(expect.objectContaining({ overview: 'scripts' }));
    });
  });
});
