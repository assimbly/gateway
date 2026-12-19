import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { Account, AccountService } from 'app/core/auth';
import { environment } from 'environments/environment';

import Home from './home';

@Component({ selector: 'jhi-login', template: '' })
class FakeLogin {}

@Component({ selector: 'jhi-broker', template: '' })
class FakeBroker {}

describe('Home Component', () => {
  let comp: Home;
  let fixture: ComponentFixture<Home>;
  let mockRouter: Router;
  const account = signal<Account | null>(null);
  const type = environment.TYPE;

  function create(): void {
    fixture = TestBed.createComponent(Home);
    comp = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    account.set(null);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AccountService, useValue: { account } }],
    });
    TestBed.overrideComponent(Home, { set: { imports: [FakeLogin, FakeBroker] } });
    mockRouter = TestBed.inject(Router);
    jest.spyOn(mockRouter, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => (environment.TYPE = type));

  describe('login', () => {
    it('should navigate to /login on login', () => {
      create();

      // WHEN
      comp.login();

      // THEN
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
    });
  });

  it.each(['INTEGRATION', 'FULL'])('sends a signed-in user of a %s Gateway on to the Integrations', gatewayType => {
    environment.TYPE = gatewayType;
    account.set({ login: 'admin' } as Account);

    create();

    expect(mockRouter.navigate).toHaveBeenCalledWith(['/integrations'], { replaceUrl: true });
  });

  it('sends the user on to the Integrations once they sign in with the form on this page', () => {
    environment.TYPE = 'FULL';
    create();
    expect(fixture.nativeElement.querySelector('jhi-login')).not.toBeNull();
    expect(mockRouter.navigate).not.toHaveBeenCalled();

    account.set({ login: 'admin' } as Account);
    fixture.detectChanges();

    expect(mockRouter.navigate).toHaveBeenCalledWith(['/integrations'], { replaceUrl: true });
  });

  it('leaves a user who must replace a default password to the Password page', () => {
    environment.TYPE = 'FULL';
    account.set({ login: 'admin', passwordChangeRequired: true } as Account);

    create();

    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('shows the broker on a BROKER Gateway', () => {
    environment.TYPE = 'BROKER';
    account.set({ login: 'admin' } as Account);

    create();

    expect(mockRouter.navigate).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('jhi-broker')).not.toBeNull();
  });
});
