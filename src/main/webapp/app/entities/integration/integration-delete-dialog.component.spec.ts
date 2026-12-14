import { HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { EventManager } from 'app/core/util/event-manager.service';

import { IntegrationDeleteDialogComponent } from './integration-delete-dialog.component';
import { IntegrationService } from './integration.service';

describe('Delete Integration dialog', () => {
  let remove: jest.Mock;

  function open(flowCount?: number, only?: boolean): ComponentFixture<IntegrationDeleteDialogComponent> {
    remove = jest.fn(() => of(new HttpResponse({})));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NgbActiveModal, useValue: { close: jest.fn(), dismiss: jest.fn() } },
        { provide: IntegrationService, useValue: { delete: remove } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(IntegrationDeleteDialogComponent);
    fixture.componentInstance.integration = { id: 4, name: 'Order process' };
    fixture.componentInstance.flowCount = flowCount;
    fixture.componentInstance.only = only;
    fixture.detectChanges();
    return fixture;
  }

  const buttons = (fixture: ComponentFixture<IntegrationDeleteDialogComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.modal-footer button')).map(button => button.textContent!.trim());

  it('explains that an Integration with Flows cannot be deleted yet, and offers only Close', () => {
    const fixture = open(3);

    expect(fixture.nativeElement.querySelector('#jhi-delete-integration-heading').textContent.replace(/\s+/g, ' ').trim()).toBe(
      "Integration 'Order process' still has 3 Flows, which must be moved to another Integration or deleted first.",
    );
    expect(buttons(fixture)).toEqual(['Close']);
  });

  it('explains that the Gateway keeps its only Integration before any Flows it has, and offers only Close', () => {
    const fixture = open(3, true);

    expect(fixture.nativeElement.querySelector('#jhi-delete-integration-heading').textContent.replace(/\s+/g, ' ').trim()).toBe(
      "Integration 'Order process' is the Gateway's only Integration. A Gateway keeps at least one, because it holds the Gateway settings.",
    );
    expect(buttons(fixture)).toEqual(['Close']);
  });

  it('deletes an Integration without Flows once confirmed, and announces it', () => {
    const fixture = open(0);
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    expect(buttons(fixture)).toEqual(['Cancel', 'Delete']);

    fixture.nativeElement.querySelector('#jhi-confirm-delete-integration').click();

    expect(remove).toHaveBeenCalledWith(4);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'integrationListModification' }));
  });
});
