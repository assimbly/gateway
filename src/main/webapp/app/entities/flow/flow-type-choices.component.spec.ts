import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { IIntegration } from 'app/shared/model/integration.model';

import { FlowTypeChoicesComponent } from './flow-type-choices.component';

describe('Flow type choices', () => {
  const orders: IIntegration = { id: 1, name: 'order process' };
  const invoices: IIntegration = { id: 2, name: 'Invoice process' };

  function render(integrations: IIntegration[], integrationId?: number, returnTo?: string): ComponentFixture<FlowTypeChoicesComponent> {
    TestBed.configureTestingModule({ imports: [FlowTypeChoicesComponent], providers: [provideRouter([])] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(FlowTypeChoicesComponent);
    fixture.componentRef.setInput('integrations', integrations);
    fixture.componentRef.setInput('integrationId', integrationId);
    fixture.componentRef.setInput('returnTo', returnTo);
    fixture.detectChanges();
    return fixture;
  }

  const select = (fixture: ComponentFixture<FlowTypeChoicesComponent>): HTMLSelectElement | null =>
    fixture.nativeElement.querySelector('select');
  const links = (fixture: ComponentFixture<FlowTypeChoicesComponent>): string[] =>
    Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('a')).map(link => link.getAttribute('href')!);

  it('asks for the Integration, sorted by name, and preselects the given one', () => {
    const fixture = render([orders, invoices], 1);
    const label: HTMLLabelElement = fixture.nativeElement.querySelector('.flow-integration label');

    expect(label.textContent!.trim()).toBe('Integration');
    expect(label.htmlFor).toBe(select(fixture)!.id);
    expect(Array.from(select(fixture)!.options).map(option => option.textContent!.trim())).toEqual(['Invoice process', 'order process']);
    expect(select(fixture)!.value).toBe('1');
  });

  it('preselects the first Integration as given without a preselection, or with one that no longer exists', () => {
    expect(select(render([orders, invoices]))!.value).toBe('1');

    TestBed.resetTestingModule();
    expect(select(render([invoices, orders], 7))!.value).toBe('2');
  });

  it('opens the editor in the chosen Integration from every card and example, also after another is picked, but not the API designer', () => {
    const fixture = render([orders, invoices], 2);

    expect(links(fixture)).toEqual([
      '/flow/editor?mode=edit&editor=flow&integration=2',
      '/flow/editor?mode=edit&editor=flow&template=mapper&integration=2',
      '/flow/editor?mode=edit&editor=route&integration=2',
      '/flow/editor?mode=edit&editor=script&integration=2',
      '/rest-apis/new',
      '/flow/editor?mode=edit&editor=flow&template=folder-to-folder&integration=2',
      '/flow/editor?mode=edit&editor=flow&template=scheduled-http-poll&integration=2',
      '/flow/editor?mode=edit&editor=flow&template=route-by-content&integration=2',
    ]);

    select(fixture)!.value = '1';
    select(fixture)!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(links(fixture).filter(link => link.includes('integration=1')).length).toBe(7);
    expect(links(fixture)).toContain('/rest-apis/new');
  });

  it('neither asks for nor passes an Integration when there is only one', () => {
    const fixture = render([orders], 1);

    expect(select(fixture)).toBeNull();
    expect(links(fixture).filter(link => link.includes('integration'))).toEqual([]);
  });

  it('leads the editor of the new Flow back to where it was added from, from every card and example but the API designer', () => {
    const fixture = render([orders, invoices], 2, '/integrations/2');

    expect(links(fixture)).toEqual([
      '/flow/editor?mode=edit&editor=flow&integration=2&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=mapper&integration=2&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=route&integration=2&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=script&integration=2&returnTo=%2Fintegrations%2F2',
      '/rest-apis/new',
      '/flow/editor?mode=edit&editor=flow&template=folder-to-folder&integration=2&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=scheduled-http-poll&integration=2&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=route-by-content&integration=2&returnTo=%2Fintegrations%2F2',
    ]);
  });

  it('starts the new Flow or API with the name typed above the cards, and passes none while it is blank', () => {
    const fixture = render([orders], 1);
    const name: HTMLInputElement = fixture.nativeElement.querySelector('[data-cy="new-flow-name"]');

    expect(fixture.nativeElement.querySelector(`label[for="${name.id}"]`).textContent.trim()).toBe('Name');
    expect(links(fixture).filter(link => link.includes('name='))).toEqual([]);

    name.value = '  Orders to ERP ';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(links(fixture).slice(0, 6)).toEqual([
      '/flow/editor?mode=edit&editor=flow&name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=flow&template=mapper&name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=route&name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=script&name=Orders%20to%20ERP',
      '/rest-apis/new?name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=flow&template=folder-to-folder&name=Orders%20to%20ERP',
    ]);
  });

  it('offers no way back without a return path', () => {
    expect(links(render([orders, invoices], 2)).filter(link => link.includes('returnTo'))).toEqual([]);
  });
});
