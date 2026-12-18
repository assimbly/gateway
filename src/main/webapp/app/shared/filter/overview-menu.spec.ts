import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';

import OverviewMenu from './overview-menu';

describe('OverviewMenu', () => {
  const account = signal<{ authorities: string[] } | null>(null);

  function open(inputs: Record<string, unknown> = {}): ComponentFixture<OverviewMenu> {
    account.set({ authorities: ['ROLE_USER'] });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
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
});
