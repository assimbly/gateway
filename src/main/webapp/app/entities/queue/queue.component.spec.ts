import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of } from 'rxjs';
import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { AlertService } from 'app/core/util/alert.service';
import { DocsUrlService } from 'app/shared/empty-state/docs-url.service';
import { Address, IRootQueueAddress } from 'app/shared/model/address.model';
import { IBroker } from 'app/shared/model/broker.model';
import { QueueComponent } from './queue.component';
import { QueueService } from './queue.service';

describe('QueueComponent', () => {
  const queue = (name: string, temporary = false): Address => ({ name, temporary, numberOfConsumers: 0, numberOfMessages: 0 }) as Address;

  let brokerQueues: Address[];

  function create(): QueueComponent {
    TestBed.configureTestingModule({
      imports: [QueueComponent],
      providers: [
        {
          provide: QueueService,
          useValue: {
            getAllQueues: () => of(new HttpResponse<IRootQueueAddress>({ body: { queues: { queue: brokerQueues } } })),
          },
        },
        { provide: AccountService, useValue: { identity: () => of(null) } },
        { provide: AlertService, useValue: {} },
      ],
    });
    const component = TestBed.createComponent(QueueComponent).componentInstance;
    component.isBroker.set(true);
    component.brokerType.set('activemq');
    return component;
  }

  it('drops a Queue from the list on refresh once the Broker no longer has it', () => {
    const component = create();
    component.addresses.set([queue('Dummy'), queue('orders')]);
    brokerQueues = [queue('orders')];

    component.updateAllQueues();

    expect(component.addresses().map(address => address.name)).toEqual(['orders']);
  });

  it('leaves temporary Queues out on refresh', () => {
    const component = create();
    brokerQueues = [queue('temp-reply', true), queue('orders')];

    component.updateAllQueues();

    expect(component.addresses().map(address => address.name)).toEqual(['orders']);
  });
  describe('path', () => {
    /** The page as it shows once it has asked for the Broker and its Queues. */
    function render(brokers: IBroker[]): ComponentFixture<QueueComponent> {
      localStorage.clear();
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          {
            provide: QueueService,
            useValue: {
              getBrokers: () => of(new HttpResponse<IBroker[]>({ body: brokers })),
              getAllQueues: () => of(new HttpResponse<IRootQueueAddress>({ body: { queues: { queue: brokerQueues } } })),
            },
          },
          { provide: AccountService, useValue: { identity: () => of(null) } },
          { provide: DocsUrlService, useValue: { url: () => '', load: jest.fn() } },
        ],
      });
      TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
      const fixture = TestBed.createComponent(QueueComponent);
      fixture.detectChanges();
      fixture.detectChanges();
      return fixture;
    }

    /** The links of the path, then the page's title. */
    const path = (fixture: ComponentFixture<QueueComponent>): string[][] => [
      ...Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('.page-path [data-cy="editor-breadcrumb"] a')).map(link => [
        link.textContent!.trim(),
        link.getAttribute('href')!,
      ]),
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('h1')).map(title => title.textContent!.trim()),
    ];

    it('leads up to the Broker, then the title Queues, above the list', () => {
      brokerQueues = [queue('orders')];
      const fixture = render([{ type: 'activemq' }]);

      expect(path(fixture)).toEqual([['Broker', '/broker'], ['Queues']]);
      expect(fixture.nativeElement.querySelector('[data-endpoint-name="orders"]')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.page-path + jhi-search-toolbar')).not.toBeNull();
    });

    it('shows above the explanation when there is no Broker', () => {
      const fixture = render([]);

      expect(path(fixture)).toEqual([['Broker', '/broker'], ['Queues']]);
      expect(fixture.nativeElement.querySelector('.page-path + jhi-endpoints-empty-state')).not.toBeNull();
    });

    it('gives the Broker a menu of Queues and Topics, marking Queues', () => {
      const broker = render([]).componentInstance.path[0];

      let items: unknown[] = [];
      broker.children!.read().subscribe(list => (items = list.map(({ label, current }) => [label, current])));
      expect(items).toEqual([
        ['Queues', true],
        ['Topics', false],
      ]);
    });
  });
});
