import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import { FlowTypeChoicesComponent } from './flow-type-choices.component';

describe('Flow type choices', () => {
  function render(returnTo?: string): ComponentFixture<FlowTypeChoicesComponent> {
    TestBed.configureTestingModule({ imports: [FlowTypeChoicesComponent], providers: [provideRouter([])] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(FlowTypeChoicesComponent);
    fixture.componentRef.setInput('returnTo', returnTo);
    fixture.detectChanges();
    return fixture;
  }

  const links = (fixture: ComponentFixture<FlowTypeChoicesComponent>): string[] =>
    Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('a')).map(link => link.getAttribute('href')!);

  it('offers Visual on its own as the Flow, and API, Mapper, Script and Camel route apart as the specialized ones', () => {
    const fixture = render();
    const groups = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.flow-type-group')).map(group => {
      const heading: HTMLElement = group.querySelector('h2')!;
      expect(group.getAttribute('aria-labelledby')).toBe(heading.id);
      return [
        heading.textContent!.trim(),
        Array.from<HTMLElement>(group.querySelectorAll('.flow-type-choice__title')).map(title => title.textContent!.trim()),
      ];
    });

    expect(groups).toEqual([
      ['Flow', ['Visual']],
      ['Specialized', ['API', 'Mapper', 'Script', 'Camel route']],
    ]);
  });

  it('asks for no Integration and passes none to the editor: the new Flow is a Standalone Flow', () => {
    const fixture = render();

    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    expect(links(fixture)).toEqual([
      '/flow/editor?mode=edit&editor=flow',
      '/rest-apis/new',
      '/flow/editor?mode=edit&editor=flow&template=mapper',
      '/flow/editor?mode=edit&editor=flow&template=script',
      '/flow/editor?mode=edit&editor=route',
      '/flow/editor?mode=edit&editor=flow&template=folder-to-folder',
      '/flow/editor?mode=edit&editor=flow&template=scheduled-http-poll',
      '/flow/editor?mode=edit&editor=flow&template=route-by-content',
    ]);
  });

  it('leads the editor of the new Flow back to where it was added from, from every card and example but the API designer', () => {
    const fixture = render('/integrations/2');

    expect(links(fixture)).toEqual([
      '/flow/editor?mode=edit&editor=flow&returnTo=%2Fintegrations%2F2',
      '/rest-apis/new',
      '/flow/editor?mode=edit&editor=flow&template=mapper&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=script&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=route&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=folder-to-folder&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=scheduled-http-poll&returnTo=%2Fintegrations%2F2',
      '/flow/editor?mode=edit&editor=flow&template=route-by-content&returnTo=%2Fintegrations%2F2',
    ]);
  });

  it('starts the new Flow or API with the name typed above the cards, and passes none while it is blank', () => {
    const fixture = render();
    const name: HTMLInputElement = fixture.nativeElement.querySelector('[data-cy="new-flow-name"]');

    expect(fixture.nativeElement.querySelector(`label[for="${name.id}"]`).textContent.trim()).toBe('Name');
    expect(links(fixture).filter(link => link.includes('name='))).toEqual([]);

    name.value = '  Orders to ERP ';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(links(fixture).slice(0, 6)).toEqual([
      '/flow/editor?mode=edit&editor=flow&name=Orders%20to%20ERP',
      '/rest-apis/new?name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=flow&template=mapper&name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=flow&template=script&name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=route&name=Orders%20to%20ERP',
      '/flow/editor?mode=edit&editor=flow&template=folder-to-folder&name=Orders%20to%20ERP',
    ]);
  });
});
