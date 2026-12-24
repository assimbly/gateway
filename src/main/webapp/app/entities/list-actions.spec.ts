import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';

import { BrokerDetailComponent } from './broker/broker-detail.component';
import { BrokerComponent } from './broker/broker.component';
import { BrokerService } from './broker/broker.service';
import { CertificateComponent } from './certificate/certificate.component';
import { CertificateService } from './certificate/certificate.service';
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
import { QueueDetailComponent } from './queue/queue-detail.component';
import { QueueComponent } from './queue/queue.component';
import { QueueService } from './queue/queue.service';
import { RouteComponent } from './route/route.component';
import { RouteService } from './route/route.service';
import { TopicDetailComponent } from './topic/topic-detail.component';
import { TopicComponent } from './topic/topic.component';
import { TopicService } from './topic/topic.service';

describe('Lists that users can open', () => {
  const account = signal<{ authorities: string[] } | null>(null);
  const list = { query: () => of(new HttpResponse({ body: [{ id: 5, name: 'Orders', key: 'Orders', value: 'v' }] })) };
  const paged = new HttpHeaders({ link: '<http://localhost/?page=0>; rel="last"' });
  const answer = (body: unknown) => () => of(new HttpResponse({ body, headers: paged }));
  const orders = [{ name: 'Orders', temporary: false, numberOfConsumers: 0, numberOfMessages: 0 }];
  let certificates = answer([{ id: 5, certificateName: 'Orders' }]);
  const brokers = answer([{ id: 1, type: 'artemis' }]);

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
        { provide: BrokerService, useValue: { ...list, getBrokerStatus: answer('started'), getBrokerInfo: answer('no info') } },
        { provide: QueueService, useValue: { getBrokers: brokers, getAllQueues: answer({ queues: { queue: orders } }) } },
        { provide: TopicService, useValue: { getBrokers: brokers, getAllTopics: answer({ topics: { topic: orders } }) } },
        { provide: CertificateService, useValue: { query: () => certificates() } },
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
    ['Brokers', BrokerComponent, ['Info'], ['Orders', 'Edit', 'Info', 'Delete']],
    ['Queues', QueueComponent, ['Orders', 'Browse'], ['Orders', 'Send', 'Browse', 'Clear', 'Delete']],
    ['Topics', TopicComponent, ['Orders', 'Browse'], ['Orders', 'Send', 'Browse', 'Clear', 'Delete']],
    ['Certificates', CertificateComponent, ['View', 'Export'], ['Orders', 'Edit', 'View', 'Export', 'Delete']],
  ] as [string, Type<unknown>, string[], string[]][])('%s: only admins can change them', (_name, component, forUsers, forAdmins) => {
    const forUser = open(component, ['ROLE_USER']);
    expect(forUser.nativeElement.textContent).toContain('Orders');
    expect(actions(forUser)).toEqual(forUsers);

    TestBed.resetTestingModule();
    expect(actions(open(component, ['ROLE_USER', 'ROLE_ADMIN']))).toEqual(forAdmins);
  });

  const toolbar = (fixture: ComponentFixture<unknown>): (string | null)[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn')).map(action =>
      action.getAttribute('aria-label'),
    );

  it.each([
    ['Gateways', IntegrationComponent, ['Refresh'], ['Import backup', 'Refresh', 'Restart Gateway']],
    ['Brokers', BrokerComponent, ['Queues & Topics', 'Refresh'], ['Send', 'Queues & Topics', 'Refresh']],
    ['Queues', QueueComponent, ['Refresh'], ['Add', 'Refresh']],
    ['Topics', TopicComponent, ['Refresh'], ['Add', 'Refresh']],
    ['Certificates', CertificateComponent, ['Refresh'], ['Add certificate', 'Import certificate', 'Refresh']],
  ] as [string, Type<unknown>, string[], string[]][])(
    '%s: the toolbar offers what the role can do',
    (_name, component, forUsers, forAdmins) => {
      expect(toolbar(open(component, ['ROLE_USER']))).toEqual(forUsers);

      TestBed.resetTestingModule();
      expect(toolbar(open(component, ['ROLE_USER', 'ROLE_ADMIN']))).toEqual(forAdmins);
    },
  );

  it('offers only admins to add the first Certificate', () => {
    certificates = answer([]);
    const forUser = open(CertificateComponent, ['ROLE_USER']);
    expect(forUser.nativeElement.textContent).toContain('No Certificate yet');
    expect(forUser.nativeElement.querySelectorAll('button')).toHaveLength(0);

    TestBed.resetTestingModule();
    const forAdmin = open(CertificateComponent, ['ROLE_USER', 'ROLE_ADMIN']);
    expect(forAdmin.nativeElement.textContent).toContain('Add your first Certificate');
    expect(forAdmin.nativeElement.querySelector('#dropdownMenuCertificates')).not.toBeNull();
  });

  it('lets only admins start and stop a Broker', () => {
    const controls = (fixture: ComponentFixture<unknown>) => fixture.nativeElement.querySelectorAll('jhi-status-controls').length;
    const forUser = open(BrokerComponent, ['ROLE_USER']);
    expect(controls(forUser)).toBe(0);
    expect(forUser.nativeElement.textContent).toContain('Running');

    TestBed.resetTestingModule();
    expect(controls(open(BrokerComponent, ['ROLE_USER', 'ROLE_ADMIN']))).toBe(1);
  });

  it.each([
    ['Broker', BrokerDetailComponent],
    ['Queue', QueueDetailComponent],
    ['Topic', TopicDetailComponent],
  ] as [string, Type<unknown>][])('%s details: only admins can edit', (_name, component) => {
    const buttons = (authorities: string[]) => {
      const data = of({ broker: { id: 5 }, queue: { id: 5 }, topic: { id: 5 } });
      TestBed.overrideProvider(ActivatedRoute, { useValue: { data } });
      const all: HTMLElement[] = Array.from(open(component, authorities).nativeElement.querySelectorAll('button'));
      return all.map(button => button.textContent!.trim());
    };
    expect(buttons(['ROLE_USER'])).toEqual(['Back']);

    TestBed.resetTestingModule();
    expect(buttons(['ROLE_USER', 'ROLE_ADMIN'])).toEqual(['Back', 'Edit']);
  });
});
