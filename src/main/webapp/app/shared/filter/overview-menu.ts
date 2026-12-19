import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';

import { AccountService } from 'app/core/auth';
import { HasAnyAuthorityDirective } from 'app/shared/auth';

/**
 * The Menu left of Add on every overview. Variables and Connections always open the central pages, so they are the same
 * wherever the Menu is opened from.
 */
@Component({
  selector: 'jhi-overview-menu',
  imports: [RouterLink, FontAwesomeModule, NgbDropdownModule, HasAnyAuthorityDirective],
  templateUrl: './overview-menu.html',
})
export default class OverviewMenu {
  /** The page Import opens; without it Import emits importClick, for pages that import in a dialog. */
  readonly importLink = input<string | undefined>(undefined);
  readonly importAdminOnly = input(false);
  /** Off on pages with nothing to import, such as Variables, Connections and Send. */
  readonly withImport = input(true);
  readonly sendLink = input('/flow/message-sender');
  readonly importClick = output();

  private readonly accountService = inject(AccountService);
  protected readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));
  protected readonly importShown = computed(() => this.withImport() && (!this.importAdminOnly() || this.isAdmin()));
}
