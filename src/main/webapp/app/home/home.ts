import { Component, effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';

import { AccountService } from 'app/core/auth';
import { environment } from 'environments/environment';

import Login from 'app/login/login';
import { BrokerComponent } from 'app/entities/broker/broker.component';

@Component({
  selector: 'jhi-home',
  templateUrl: './home.html',
  styleUrl: './home.scss',
  imports: [Login, BrokerComponent],
})
export default class Home {
  public readonly TYPE = environment.TYPE;
  public readonly account = inject(AccountService).account;
  private readonly router = inject(Router);

  constructor() {
    // An effect, not a route guard: signing in with the form on this page leaves the URL as it is, so nothing navigates.
    // A user who must still replace a default password goes to the Password page instead, which Main takes care of.
    effect(() => {
      const account = this.account();
      if (account && !account.passwordChangeRequired && (this.TYPE === 'INTEGRATION' || this.TYPE === 'FULL')) {
        untracked(() => this.router.navigate(['/integrations'], { replaceUrl: true }));
      }
    });
  }

  login(): void {
    this.router.navigate(['/login']);
  }
}
