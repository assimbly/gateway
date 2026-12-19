import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of } from 'rxjs';
import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { DocsUrlService } from 'app/shared/empty-state/docs-url.service';
import { Address, IRootTopicAddresses } from 'app/shared/model/address.model';
import { IBroker } from 'app/shared/model/broker.model';
import { TopicComponent } from './topic.component';
import { TopicService } from './topic.service';

describe('TopicComponent', () => {
  const topic = (name: string): Address => ({ name, temporary: false, numberOfConsumers: 0, numberOfMessages: 0 }) as Address;

  /** The page as it shows once it has asked for the Broker and its Topics. */
  function render(brokers: IBroker[], topics: Address[] = []): ComponentFixture<TopicComponent> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: TopicService,
          useValue: {
            getBrokers: () => of(new HttpResponse<IBroker[]>({ body: brokers })),
            getAllTopics: () => of(new HttpResponse<IRootTopicAddresses>({ body: { topics: { topic: topics } } })),
          },
        },
        { provide: AccountService, useValue: { identity: () => of(null) } },
        { provide: DocsUrlService, useValue: { url: () => '', load: jest.fn() } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(TopicComponent);
    fixture.detectChanges();
    fixture.detectChanges();
    return fixture;
  }

  /** The links of the path, then the page's title. */
  const path = (fixture: ComponentFixture<TopicComponent>): string[][] => [
    ...Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('.page-path [data-cy="editor-breadcrumb"] a')).map(link => [
      link.textContent!.trim(),
      link.getAttribute('href')!,
    ]),
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('h1')).map(title => title.textContent!.trim()),
  ];

  it('leads up to the Broker, then the title Topics, above the list', () => {
    const fixture = render([{ type: 'activemq' }], [topic('news')]);

    expect(path(fixture)).toEqual([['Broker', '/broker'], ['Topics']]);
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('news');
    expect(fixture.nativeElement.querySelector('.page-path + jhi-search-toolbar')).not.toBeNull();
  });

  it('shows above the explanation when the Broker has no Topic yet', () => {
    const fixture = render([{ type: 'activemq' }]);

    expect(path(fixture)).toEqual([['Broker', '/broker'], ['Topics']]);
    expect(fixture.nativeElement.querySelector('.page-path + jhi-endpoints-empty-state')).not.toBeNull();
  });

  it('gives the Broker a menu of Queues and Topics, marking Topics', () => {
    const broker = render([]).componentInstance.path[0];

    let items: unknown[] = [];
    broker.children!.read().subscribe(list => (items = list.map(({ label, current }) => [label, current])));
    expect(items).toEqual([
      ['Queues', false],
      ['Topics', true],
    ]);
  });
});
