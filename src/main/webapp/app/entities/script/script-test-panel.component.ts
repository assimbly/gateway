import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { FlowService } from 'app/entities/flow/flow.service';
import { ScriptTrial } from './script-language';

/** Test in the Script editor: runs the code as it is in the editor, saved or not, once on the sample body. */
@Component({
  selector: 'jhi-script-test-panel',
  templateUrl: './script-test-panel.component.html',
  imports: [ReactiveFormsModule, FontAwesomeModule],
})
export class ScriptTestPanelComponent {
  readonly language = input.required<string>();
  readonly code = input.required<string>();
  /** Part of the Script's form, so the sample is saved with the Script. */
  readonly sample = input.required<FormControl<string>>();
  /** A running Flow keeps the code it started with, which only matters once a Flow uses the Script. */
  readonly usedByFlows = input(false);

  readonly trial = signal<ScriptTrial | undefined>(undefined);
  readonly running = signal(false);

  private readonly flowService = inject(FlowService);
  private readonly destroyRef = inject(DestroyRef);

  /** Runs in the runtime without saving and without starting a Flow; a failure comes back as the trial's error. */
  run(): void {
    if (this.running()) {
      return;
    }
    this.running.set(true);
    this.flowService
      .tryScript(this.language(), this.code(), this.sample().value)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(trial => {
        this.trial.set(trial);
        this.running.set(false);
      });
  }
}
