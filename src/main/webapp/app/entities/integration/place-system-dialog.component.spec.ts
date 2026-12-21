import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { ISystem } from 'app/shared/model/integration.model';

import { IntegrationService } from './integration.service';
import { AttachSystem, PlaceSystemDialogComponent } from './place-system-dialog.component';

describe('Place a System dialog', () => {
  const systems: ISystem[] = [
    { id: 1, name: 'CRM', integrations: [] },
    { id: 2, name: 'SAP', integrations: [{ id: 1, name: 'Order process' }] },
    {
      id: 3,
      name: 'Shop',
      integrations: [
        { id: 2, name: 'Invoice process' },
        { id: 3, name: 'Shipping process' },
      ],
    },
  ];

  let activeModal: { close: jest.Mock; dismiss: jest.Mock };
  let integrationService: { querySystems: jest.Mock; deleteSystem: jest.Mock };

  async function open(
    placedIds: number[],
    all: Observable<ISystem[]> = of(systems),
    attach?: AttachSystem,
  ): Promise<ComponentFixture<PlaceSystemDialogComponent>> {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    integrationService = { querySystems: jest.fn(() => all), deleteSystem: jest.fn(() => of(undefined)) };
    TestBed.configureTestingModule({
      providers: [
        { provide: NgbActiveModal, useValue: activeModal },
        { provide: IntegrationService, useValue: integrationService },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(PlaceSystemDialogComponent);
    fixture.componentInstance.placedIds = placedIds;
    fixture.componentInstance.attach = attach;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const options = (fixture: ComponentFixture<PlaceSystemDialogComponent>): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('[data-cy="place-system-option"]'));
  const button = (fixture: ComponentFixture<PlaceSystemDialogComponent>, cy: string): HTMLButtonElement =>
    fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
  const choose = (fixture: ComponentFixture<PlaceSystemDialogComponent>, index: number): void => {
    options(fixture)[index].querySelector('input')!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const text = (fixture: ComponentFixture<PlaceSystemDialogComponent>): string => fixture.nativeElement.textContent.replace(/\s+/g, ' ');

  it('lists the Systems not on this canvas, with the other canvases they are on, and none chosen', async () => {
    const fixture = await open([2]);

    expect(options(fixture).map(option => option.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'CRM',
      'Shop · on Invoice process, Shipping process',
    ]);
    expect(button(fixture, 'place-system-place').disabled).toBe(true);
  });

  it('closes with the System chosen', async () => {
    const fixture = await open([2]);

    choose(fixture, 1);
    button(fixture, 'place-system-place').click();

    expect(activeModal.close).toHaveBeenCalledWith(systems[2]);
  });

  it('closes with "new" for New System', async () => {
    const fixture = await open([]);

    button(fixture, 'place-system-new').click();

    expect(activeModal.close).toHaveBeenCalledWith('new');
  });

  it('says so when there are no Systems yet, or every System is on the canvas, and still offers New System', async () => {
    const empty = await open([], of([]));
    expect(text(empty)).toContain('There are no Systems yet. Create one with New System.');
    expect(button(empty, 'place-system-place')).toBeNull();
    expect(button(empty, 'place-system-new').disabled).toBe(false);
    TestBed.resetTestingModule();

    const full = await open([1, 2, 3]);
    expect(text(full)).toContain('Every System of this Gateway is on this canvas already.');
  });

  describe('attaching a System to a Flow', () => {
    const attach = { title: 'Add a source System to Order intake', action: 'Add' };
    const onCanvas = (fixture: ComponentFixture<PlaceSystemDialogComponent>): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('[data-cy="place-system-on-canvas-option"]'));

    it('offers the Systems on this canvas first, then the others, under its own title and button', async () => {
      const fixture = await open([2], of(systems), attach);

      expect(fixture.nativeElement.querySelector('#place-system-title').textContent.trim()).toBe('Add a source System to Order intake');
      expect(onCanvas(fixture).map(option => option.textContent!.trim())).toEqual(['SAP']);
      expect(options(fixture).map(option => option.querySelector('[data-cy="place-system-name"]')!.textContent)).toEqual(['CRM', 'Shop']);
      expect(text(fixture)).toContain('On this canvas');
      expect(text(fixture)).toContain('Other Systems');
      expect(button(fixture, 'place-system-place').textContent!.trim()).toBe('Add');
    });

    it("closes with a System on this canvas, which can't be deleted here", async () => {
      const fixture = await open([1, 2, 3], of(systems), attach);
      expect(onCanvas(fixture)[0].querySelector('[data-cy="place-system-delete"]')).toBeNull();
      expect(text(fixture)).not.toContain('Every System of this Gateway is on this canvas already.');

      onCanvas(fixture)[1].querySelector('input')!.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      button(fixture, 'place-system-place').click();

      expect(activeModal.close).toHaveBeenCalledWith(systems[1]);
    });

    it('offers no System on this canvas when only placing one', async () => {
      const fixture = await open([2]);

      expect(onCanvas(fixture)).toEqual([]);
      expect(fixture.nativeElement.querySelector('#place-system-title').textContent.trim()).toBe('Place a System');
      expect(button(fixture, 'place-system-place').textContent!.trim()).toBe('Place');
    });
  });

  it('says so when the Systems cannot be read', async () => {
    const fixture = await open(
      [],
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );

    expect(text(fixture)).toContain('The Systems could not be loaded.');
  });

  it('deletes a System after a yes and takes it off the list', async () => {
    const fixture = await open([2]);
    choose(fixture, 0);

    options(fixture)[0].querySelector<HTMLButtonElement>('[data-cy="place-system-delete"]')!.click();
    fixture.detectChanges();
    expect(options(fixture)[0].textContent).toContain('Delete CRM from the Gateway?');
    expect(integrationService.deleteSystem).not.toHaveBeenCalled();

    button(fixture, 'place-system-delete-confirm').click();
    fixture.detectChanges();

    expect(integrationService.deleteSystem).toHaveBeenCalledWith(1);
    expect(options(fixture).map(option => option.querySelector('[data-cy="place-system-name"]')!.textContent)).toEqual(['Shop']);
    expect(button(fixture, 'place-system-place').disabled).toBe(true);
  });

  it('shows why the Gateway refused to delete a System that is placed somewhere, and keeps it', async () => {
    const fixture = await open([2]);
    integrationService.deleteSystem.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 400, error: { detail: 'Shop is on the canvas of Invoice process. Remove it there first.' } }),
      ),
    );

    options(fixture)[1].querySelector<HTMLButtonElement>('[data-cy="place-system-delete"]')!.click();
    fixture.detectChanges();
    button(fixture, 'place-system-delete-confirm').click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-cy="place-system-refusal"]').textContent.trim()).toBe(
      'Shop is on the canvas of Invoice process. Remove it there first.',
    );
    expect(options(fixture).length).toBe(2);
  });
});
