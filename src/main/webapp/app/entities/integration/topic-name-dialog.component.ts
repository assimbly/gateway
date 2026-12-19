import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { TOPIC_NAME_RULE, validTopicName } from './integration-edit';

/**
 * Asks for the name of the Topic a receiver is to listen to, before the kind change is made: the name decides which
 * other Flows it shares the Topic with, and so what the change then asks.
 */
@Component({
  selector: 'jhi-topic-name-dialog',
  templateUrl: './topic-name-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
})
export class TopicNameDialogComponent {
  title = '';
  /** The name as typed; it starts as the Topic's name when renaming. */
  name = '';
  /** The Topics Flows already send or listen to, to pick one of. */
  suggestions: string[] = [];

  readonly activeModal = inject(NgbActiveModal);

  /** Why the name can't be used; unset while it is empty, which only keeps Next disabled. */
  problem(): string | undefined {
    const name = this.name.trim();
    return name && !validTopicName(name) ? TOPIC_NAME_RULE : undefined;
  }

  next(): void {
    const name = this.name.trim();
    if (name && !this.problem()) {
      this.activeModal.close(name);
    }
  }
}

/** Opens the dialog and resolves with the Topic name given, or undefined when it is closed without one. */
export function askTopicName(modal: NgbModal, title: string, name: string, suggestions: string[]): Promise<string | undefined> {
  const ref = modal.open(TopicNameDialogComponent, { backdrop: 'static', ariaLabelledBy: 'topic-name-title' });
  Object.assign(ref.componentInstance as TopicNameDialogComponent, { title, name, suggestions });
  return ref.result.then(
    (topic: string) => topic,
    (): undefined => undefined,
  );
}
