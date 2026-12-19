import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { EventManager } from 'app/core/util/event-manager.service';
import { IIntegration } from 'app/shared/model/integration.model';

import { IntegrationDialogComponent } from './integration-dialog.component';
import { IntegrationService } from './integration.service';

describe('New and Edit Integration dialog', () => {
  let activeModal: { close: jest.Mock; dismiss: jest.Mock };
  let integrationService: { create: jest.Mock; update: jest.Mock };
  let navigate: jest.SpyInstance;

  async function open(setup: Partial<IntegrationDialogComponent> = {}): Promise<ComponentFixture<IntegrationDialogComponent>> {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    integrationService = {
      create: jest.fn(() => of(new HttpResponse<IIntegration>({ body: { id: 12, name: 'Order process' } }))),
      update: jest.fn(() => of(new HttpResponse<IIntegration>({ body: { id: 3, name: 'Order process' } }))),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NgbActiveModal, useValue: activeModal },
        { provide: IntegrationService, useValue: integrationService },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(IntegrationDialogComponent);
    Object.assign(fixture.componentInstance, setup);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  async function fill(fixture: ComponentFixture<IntegrationDialogComponent>, name: string, description: string): Promise<void> {
    const element: HTMLElement = fixture.nativeElement;
    for (const [selector, value] of [
      ['#field_name', name],
      ['#field_description', description],
    ]) {
      const field = element.querySelector<HTMLInputElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const saveButton = (fixture: ComponentFixture<IntegrationDialogComponent>): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]');

  it('sends only the name and description of a new Integration, so it takes over the Gateway settings', async () => {
    const fixture = await open();
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    await fill(fixture, '  Order process ', 'Orders from the webshop');

    saveButton(fixture).click();

    expect(integrationService.create).toHaveBeenCalledWith({ name: 'Order process', description: 'Orders from the webshop' });
    expect(activeModal.close).toHaveBeenCalledWith(true);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'integrationListModification' }));
  });

  it('opens the new Integration once it is made', async () => {
    const fixture = await open();
    await fill(fixture, 'Order process', '');

    saveButton(fixture).click();

    expect(activeModal.close).toHaveBeenCalledWith(true);
    expect(navigate).toHaveBeenCalledWith(['/integrations', 12]);
  });

  it('only closes when the Gateway answers a new Integration without its id', async () => {
    const fixture = await open();
    integrationService.create.mockReturnValue(of(new HttpResponse({})));
    await fill(fixture, 'Order process', '');

    saveButton(fixture).click();

    expect(activeModal.close).toHaveBeenCalledWith(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('sends only the name and a blank description as none, also when the Gateway has no Integration yet', async () => {
    const fixture = await open();
    expect(fixture.nativeElement.querySelector('#field_id')).toBeNull();
    await fill(fixture, 'Order process', '');

    saveButton(fixture).click();

    expect(integrationService.create).toHaveBeenCalledWith({ name: 'Order process', description: null });
  });

  it('sends the whole Integration with the new name and description, as the Gateway replaces every field', async () => {
    const integration: IIntegration = { id: 3, name: 'Orders', description: 'Old', stage: 'TEST' as never, environmentName: 'Test1' };
    const fixture = await open({ integration });
    expect(fixture.nativeElement.querySelector('#field_name').value).toBe('Orders');
    const id: HTMLInputElement = fixture.nativeElement.querySelector('#field_id');
    expect(id.value).toBe('3');
    expect(id.readOnly).toBe(true);
    await fill(fixture, 'Order process', 'New');

    saveButton(fixture).click();

    expect(integrationService.update).toHaveBeenCalledWith({ ...integration, name: 'Order process', description: 'New' });
    expect(integrationService.create).not.toHaveBeenCalled();
    // An edited Integration stays where the user edited it.
    expect(activeModal.close).toHaveBeenCalledWith(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('puts the focus on the name when it opens', async () => {
    const fixture = await open();

    expect(fixture.nativeElement.querySelector('#field_name').hasAttribute('ngbAutofocus')).toBe(true);
  });

  it('cannot save a blank name', async () => {
    const fixture = await open();
    await fill(fixture, '   ', 'Orders');

    expect(saveButton(fixture).disabled).toBe(true);
    fixture.componentInstance.save();
    expect(integrationService.create).not.toHaveBeenCalled();
  });

  it('stays open and says why the Gateway refused the Integration', async () => {
    const fixture = await open();
    integrationService.create.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The name is too long.' } })),
    );
    await fill(fixture, 'Order process', '');

    saveButton(fixture).click();
    fixture.detectChanges();

    expect(activeModal.close).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent.trim()).toBe('The name is too long.');
    expect(saveButton(fixture).disabled).toBe(false);
  });
});
