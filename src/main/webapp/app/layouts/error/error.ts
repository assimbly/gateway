import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { environment } from 'environments/environment';

@Component({
  selector: 'jhi-error',
  imports: [RouterLink],
  templateUrl: './error.html',
})
export default class Error implements OnInit {
  readonly errorMessage = signal<string | undefined>(undefined);
  /** A route with a heading of its own, such as Access denied, says plainly what happened: it is not a failure. */
  readonly heading = signal<string | undefined>(undefined);
  /** The start page sends a signed-in user on to Integrations, or shows the Broker on a broker Gateway. */
  readonly backLabel = environment.TYPE === 'BROKER' ? 'Back to the Broker' : 'Back to Integrations';

  private readonly route = inject(ActivatedRoute);

  ngOnInit(): void {
    this.route.data.subscribe(routeData => {
      this.errorMessage.set(routeData.errorMessage);
      this.heading.set(routeData.heading);
    });
  }
}
