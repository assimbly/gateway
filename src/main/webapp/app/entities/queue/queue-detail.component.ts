import { Component, OnInit, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertError } from 'app/shared/alert';
import { HasAnyAuthorityDirective } from 'app/shared/auth';

import { IQueue } from 'app/shared/model/queue.model';

@Component({
  selector: 'jhi-queue-detail',
  templateUrl: './queue-detail.component.html',
  imports: [RouterModule, FontAwesomeModule, AlertError, HasAnyAuthorityDirective],
})
export class QueueDetailComponent implements OnInit {
  protected activatedRoute = inject(ActivatedRoute);

  queue: IQueue | null = null;

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(({ queue }) => (this.queue = queue));
  }

  previousState(): void {
    window.history.back();
  }
}
