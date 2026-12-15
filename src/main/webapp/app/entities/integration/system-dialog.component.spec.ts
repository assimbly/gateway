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
    Object.assign(fixture.componentInstance, {
      system,
      name: system?.name ?? '',
      description: system?.description ?? '',
      url: system?.url ?? '',
    });
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  async function fill(fixture: ComponentFixture<SystemDialogComponent>, name: string, description: string, url = ''): Promise<void> {
    for (const [cy, value] of [
      ['system-name-field', name],
      ['system-description-field', description],
      ['system-url-field', url],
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

    expect(integrationService.createSystem).toHaveBeenCalledWith({ name: 'SAP', description: null, url: null });
    expect(activeModal.close).toHaveBeenCalledWith({ id: 4, name: 'SAP', description: null, url: null, integrations: [] });
  });

  it('edits a System with its name, description and website', async () => {
    const fixture = await open({ id: 2, name: 'SAP', description: 'Old', url: 'https://old.example.com' });
    expect(fixture.nativeElement.querySelector('.modal-title').textContent.trim()).toBe('Edit System');
    expect(fixture.nativeElement.querySelector('[data-cy="system-name-field"]').value).toBe('SAP');
    expect(fixture.nativeElement.querySelector('[data-cy="system-url-field"]').value).toBe('https://old.example.com');
    await fill(fixture, 'SAP S/4', 'The ERP', ' https://sap.example.com/erp ');

    saveButton(fixture).click();

    expect(integrationService.updateSystem).toHaveBeenCalledWith({
      id: 2,
      name: 'SAP S/4',
      description: 'The ERP',
      url: 'https://sap.example.com/erp',
    });
    expect(integrationService.createSystem).not.toHaveBeenCalled();
  });

  it.each([
    ['a new System', undefined],
    ['an edited System', { id: 2, name: 'SAP' }],
  ])('says %s is for illustration only', async (_, system) => {
    const fixture = await open(system);

    expect(fixture.nativeElement.querySelector('.modal-body p').textContent.replace(/\s+/g, ' ')).toContain(
      'illustration only: it does nothing at runtime.',
    );
  });

  it('offers a website field of at most 2048 characters', async () => {
    const field: HTMLInputElement = (await open()).nativeElement.querySelector('[data-cy="system-url-field"]');

    expect([field.type, field.maxLength, field.placeholder]).toEqual(['url', 2048, 'https://…']);
  });

  it('cannot save a website that is not an http or https url, and says so', async () => {
    const fixture = await open();
    const problem = (): string | undefined => fixture.nativeElement.querySelector('[data-cy="system-url-problem"]')?.textContent.trim();

    for (const url of ['ftp://files.example.com', 'javascript:alert(1)', '/orders', 'www.example.com']) {
      await fill(fixture, 'Shop', '', url);

      expect([url, problem(), saveButton(fixture).disabled]).toEqual([
        url,
        'Enter an http or https url, such as https://www.example.com.',
        true,
      ]);
      expect(fixture.nativeElement.querySelector('[data-cy="system-url-field"]').classList).toContain('is-invalid');
    }
    fixture.componentInstance.save();
    expect(integrationService.createSystem).not.toHaveBeenCalled();

    await fill(fixture, 'Shop', '', 'http://shop.example.com');
    expect([problem(), saveButton(fixture).disabled]).toEqual([undefined, false]);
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
      url: '',
    });
  });
});
