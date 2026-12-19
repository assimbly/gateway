import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Steps → the Catalog: every Component and Router kind a Step can be. */
@Component({
  selector: 'jhi-step-catalog',
  templateUrl: './step-catalog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StepCatalogComponent {}
