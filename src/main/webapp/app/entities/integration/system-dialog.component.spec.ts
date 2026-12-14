import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal, NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { ISystem } from 'app/shared/model/integration.model';

import { IntegrationService } from './integration.service';
import { SystemDialogComponent, openSystemDialog } from './system-dialog.component';

describe('New and Edit System dialog', () => {
  let activeModal: { close: jest.Mock; dismiss: jest.Mock };
  let integrationService: { createSystem: jest.Mock; updateSystem: jest.Mock };

  async function open(system?: ISystem): Promise<ComponentFixture<SystemDialogComponent>> {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    integrationService = {
      createSystem: jest.fn((body: ISystem) => of({ ...body, id: 4, integrations: [] })),
      updateSystem: jest.fn((body: ISystem) => of({ ...body, integrations: [] })),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: NgbActiveModal, useValue: activeModal },
        { provide: IntegrationService, useValue: integrationService },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(SystemDialogComponent);
    Object.assign(fixture.componentInstance, { system, name: system?.name ?? '', description: system?.description ?? '' });
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  async function fill(fixture: ComponentFixture<SystemDialogComponent>, name: string, description: string): Promise<void> {
    for (const [cy, value] of [
      ['system-name-field', name],
      ['system-description-field', description],
    ]) {
      const field = fixture.nativeElement.querySelector(`[data-cy="${cy}"]`) as HTMLInputElement;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const saveButton = (fixture: ComponentFixture<SystemDialogComponent>): HTMLButtonElement =>
    fixture.nativeElement.querySelector('[data-cy="system-dialog-save"]');

  it('creates a System with a trimmed name and a blank description as none, and closes with it', async () => {
    const fixture = await open();
    expect(fixture.nativeElement.querySelector('.modal-title').textContent.trim()).toBe('New System');
    await fill(fixture, '  SAP ', '  ');

    saveButton(fixture).click();

    expect(integrationService.createSystem).toHaveBeenCalledWith({ name: 'SAP', description: null });
    expect(activeModal.close).toHaveBeenCalledWith({ id: 4, name: 'SAP', description: null, integrations: [] });
  });

  it('edits a System with its name and description', async () => {
    const fixture = await open({ id: 2, name: 'SAP', description: 'Old' });
    expect(fixture.nativeElement.querySelector('.modal-title').textContent.trim()).toBe('Edit System');
    expect(fixture.nativeElement.querySelector('[data-cy="system-name-field"]').value).toBe('SAP');
    await fill(fixture, 'SAP S/4', 'The ERP');

    saveButton(fixture).click();

    expect(integrationService.updateSystem).toHaveBeenCalledWith({ id: 2, name: 'SAP S/4', description: 'The ERP' });
    expect(integrationService.createSystem).not.toHaveBeenCalled();
  });

  it('cannot save without a name', async () => {
    const fixture = await open();
    await fill(fixture, '   ', 'x');

    expect(saveButton(fixture).disabled).toBe(true);
    fixture.componentInstance.save();
    expect(integrationService.createSystem).not.toHaveBeenCalled();
  });

  it('stays open and shows why the Gateway refused the System', async () => {
    const fixture = await open();
    integrationService.createSystem.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'There is already a System named "SAP".' } })),
    );
    await fill(fixture, 'sap', '');

    saveButton(fixture).click();
    fixture.detectChanges();

    expect(activeModal.close).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-cy="system-dialog-refusal"]').textContent.trim()).toBe(
      'There is already a System named "SAP".',
    );
    expect(saveButton(fixture).disabled).toBe(false);
  });

  it('resolves with the stored System, or undefined on Cancel', async () => {
    const modal = { open: jest.fn() };
    modal.open.mockReturnValueOnce({ componentInstance: {}, result: Promise.resolve({ id: 4, name: 'SAP' }) } as NgbModalRef);
    modal.open.mockReturnValueOnce({ componentInstance: {}, result: Promise.reject(new Error('cancel')) } as NgbModalRef);

    expect(await openSystemDialog(modal as unknown as NgbModal)).toEqual({ id: 4, name: 'SAP' });
    expect(await openSystemDialog(modal as unknown as NgbModal, { id: 4, name: 'SAP' })).toBeUndefined();
    expect(modal.open.mock.results[1].value.componentInstance).toEqual({
      system: { id: 4, name: 'SAP' },
      name: 'SAP',
      description: '',
    });
  });
});
