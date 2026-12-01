import { HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';

import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { IBroker } from 'app/shared/model/broker.model';

import { BrokerUpdateComponent } from './broker-update.component';
import { BrokerService } from './broker.service';

describe('Broker editor', () => {
  let brokerService: { update: jest.Mock; create: jest.Mock; getBrokerConfiguration: jest.Mock; setBrokerConfiguration: jest.Mock };
  let open: jest.SpyInstance;
  /** Going to the Brokers, as Cancel and a finished Save do. */
  let back: jest.SpyInstance;
  /** What the user answers in the Unsaved changes dialog. */
  let answer: string | undefined;

  async function edit(broker: IBroker): Promise<ComponentFixture<BrokerUpdateComponent>> {
    brokerService = {
      update: jest.fn(() => of(new HttpResponse({ body: broker }))),
      create: jest.fn(() => of(new HttpResponse({ body: { ...broker, id: 7 } }))),
      getBrokerConfiguration: jest.fn(() => of(new HttpResponse({ body: '<configuration/>' }))),
      setBrokerConfiguration: jest.fn(() => of(new HttpResponse({ body: 'ok' }))),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { data: of({ broker }) } },
        { provide: BrokerService, useValue: brokerService },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    answer = undefined;
    back = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BrokerUpdateComponent);
    // The editor imports NgbModule, which gives it a modal service of its own.
    open = jest
      .spyOn(fixture.debugElement.injector.get(NgbModal), 'open')
      .mockImplementation(
        () => ({ componentInstance: {}, result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')) }) as NgbModalRef,
      );
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const embedded = (): IBroker => ({ id: 3, name: 'default', type: 'artemis', configurationType: 'embedded', autoStart: true });

  function rename(fixture: ComponentFixture<BrokerUpdateComponent>, name: string): void {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('#field_name');
    input.value = name;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  afterEach(() => jest.restoreAllMocks());

  it('leaves at once without changes, and asks with changes, as the Flow and API editors do', async () => {
    const fixture = await edit(embedded());
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
    expect(open).not.toHaveBeenCalled();

    rename(fixture, 'orders');
    answer = 'stay';
    expect(await fixture.componentInstance.canDeactivate()).toBe(false);
    expect(open.mock.results[0].value.componentInstance).toEqual(
      expect.objectContaining({ title: 'Unsaved changes', message: 'This Broker has changes that are not saved yet.' }),
    );

    answer = 'leave';
    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
    expect(brokerService.update).not.toHaveBeenCalled();
  });

  it('saves the Broker first with Save and leave, and stays when it cannot be saved', async () => {
    const fixture = await edit(embedded());
    rename(fixture, 'orders');
    answer = 'save';

    brokerService.update.mockReturnValueOnce(throwError(() => new Error('down')));
    expect(await fixture.componentInstance.canDeactivate()).toBe(false);
    expect(fixture.componentInstance.isSaving).toBe(false);

    expect(await fixture.componentInstance.canDeactivate()).toBe(true);
    expect(brokerService.update).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3, name: 'orders' }));
    expect(fixture.componentInstance.hasUnsavedChanges).toBe(false);
    // the navigation that asked goes on by itself
    expect(back).not.toHaveBeenCalled();
  });

  it('lets the browser ask before a reload with unsaved changes', async () => {
    const fixture = await edit(embedded());
    const unchanged = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unchanged);
    expect(unchanged.defaultPrevented).toBe(false);

    rename(fixture, 'orders');
    const changed = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(changed);
    expect(changed.defaultPrevented).toBe(true);
  });

  it('has Auto start as a switch, as a Flow has, and saves it as true or false', async () => {
    const fixture = await edit(embedded());
    const autoStart: HTMLInputElement = fixture.nativeElement.querySelector('#field_autoStart');
    expect({ role: autoStart.getAttribute('role'), checked: autoStart.checked }).toEqual({ role: 'switch', checked: true });

    autoStart.click();
    fixture.detectChanges();
    fixture.componentInstance.save();

    expect(brokerService.update).toHaveBeenCalledWith(expect.objectContaining({ autoStart: false }));
    expect(back).toHaveBeenCalledWith(['/broker']);
  });

  it('shows a saved configuration file without counting it as a change', async () => {
    const fixture = await edit({ ...embedded(), configurationType: 'file' });

    expect(brokerService.getBrokerConfiguration).toHaveBeenCalledWith(3, 'artemis');
    expect(fixture.componentInstance.brokerConfiguration).toBe('<configuration/>');
    expect(fixture.componentInstance.hasUnsavedChanges).toBe(false);
  });

  it('saves a new Broker once, also when its configuration file is refused at first', async () => {
    const fixture = await edit({ name: 'default' });
    brokerService.setBrokerConfiguration.mockReturnValueOnce(throwError(() => new Error('not valid XML')));

    fixture.componentInstance.save();
    expect(back).not.toHaveBeenCalled();
    expect(fixture.componentInstance.isSaving).toBe(false);

    fixture.componentInstance.save();
    expect(brokerService.create).toHaveBeenCalledTimes(1);
    expect(brokerService.update).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
    expect(brokerService.setBrokerConfiguration).toHaveBeenLastCalledWith(7, 'artemis', 'file', expect.any(String));
    expect(back).toHaveBeenCalledTimes(1);
  });
});
