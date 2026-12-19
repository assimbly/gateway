import { Location } from '@angular/common';
import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { of } from 'rxjs';

import { AccountService } from 'app/core/auth/account.service';
import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { DocsUrlService } from 'app/shared/empty-state/docs-url.service';
import { IConnection } from 'app/shared/model/connection.model';

import { ConnectionAllComponent } from './connection-all.component';
import { ConnectionDeleteDialogComponent } from './connection-delete-dialog.component';
import { ConnectionService } from './connection.service';

describe('Connections → Manage', () => {
  const database: IConnection = { id: 1, name: 'orders-db', type: 'database' };
  const broker: IConnection = { id: 2, name: 'events', type: 'activemq' };

  function open(
    connections: IConnection[],
    authorities = ['ROLE_USER', 'ROLE_ADMIN'],
    state?: unknown,
  ): ComponentFixture<ConnectionAllComponent> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ConnectionService,
          useValue: {
            query: () =>
              of(new HttpResponse({ body: connections, headers: new HttpHeaders({ 'X-Total-Count': String(connections.length) }) })),
          },
        },
        { provide: DocsUrlService, useValue: { url: () => '', load: jest.fn() } },
        {
          provide: AccountService,
          useValue: { account: signal({ authorities }), hasAnyAuthority: (role: string) => authorities.includes(role) },
        },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    // The navigation state the overview Menu passed when it opened the page.
    TestBed.inject(Location).replaceState('/connection', '', state);
    const fixture = TestBed.createComponent(ConnectionAllComponent);
    fixture.detectChanges();
    return fixture;
  }

  const names = (fixture: ComponentFixture<ConnectionAllComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody tr td:first-child')).map(cell => cell.textContent!.trim());

  /** The links of the path, then the page's title. */
  const path = (fixture: ComponentFixture<ConnectionAllComponent>): string[][] => [
    ...Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('.page-path [data-cy="editor-breadcrumb"] a')).map(link => [
      link.textContent!.trim(),
      link.getAttribute('href')!,
    ]),
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('h1')).map(title => title.textContent!.trim()),
  ];

  function filter(fixture: ComponentFixture<ConnectionAllComponent>, text: string): void {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchConnectionsId');
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('explains Connections and offers to add the first when there is none yet', () => {
    const fixture = open([]);

    expect(fixture.nativeElement.querySelector('jhi-empty-state').textContent).toContain('Add your first Connection');
    expect(fixture.nativeElement.querySelector('jhi-empty-state a[href="/connection/new"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('jhi-data-table')).toBeNull();
  });

  it('lists the Connections, each linked to its editor, and filters them by name or type', () => {
    const fixture = open([database, broker]);

    expect(names(fixture)).toEqual(['orders-db', 'events']);
    expect(fixture.nativeElement.querySelector('tbody a[href="/connection/1/edit"]').textContent.trim()).toBe('orders-db');

    filter(fixture, 'ORDERS');
    expect(names(fixture)).toEqual(['orders-db']);

    filter(fixture, 'activemq');
    expect(names(fixture)).toEqual(['events']);

    filter(fixture, 'nothing like it');
    expect(fixture.nativeElement.querySelector('#no-result').textContent.trim()).toBe('No Connections match this filter.');
  });

  it('shows a user who is not an admin the Connections without Add, edit links or row actions, as their pages are for admins', () => {
    const fixture = open([database], ['ROLE_USER']);

    expect(names(fixture)).toEqual(['orders-db']);
    expect(fixture.nativeElement.querySelector('a[href="/connection/new"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('tbody a')).toBeNull();
    expect(fixture.nativeElement.querySelector('jhi-row-actions')).toBeNull();
  });

  it('tells a user who is not an admin that there are no Connections yet, without offering to add one', () => {
    const fixture = open([], ['ROLE_USER']);

    expect(fixture.nativeElement.querySelector('jhi-empty-state').textContent).toContain('No Connections yet');
    expect(fixture.nativeElement.querySelector('a[href="/connection/new"]')).toBeNull();
  });

  it('asks to confirm before it deletes a Connection', () => {
    const fixture = open([database]);
    const modalRef = { componentInstance: {} as { connection?: IConnection } };
    const openModal = jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockReturnValue(modalRef as any);

    fixture.componentInstance.delete(database);

    expect(openModal).toHaveBeenCalledWith(ConnectionDeleteDialogComponent, expect.anything());
    expect(modalRef.componentInstance.connection).toBe(database);
  });
  describe('path', () => {
    it('leads up to the overview whose Menu opened the page, then the title Connections', () => {
      const fixture = open([database], undefined, { overview: 'mappers', navigationId: 3 });

      expect(path(fixture)).toEqual([['Mappers', '/mappers'], ['Connections']]);
    });

    it('leads up to Flows when it was not opened from an overview', () => {
      const fixture = open([database]);

      expect(path(fixture)).toEqual([['Flows', '/flow'], ['Connections']]);
    });

    it('leads up to Flows when the state names none of the overviews', () => {
      const fixture = open([database], undefined, { overview: 'admin' });

      expect(path(fixture)).toEqual([['Flows', '/flow'], ['Connections']]);
    });

    it('shows above the explanation when there is no Connection yet', () => {
      const fixture = open([], undefined, { overview: 'integrations' });

      expect(path(fixture)).toEqual([['Integrations', '/integrations'], ['Connections']]);
      expect(fixture.nativeElement.querySelector('.page-path + jhi-empty-state')).not.toBeNull();
    });
  });
});
