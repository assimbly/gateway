import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { Observable, Subject, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { EventManager } from 'app/core/util/event-manager.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';
import { IntegrationService } from 'app/entities/integration/integration.service';

import { FlowMoveDialogComponent } from './flow-move-dialog.component';
import { FlowService } from './flow.service';

describe('Move to Integration dialog', () => {
  const rowFlow: IFlow = { id: 7, name: 'Orders', editorType: 'visual', version: 1, integrationId: 1 };

  let activeModal: { close: jest.Mock; dismiss: jest.Mock };
  let flowService: { moveToIntegration: jest.Mock };

  async function open(
    integrations: IIntegration[],
    query: () => Observable<HttpResponse<IIntegration[]>> = () => of(new HttpResponse({ body: integrations })),
    flow = rowFlow,
  ): Promise<ComponentFixture<FlowMoveDialogComponent>> {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    flowService = { moveToIntegration: jest.fn(() => of(new HttpResponse({}))) };
    TestBed.configureTestingModule({
      providers: [
        { provide: NgbActiveModal, useValue: activeModal },
        { provide: FlowService, useValue: flowService },
        { provide: IntegrationService, useValue: { query } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(FlowMoveDialogComponent);
    fixture.componentInstance.flow = flow;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const select = (fixture: ComponentFixture<FlowMoveDialogComponent>): HTMLSelectElement =>
    fixture.nativeElement.querySelector('#field_integration');
  const moveButton = (fixture: ComponentFixture<FlowMoveDialogComponent>): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector('#jhi-confirm-move-flow');
  const text = (fixture: ComponentFixture<FlowMoveDialogComponent>): string => fixture.nativeElement.textContent;

  const threeIntegrations: IIntegration[] = [
    { id: 1, name: 'Default' },
    { id: 3, name: 'Shipping' },
    { id: 2, name: 'Billing' },
  ];

  it("offers the other Integrations by name, not the Flow's own, with the first chosen", async () => {
    const fixture = await open(threeIntegrations);

    expect(Array.from(select(fixture).options).map(option => option.textContent!.trim())).toEqual(['Billing', 'Shipping']);
    expect(select(fixture).selectedIndex).toBe(0);
    expect(fixture.componentInstance.integrationId).toBe(2);
    expect(text(fixture)).toContain("Flow 'Orders' is in Integration 'Default'.");
    expect(moveButton(fixture)!.disabled).toBe(false);
  });

  it('moves the focus to the Integration choice once the Integrations are read', async () => {
    const read = new Subject<HttpResponse<IIntegration[]>>();
    const fixture = await open([], () => read);
    // The modal focuses its × when it opens, before the Integrations are read.
    const close: HTMLButtonElement = fixture.nativeElement.querySelector('.btn-close');
    expect(document.body.contains(close)).toBe(true);
    close.focus();
    expect(document.activeElement).toBe(close);

    read.next(new HttpResponse({ body: threeIntegrations }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.activeElement).toBe(select(fixture));
  });

  it('moves the Flow to the chosen Integration, then reloads the list and closes', async () => {
    const fixture = await open(threeIntegrations);
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    select(fixture).selectedIndex = 1;
    select(fixture).dispatchEvent(new Event('change'));
    fixture.detectChanges();

    moveButton(fixture)!.click();

    expect(flowService.moveToIntegration).toHaveBeenCalledWith(7, 3);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
    expect(activeModal.close).toHaveBeenCalled();
  });

  it('stays open with Move enabled again when the save fails', async () => {
    const fixture = await open(threeIntegrations);
    flowService.moveToIntegration.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));

    moveButton(fixture)!.click();
    fixture.detectChanges();

    expect(activeModal.close).not.toHaveBeenCalled();
    expect(activeModal.dismiss).not.toHaveBeenCalled();
    expect(moveButton(fixture)!.disabled).toBe(false);
  });

  it('says there is no other Integration and offers only Close', async () => {
    const fixture = await open([{ id: 1, name: 'Default' }]);

    expect(text(fixture)).toContain("There is no other Integration to move Flow 'Orders' to.");
    expect(select(fixture)).toBeNull();
    expect(moveButton(fixture)).toBeNull();
    const buttons = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('.modal-footer button'));
    expect(buttons.map(button => button.textContent!.trim())).toEqual(['Close']);

    buttons[0].click();
    expect(activeModal.dismiss).toHaveBeenCalled();
  });

  describe('a Camel route Flow', () => {
    const withDefault: IIntegration[] = [
      { id: 1, name: 'Default', standalone: true },
      { id: 3, name: 'Shipping' },
      { id: 2, name: 'Billing' },
    ];
    const reason = 'A Camel route Flow is a Standalone Flow: it can only be in the Default Integration.';

    it('can only be moved to the Default Integration, with why', async () => {
      const fixture = await open(withDefault, undefined, { ...rowFlow, editorType: 'route', integrationId: 3 });

      expect(Array.from(select(fixture).options).map(option => [option.textContent!.trim(), option.disabled])).toEqual([
        ['Billing', true],
        ['Default', false],
      ]);
      expect(fixture.componentInstance.integrationId).toBe(1);
      expect(fixture.nativeElement.querySelector('[data-cy="flow-move-route-reason"]').textContent.trim()).toBe(reason);

      moveButton(fixture)!.click();
      expect(flowService.moveToIntegration).toHaveBeenCalledWith(7, 1);
    });

    it("says it can't be moved and offers only Close when it is in the Default Integration", async () => {
      const fixture = await open(withDefault, undefined, { ...rowFlow, editorType: 'route', integrationId: 1 });

      expect(text(fixture)).toContain(`Flow 'Orders' can't be moved. ${reason}`);
      expect(select(fixture)).toBeNull();
      expect(moveButton(fixture)).toBeNull();
      expect(
        Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('.modal-footer button')).map(b => b.textContent!.trim()),
      ).toEqual(['Close']);
    });
  });

  it('says the Integrations could not be loaded and offers only Close when reading them fails', async () => {
    const fixture = await open([], () => throwError(() => new HttpErrorResponse({ status: 500 })));

    expect(text(fixture)).toContain('The Integrations could not be loaded.');
    expect(text(fixture)).not.toContain('Loading Integrations');
    expect(select(fixture)).toBeNull();
    expect(moveButton(fixture)).toBeNull();
    const buttons = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('.modal-footer button'));
    expect(buttons.map(button => button.textContent!.trim())).toEqual(['Close']);
  });
});
