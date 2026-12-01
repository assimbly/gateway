import { TestBed } from '@angular/core/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AlertService } from 'app/core/util/alert.service';

import { QueueClearDialogComponent } from './queue-clear-dialog.component';
import { QueueService } from './queue.service';

describe('Clear Queue dialog', () => {
  it('asks as the delete dialogs do: what is cleared, by name, and that it cannot be undone', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: QueueService, useValue: {} },
        { provide: NgbActiveModal, useValue: {} },
        { provide: AlertService, useValue: {} },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(QueueClearDialogComponent);
    fixture.componentInstance.address = { name: 'orders' };
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.modal-title')?.textContent).toBe('Clear Queue');
    expect(element.querySelector('.modal-body p')?.textContent).toBe(
      "Clear Queue 'orders'? Its messages are deleted. This cannot be undone.",
    );
    expect([...element.querySelectorAll('.modal-footer button')].map(button => button.textContent?.trim())).toEqual(['Cancel', 'Clear']);
  });
});
