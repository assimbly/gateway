import { HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { EventManager } from 'app/core/util/event-manager.service';

import { IntegrationDeleteDialogComponent } from './integration-delete-dialog.component';
import { IntegrationFlowState } from './integration-flows.service';
import { IntegrationService } from './integration.service';

describe('Delete Integration dialog', () => {
  let remove: jest.Mock;

  const flow = (id: number, name: string, status: IntegrationFlowState['status']): IntegrationFlowState => ({
    id,
    name,
    status,
    draft: false,
    alerts: 0,
    design: { id },
  });

  function open(flows?: IntegrationFlowState[], only?: boolean): ComponentFixture<IntegrationDeleteDialogComponent> {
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
    fixture.componentInstance.flows = flows;
    fixture.componentInstance.only = only;
    fixture.detectChanges();
    return fixture;
  }

  const text = (fixture: ComponentFixture<IntegrationDeleteDialogComponent>, selector: string): string =>
    fixture.nativeElement.querySelector(selector).textContent.replace(/\s+/g, ' ').trim();

  const buttons = (fixture: ComponentFixture<IntegrationDeleteDialogComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.modal-footer button')).map(button => button.textContent!.trim());

  const deleteWithFlows = (fixture: ComponentFixture<IntegrationDeleteDialogComponent>): HTMLButtonElement =>
    fixture.nativeElement.querySelector('#jhi-confirm-delete-integration-with-flows');

  it('lists the Flows of an Integration that still has them, and deletes it with them once confirmed', () => {
    const fixture = open([flow(1, 'Receive orders', 'inactive'), flow(2, 'Send orders', 'inactiveError')]);
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');

    expect(text(fixture, '#jhi-delete-integration-heading')).toBe(
      "Integration 'Order process' still has 2 Flows, which must be moved to another Integration or deleted first.",
    );
    expect(
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#jhi-delete-integration-flows li')).map(item =>
        item.textContent!.replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual(['Receive orders', 'Send orders']);
    expect(text(fixture, '#jhi-delete-integration-with-flows')).toBe('Or delete it with all its Flows. This cannot be undone.');
    expect(buttons(fixture)).toEqual(['Cancel', 'Delete with Flows']);

    deleteWithFlows(fixture).click();

    expect(remove).toHaveBeenCalledWith(4, true);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'integrationListModification' }));
  });

  it('shows which Flows run or are paused, and offers Delete with Flows only once they are stopped', () => {
    const fixture = open([flow(1, 'Receive orders', 'active'), flow(2, 'Send orders', 'paused'), flow(3, 'Archive orders', 'inactive')]);

    expect(
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#jhi-delete-integration-flows li')).map(item =>
        item.textContent!.replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual(['Receive orders · Running', 'Send orders · Paused', 'Archive orders']);
    expect(text(fixture, '#jhi-delete-integration-busy')).toBe('To delete it with its Flows, stop the running and paused Flows first.');
    expect(deleteWithFlows(fixture).disabled).toBe(true);

    deleteWithFlows(fixture).click();
    expect(remove).not.toHaveBeenCalled();
  });

  it('explains that the Gateway keeps its only Integration before any Flows it has, and offers only Close', () => {
    const fixture = open([flow(1, 'Receive orders', 'inactive')], true);

    expect(text(fixture, '#jhi-delete-integration-heading')).toBe(
      "Integration 'Order process' is the Gateway's only Integration. A Gateway keeps at least one, because it holds the Gateway settings.",
    );
    expect(fixture.nativeElement.querySelector('#jhi-delete-integration-flows')).toBeNull();
    expect(buttons(fixture)).toEqual(['Close']);
  });

  it('deletes an Integration without Flows once confirmed, and announces it', () => {
    const fixture = open([]);
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    expect(buttons(fixture)).toEqual(['Cancel', 'Delete']);

    fixture.nativeElement.querySelector('#jhi-confirm-delete-integration').click();

    expect(remove).toHaveBeenCalledWith(4, false);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'integrationListModification' }));
  });
});
