import { Location } from '@angular/common';
import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { AccountService } from 'app/core/auth/account.service';
import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { DocsUrlService } from 'app/shared/empty-state/docs-url.service';
import { IEnvironmentVariables } from 'app/shared/model/environment-variables.model';

import { EnvironmentVariablesComponent } from './environment-variables.component';
import { EnvironmentVariablesService } from './environment-variables.service';

describe('Variables', () => {
  const host: IEnvironmentVariables = { id: 1, key: 'host', value: 'localhost' };

  /** The Variables page, opened with the navigation state the overview Menu passed. */
  function open(variables: IEnvironmentVariables[], state?: unknown): ComponentFixture<EnvironmentVariablesComponent> {
    localStorage.clear();
    const authorities = ['ROLE_USER', 'ROLE_ADMIN'];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: EnvironmentVariablesService,
          useValue: {
            query: () => of(new HttpResponse({ body: variables, headers: new HttpHeaders({ 'X-Total-Count': String(variables.length) }) })),
          },
        },
        { provide: DocsUrlService, useValue: { url: () => '', load: jest.fn() } },
        {
          provide: AccountService,
          useValue: {
            account: signal({ authorities }),
            identity: () => of(null),
            hasAnyAuthority: (role: string) => authorities.includes(role),
          },
        },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    TestBed.inject(Location).replaceState('/environment-variables', '', state);
    const fixture = TestBed.createComponent(EnvironmentVariablesComponent);
    fixture.detectChanges();
    return fixture;
  }

  /** The links of the path, then the page's title. */
  const path = (fixture: ComponentFixture<EnvironmentVariablesComponent>): string[][] => [
    ...Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('.page-path [data-cy="editor-breadcrumb"] a')).map(link => [
      link.textContent!.trim(),
      link.getAttribute('href')!,
    ]),
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('h1')).map(title => title.textContent!.trim()),
  ];

  it('leads up to the overview whose Menu opened the page, then the title Variables, above the list', () => {
    const fixture = open([host], { overview: 'steps', navigationId: 2 });

    expect(path(fixture)).toEqual([['Steps', '/steps'], ['Variables']]);
    expect(fixture.nativeElement.querySelector('.page-path + jhi-search-toolbar')).not.toBeNull();
  });

  it('leads up to Flows when it was not opened from an overview', () => {
    expect(path(open([host]))).toEqual([['Flows', '/flow'], ['Variables']]);
  });

  it('leads up to Flows when the state names none of the overviews', () => {
    expect(path(open([host], { overview: '/admin' }))).toEqual([['Flows', '/flow'], ['Variables']]);
  });

  it('shows above the explanation when there is no Variable yet', () => {
    const fixture = open([], { overview: 'apis' });

    expect(path(fixture)).toEqual([['APIs', '/rest-apis'], ['Variables']]);
    expect(fixture.nativeElement.querySelector('.page-path + jhi-empty-state')).not.toBeNull();
  });
});
