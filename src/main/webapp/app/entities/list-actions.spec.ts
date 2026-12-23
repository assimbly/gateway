import { HttpResponse } from '@angular/common/http';
import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';

import { ConnectionAllComponent } from './connection/connection-all.component';
import { ConnectionService } from './connection/connection.service';
import { EnvironmentVariablesComponent } from './environment-variables/environment-variables.component';
import { EnvironmentVariablesService } from './environment-variables/environment-variables.service';
import { VariableKeysService } from './environment-variables/variable-keys.service';
import { FlowService } from './flow/flow.service';
import { IntegrationComponent } from './integration/integration.component';
import { IntegrationService } from './integration/integration.service';
import { MessageAllComponent } from './message/message-all.component';
import { MessageService } from './message/message.service';
import { RouteComponent } from './route/route.component';
import { RouteService } from './route/route.service';

describe('Lists that users can open', () => {
  const account = signal<{ authorities: string[] } | null>(null);
  const list = { query: () => of(new HttpResponse({ body: [{ id: 5, name: 'Orders', key: 'Orders', value: 'v' }] })) };

  function open(component: Type<unknown>, authorities: string[]): ComponentFixture<unknown> {
    localStorage.clear();
    account.set({ authorities });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: IntegrationService, useValue: list },
        { provide: ConnectionService, useValue: list },
        { provide: MessageService, useValue: list },
        { provide: EnvironmentVariablesService, useValue: list },
        { provide: VariableKeysService, useValue: { refresh: jest.fn() } },
        { provide: RouteService, useValue: list },
        { provide: FlowService, useValue: {} },
        {
          provide: AccountService,
          useValue: { account, identity: () => of(account()), hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) },
        },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    return fixture;
  }

  const actions = (fixture: ComponentFixture<unknown>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody button, tbody a, .jh-create-entity'))
      .map(action => action.textContent!.trim())
      .filter(label => label);

  it.each([
    ['Gateways', IntegrationComponent, ['Info'], ['Orders', 'Edit', 'Info', 'Delete']],
    ['Connections', ConnectionAllComponent, [], ['Add Connection', 'Orders', 'Edit', 'Clone', 'Delete']],
    ['Message templates', MessageAllComponent, [], ['Add Message template', 'Orders', 'Edit', 'Clone', 'Delete']],
    ['Variables', EnvironmentVariablesComponent, [], ['Add', 'Orders', 'Edit', 'Clone', 'Delete']],
    ['Routes', RouteComponent, ['5', 'View'], ['Create a new Route', '5', 'Orders', 'View', 'Edit', 'Delete']],
  ] as [string, Type<unknown>, string[], string[]][])('%s: only admins can change them', (_name, component, forUsers, forAdmins) => {
    const forUser = open(component, ['ROLE_USER']);
    expect(forUser.nativeElement.textContent).toContain('Orders');
    expect(actions(forUser)).toEqual(forUsers);

    TestBed.resetTestingModule();
    expect(actions(open(component, ['ROLE_USER', 'ROLE_ADMIN']))).toEqual(forAdmins);
  });
});
