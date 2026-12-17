import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, Subject, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { EventManager } from 'app/core/util/event-manager.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

import { IntegrationService } from './integration.service';
import { MoveFlowHereDialogComponent } from './move-flow-here-dialog.component';

describe('Move a Flow here dialog', () => {
  const integrations: IIntegration[] = [
    { id: 1, name: 'Order process' },
    { id: 2, name: 'Invoice process' },
    { id: 3, name: 'Shipping process' },
  ];
  const flows: IFlow[] = [
    { id: 10, name: 'Order intake', integrationId: 1 },
    { id: 30, name: 'Ship order', integrationId: 3 },
    { id: 20, name: 'Invoice archive', integrationId: 2 },
    { id: 21, name: 'Book invoice', integrationId: 2 },
  ];

  let activeModal: { close: jest.Mock; dismiss: jest.Mock };
  let flowService: { query: jest.Mock; moveToIntegration: jest.Mock };

  async function open(
    shown: IFlow[],
    query: () => Observable<HttpResponse<IFlow[]>> = () => of(new HttpResponse({ body: shown })),
    integration = integrations[0],
  ): Promise<ComponentFixture<MoveFlowHereDialogComponent>> {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    flowService = { query: jest.fn(query), moveToIntegration: jest.fn(() => of(new HttpResponse({}))) };
    TestBed.configureTestingModule({
      providers: [
        { provide: NgbActiveModal, useValue: activeModal },
        { provide: FlowService, useValue: flowService },
        { provide: IntegrationService, useValue: { query: () => of(new HttpResponse({ body: integrations })) } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(MoveFlowHereDialogComponent);
    fixture.componentInstance.integration = integration;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const select = (fixture: ComponentFixture<MoveFlowHereDialogComponent>): HTMLSelectElement =>
    fixture.nativeElement.querySelector('#field_flow');
  const moveButton = (fixture: ComponentFixture<MoveFlowHereDialogComponent>): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector('#jhi-confirm-move-flow-here');
  const footer = (fixture: ComponentFixture<MoveFlowHereDialogComponent>): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.modal-footer button'));
  const text = (fixture: ComponentFixture<MoveFlowHereDialogComponent>): string => fixture.nativeElement.textContent;
  const choose = (fixture: ComponentFixture<MoveFlowHereDialogComponent>, index: number): void => {
    select(fixture).selectedIndex = index;
    select(fixture).dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  it('offers only the Flows of the other Integrations, by name, each with its Integration, with none chosen', async () => {
    const fixture = await open(flows);

    expect(flowService.query).toHaveBeenCalledWith({ page: 0, size: 1000 });
    expect(Array.from(select(fixture).options).map(option => option.textContent!.trim())).toEqual([
      'Choose a Flow…',
      'Book invoice · in Invoice process',
      'Invoice archive · in Invoice process',
      'Ship order · in Shipping process',
    ]);
    expect(select(fixture).selectedIndex).toBe(0);
    expect(select(fixture).options[0].disabled).toBe(true);
    expect(fixture.componentInstance.flowId()).toBeUndefined();
    expect(text(fixture)).toContain("Move a Flow of another Integration into Integration 'Order process'.");
    expect(moveButton(fixture)!.disabled).toBe(true);
    expect(footer(fixture).map(button => button.textContent!.trim())).toEqual(['Cancel', 'Move']);
    expect(fixture.nativeElement.querySelector('[data-cy="move-flow-here-route-reason"]')).toBeNull();
  });

  describe('a Camel route Flow', () => {
    const route: IFlow = { id: 22, name: 'Invoice route', editorType: 'route', integrationId: 2 };
    const reason = (fixture: ComponentFixture<MoveFlowHereDialogComponent>): string | undefined =>
      fixture.nativeElement.querySelector('[data-cy="move-flow-here-route-reason"]')?.textContent.trim();

    it('is shown but cannot be chosen outside the Default Integration, with why', async () => {
      const fixture = await open([...flows, route]);

      const options = Array.from(select(fixture).options);
      expect(options.map(option => [option.textContent!.trim(), option.disabled])).toEqual([
        ['Choose a Flow…', true],
        ['Book invoice · in Invoice process', false],
        ['Invoice archive · in Invoice process', false],
        ['Invoice route · in Invoice process', true],
        ['Ship order · in Shipping process', false],
      ]);
      expect(reason(fixture)).toBe('A Camel route Flow is a Standalone Flow: it can only be in the Default Integration.');
    });

    it('can be moved into the Default Integration', async () => {
      const fixture = await open([...flows, route], undefined, { id: 1, name: 'Default', standalone: true });

      expect(Array.from(select(fixture).options).some(option => option.disabled && option.textContent!.includes('Invoice route'))).toBe(
        false,
      );
      expect(reason(fixture)).toBeUndefined();
      choose(fixture, 3);
      moveButton(fixture)!.click();

      expect(flowService.moveToIntegration).toHaveBeenCalledWith(22, 1);
    });
  });

  it('moves the focus to the Flow choice once the Flows are read', async () => {
    const read = new Subject<HttpResponse<IFlow[]>>();
    const fixture = await open([], () => read);
    const close: HTMLButtonElement = fixture.nativeElement.querySelector('.btn-close');
    close.focus();
    expect(text(fixture)).toContain('Loading Flows…');

    read.next(new HttpResponse({ body: flows }));
    read.complete();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.activeElement).toBe(select(fixture));
  });

  it('moves the chosen Flow into this Integration at once, then reloads the Flows list and closes', async () => {
    const fixture = await open(flows);
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');

    choose(fixture, 3);
    expect(moveButton(fixture)!.disabled).toBe(false);
    moveButton(fixture)!.click();

    expect(flowService.moveToIntegration).toHaveBeenCalledWith(30, 1);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
    expect(activeModal.close).toHaveBeenCalledWith(true);
  });

  it('stays open with Move enabled again when the move fails', async () => {
    const fixture = await open(flows);
    flowService.moveToIntegration.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    choose(fixture, 1);

    moveButton(fixture)!.click();
    fixture.detectChanges();

    expect(activeModal.close).not.toHaveBeenCalled();
    expect(activeModal.dismiss).not.toHaveBeenCalled();
    expect(moveButton(fixture)!.disabled).toBe(false);
  });

  it('dismisses on Cancel without moving', async () => {
    const fixture = await open(flows);

    footer(fixture)[0].click();

    expect(activeModal.dismiss).toHaveBeenCalled();
    expect(flowService.moveToIntegration).not.toHaveBeenCalled();
  });

  it('says there is no Flow in another Integration and offers only Close', async () => {
    const fixture = await open([flows[0]]);

    expect(text(fixture)).toContain("There is no Flow in another Integration to move into Integration 'Order process'.");
    expect(select(fixture)).toBeNull();
    expect(moveButton(fixture)).toBeNull();
    expect(footer(fixture).map(button => button.textContent!.trim())).toEqual(['Close']);

    footer(fixture)[0].click();
    expect(activeModal.dismiss).toHaveBeenCalled();
  });

  it('says the Flows could not be loaded and offers only Close when reading them fails', async () => {
    const fixture = await open([], () => throwError(() => new HttpErrorResponse({ status: 500 })));

    expect(text(fixture)).toContain('The Flows could not be loaded.');
    expect(text(fixture)).not.toContain('Loading Flows');
    expect(select(fixture)).toBeNull();
    expect(moveButton(fixture)).toBeNull();
    expect(footer(fixture).map(button => button.textContent!.trim())).toEqual(['Close']);
  });
});
