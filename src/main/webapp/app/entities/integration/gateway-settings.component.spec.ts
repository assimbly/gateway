import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { EventManager } from 'app/core/util/event-manager.service';
import { IGatewaySettings } from 'app/shared/model/integration.model';

import { GatewaySettingsComponent } from './gateway-settings.component';
import { IntegrationService } from './integration.service';

describe('Administration → Gateway settings', () => {
  const loaded = {
    type: 'FULL',
    stage: 'TEST',
    environmentName: 'Test1',
    connectorType: 'CAMEL',
    defaultFromComponentType: 'file',
    defaultToComponentType: 'file',
    defaultErrorComponentType: 'file',
  } as IGatewaySettings;
  let integrationService: Record<'getGatewaySettings' | 'saveGatewaySettings' | 'stop' | 'start', jest.Mock>;

  async function open(): Promise<ComponentFixture<GatewaySettingsComponent>> {
    integrationService = {
      getGatewaySettings: jest.fn(() => of({ ...loaded })),
      saveGatewaySettings: jest.fn(settings => of(settings)),
      stop: jest.fn(() => of(new HttpResponse({ body: 'stopped' }))),
      start: jest.fn(() => of(new HttpResponse({ body: 'started' }))),
    };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: IntegrationService, useValue: integrationService }] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(GatewaySettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => TestBed.inject(NgbModal).dismissAll());

  const field = <T extends HTMLElement>(fixture: ComponentFixture<GatewaySettingsComponent>, id: string): T =>
    fixture.nativeElement.querySelector(`#${id}`);
  const selected = (fixture: ComponentFixture<GatewaySettingsComponent>, id: string): string => {
    const select = field<HTMLSelectElement>(fixture, id);
    return select.options[select.selectedIndex].textContent!.trim();
  };
  const save = async (fixture: ComponentFixture<GatewaySettingsComponent>): Promise<void> => {
    field<HTMLButtonElement>(fixture, 'save-gateway-settings').click();
    fixture.detectChanges();
    await fixture.whenStable();
  };

  it('shows the loaded settings', async () => {
    const fixture = await open();

    const type = field<HTMLInputElement>(fixture, 'field_type');
    expect(type.value).toBe('Full');
    expect(type.readOnly).toBe(true);
    expect(field<HTMLInputElement>(fixture, 'field_environmentName').value).toBe('Test1');
    expect(selected(fixture, 'field_stage')).toBe('Test');
    expect(selected(fixture, 'field_defaultFromComponentType')).toBe('file');
    expect(selected(fixture, 'field_defaultErrorComponentType')).toBe('file');
  });

  it('saves all seven values, the type and connector type as loaded', async () => {
    const fixture = await open();
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    const environmentName = field<HTMLInputElement>(fixture, 'field_environmentName');
    environmentName.value = 'Test2';
    environmentName.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    await save(fixture);

    expect(integrationService.saveGatewaySettings).toHaveBeenCalledWith({ ...loaded, environmentName: 'Test2' });
    expect(fixture.nativeElement.textContent).toContain('Gateway settings saved.');
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'integrationListModification' }));
  });

  it('says why the Gateway refused the settings', async () => {
    const fixture = await open();
    const detail = 'The Gateway settings need both a type and a stage.';
    integrationService.saveGatewaySettings.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { detail } })));

    await save(fixture);

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent.trim()).toBe(detail);
    expect(fixture.nativeElement.textContent).not.toContain('Gateway settings saved.');
  });

  it('restarts the Gateway, stopping it and then starting it, once confirmed', async () => {
    const fixture = await open();
    fixture.nativeElement.querySelector('button[title^="Restarts the Gateway"]').click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('Are you sure? This restarts the Gateway and stops all its Flows while it restarts.');
    expect(integrationService.stop).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('#restart-gateway')!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(integrationService.stop).toHaveBeenCalled();
    expect(integrationService.start).toHaveBeenCalled();
    expect(integrationService.stop.mock.invocationCallOrder[0]).toBeLessThan(integrationService.start.mock.invocationCallOrder[0]);
    expect(document.querySelector('[data-cy="restart-message"]')?.textContent?.trim()).toBe('The Gateway has restarted.');
  });
});
