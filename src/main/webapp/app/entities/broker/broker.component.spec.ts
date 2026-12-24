import { HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { AlertService } from 'app/core/util/alert.service';
import { IBroker } from 'app/shared/model/broker.model';

import { BrokerComponent } from './broker.component';
import { BrokerService } from './broker.service';

describe('Broker → Manage', () => {
  const broker: IBroker = { id: 1, name: 'default', type: 'artemis', configurationType: 'file', autoStart: true };

  function open(status: string): ComponentFixture<BrokerComponent> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: BrokerService,
          useValue: {
            query: () => of(new HttpResponse({ body: [broker] })),
            getBrokerStatus: () => of(new HttpResponse({ body: status })),
            getBrokerInfo: () => of(new HttpResponse({ body: 'no info' })),
          },
        },
        {
          provide: AccountService,
          useValue: { account: signal({ authorities: ['ROLE_ADMIN'] }), identity: () => of(null), hasAnyAuthority: () => true },
        },
        { provide: AlertService, useValue: { addAlert: jest.fn() } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(BrokerComponent);
    fixture.detectChanges();
    return fixture;
  }

  function state(fixture: ComponentFixture<BrokerComponent>): { word: string; tone: string | null } {
    const element: HTMLElement = fixture.nativeElement.querySelector('[data-cy="broker-row-state"]');
    return {
      word: element.textContent?.trim() ?? '',
      tone: element.querySelector('.table-fx-state__dot')!.getAttribute('data-tone'),
    };
  }

  it.each([
    ['started', 'Running', 'started'],
    ['restarted', 'Running', 'started'],
    ['stopped', 'Stopped', 'default'],
    ['unconfigured', 'Stopped', 'default'],
    ['started with errors', 'Error', 'failed'],
    ['Address already in use', 'Error', 'failed'],
  ])('shows the status %s as %s, in the words of the Flows list', (status, word, tone) => {
    expect(state(open(status))).toEqual({ word, tone });
  });

  it('opens Send and Queues & Topics from the toolbar, before Refresh', () => {
    const fixture = open('started');
    const actions = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn')).map(action => [
      action.textContent!.trim(),
      action.getAttribute('href') ?? '',
    ]);

    expect(actions).toEqual([
      ['Send', '/broker/sender/message-sender'],
      ['Queues & Topics', '/queue'],
      ['Refresh', ''],
    ]);
  });

  it('has Edit in the row menu, before Info and Delete, as the Flows and APIs lists have', () => {
    const fixture = open('started');
    const items = [...fixture.nativeElement.querySelectorAll('jhi-row-actions .btn-fx-dropdown-item')] as HTMLElement[];

    expect(items.map(item => item.textContent?.trim())).toEqual(['Edit', 'Info', 'Delete']);
  });
});
