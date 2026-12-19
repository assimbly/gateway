import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Data, provideRouter } from '@angular/router';

import { of } from 'rxjs';

import { environment } from 'environments/environment';

import Error from './error';
import { errorRoute } from './error.route';

describe('Error page', () => {
  const type = environment.TYPE;

  function open(path: string): ComponentFixture<Error> {
    const data: Data = errorRoute.find(route => route.path === path)?.data ?? {};
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ActivatedRoute, useValue: { data: of(data) } }],
    });
    const fixture = TestBed.createComponent(Error);
    fixture.detectChanges();
    return fixture;
  }

  const heading = (fixture: ComponentFixture<Error>): string => fixture.nativeElement.querySelector('h1').textContent.trim();
  const message = (fixture: ComponentFixture<Error>): HTMLElement | null =>
    fixture.nativeElement.querySelector('[data-cy="error-message"]');
  const back = (fixture: ComponentFixture<Error>): HTMLAnchorElement => fixture.nativeElement.querySelector('a.btn');

  afterEach(() => (environment.TYPE = type));

  it('tells a user without the Admin role what the page needs, not that something went wrong', () => {
    const fixture = open('accessdenied');

    expect(heading(fixture)).toBe("You don't have access to this page");
    expect(message(fixture)!.textContent!.trim()).toBe(
      'This page is for administrators. Ask an administrator for the Admin role if you need it.',
    );
    expect(message(fixture)!.classList).not.toContain('alert-danger');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('says that something went wrong on the other error pages, with their message in a red alert', () => {
    const fixture = open('404');

    expect(heading(fixture)).toBe('Something went wrong');
    expect(message(fixture)!.textContent!.trim()).toBe('The page does not exist.');
    expect(message(fixture)!.classList).toContain('alert-danger');
  });

  it('says that something went wrong without a message when the route gives none', () => {
    const fixture = open('error');

    expect(heading(fixture)).toBe('Something went wrong');
    expect(message(fixture)).toBeNull();
  });

  it('leads back to the start page, which is Integrations, or the Broker on a broker Gateway', () => {
    const integrations = open('404');
    expect([back(integrations).getAttribute('href'), back(integrations).textContent!.trim()]).toEqual(['/', 'Back to Integrations']);

    TestBed.resetTestingModule();
    environment.TYPE = 'BROKER';
    const broker = open('accessdenied');
    expect([back(broker).getAttribute('href'), back(broker).textContent!.trim()]).toEqual(['/', 'Back to the Broker']);
  });
});
