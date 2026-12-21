import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { faArrowUpRightFromSquare, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
import { of, throwError } from 'rxjs';

import { starterScript } from 'app/entities/script/script-language';
import { IScript } from 'app/entities/script/script.model';
import { ScriptService } from 'app/entities/script/script.service';

import { ScriptStepSelection } from './code-step';
import { ScriptStepEditorComponent } from './script-step-editor.component';

describe('ScriptStepEditorComponent', () => {
  const scripts: IScript[] = [
    { id: 3, name: 'Shout', language: 'groovy', content: 'body.toUpperCase()', description: 'Makes the body loud.' },
    { id: 4, name: 'Orders Groovy', language: 'groovy', content: 'body' },
    { id: 5, name: 'Orders to XML', language: 'xslt', content: '<xsl:stylesheet/>' },
  ];
  const create = jest.fn();

  let fixture: ComponentFixture<ScriptStepEditorComponent>;
  let component: ScriptStepEditorComponent;
  let selections: ScriptStepSelection[];
  let created: IScript[];

  const element = <T extends HTMLElement>(cy: string): T | null => fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
  const show = (inputs: Record<string, unknown>): void => {
    Object.entries({ language: 'groovy', scripts, ...inputs }).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    create.mockReset();
    await TestBed.configureTestingModule({
      imports: [ScriptStepEditorComponent],
      providers: [provideRouter([]), { provide: ScriptService, useValue: { create } }],
    }).compileComponents();
    TestBed.inject(FaIconLibrary).addIcons(faArrowUpRightFromSquare, faPlus, faTrash);

    fixture = TestBed.createComponent(ScriptStepEditorComponent);
    component = fixture.componentInstance;
    selections = [];
    created = [];
    component.selectionChange.subscribe(selection => selections.push(selection));
    component.created.subscribe(script => created.push(script));
  });

  it('offers only the Scripts of the Step’s language, by name, with the one the Step uses selected', () => {
    show({ uri: 'Shout', options: 'scriptId=3' });

    const select = element<HTMLSelectElement>('script-step-select')!;
    expect(Array.from(select.options).map(option => option.textContent!.trim())).toEqual(['Choose a Script…', 'Orders Groovy', 'Shout']);
    expect(select.value).toBe('3');
    expect(element('script-missing-warning')).toBeNull();
  });

  it('writes the chosen Script to the Step as a Mapper Step refers to its Mapper: its name and its id', () => {
    show({ uri: '', options: '' });
    const select = element<HTMLSelectElement>('script-step-select')!;

    select.value = '4';
    select.dispatchEvent(new Event('change'));
    select.value = '';
    select.dispatchEvent(new Event('change'));

    expect(selections).toEqual([
      { uri: 'Orders Groovy', options: 'scriptId=4' },
      { uri: '', options: '' },
    ]);
  });

  it('says what a code Step does while it has no Script', () => {
    show({ uri: '', options: '' });

    expect(element('script-step-hint')?.textContent).toContain('A code Step runs the Script chosen here');
    expect(element('open-script-editor')).toBeNull();
  });

  it('says so when the Script the Step uses no longer exists, and keeps it until another is chosen', () => {
    show({ uri: 'Deleted script', options: 'scriptId=99' });

    expect(element('script-missing-warning')?.textContent).toContain('Deleted script');
    expect(element<HTMLSelectElement>('script-step-select')!.value).toBe('');
    expect(selections).toEqual([]);
  });

  it('calls the Step’s Script unknown, not gone, when the Scripts could not be loaded', () => {
    show({ uri: 'Shout', options: 'scriptId=3', scripts: [], scriptsLoaded: false });

    expect(element('scripts-not-loaded')).not.toBeNull();
    expect(element('script-missing-warning')).toBeNull();
    expect(selections).toEqual([]);
  });

  it('opens the Script editor with the saved Flow, which its path leads back to', () => {
    show({ uri: 'Shout', options: 'scriptId=3', flowId: 7 });

    const link = element<HTMLAnchorElement>('open-script-editor')!;
    expect(link.textContent!.trim()).toBe('Open Script editor');
    expect(link.getAttribute('href')).toBe('/scripts/3?flow=7');
  });

  it('opens the Script editor of a new Flow without a Flow', () => {
    show({ uri: 'Shout', options: 'scriptId=3' });

    expect(element('open-script-editor')!.getAttribute('href')).toBe('/scripts/3');
  });

  describe('New script', () => {
    it('makes a Script named after the Flow and the language, with the starter, and selects it', () => {
      const saved: IScript = { id: 8, name: 'Invoices JavaScript', language: 'javascript', content: starterScript('javascript') };
      create.mockReturnValue(of(saved));
      show({ language: 'javascript', flowName: 'Invoices', uri: '', options: '' });

      element<HTMLButtonElement>('new-script')!.click();

      expect(element('new-script')!.textContent!.trim()).toBe('New script');
      expect(create).toHaveBeenCalledWith({ name: 'Invoices JavaScript', language: 'javascript', content: starterScript('javascript') });
      expect(created).toEqual([saved]);
      expect(selections).toEqual([{ uri: 'Invoices JavaScript', options: 'scriptId=8' }]);
    });

    it('numbers the name when a Script of any language has it already, whatever the case', () => {
      create.mockReturnValue(of({ id: 9, name: 'Orders Groovy 3', language: 'groovy', content: '' }));
      show({ flowName: 'orders', scripts: [...scripts, { id: 6, name: 'ORDERS GROOVY 2', language: 'python', content: '' }] });

      element<HTMLButtonElement>('new-script')!.click();

      expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'orders Groovy 3' }));
    });

    it('shows why the server refused it and selects nothing', () => {
      create.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'A Script named Orders Groovy already exists.' } })),
      );
      show({ flowName: 'Orders', scripts: [] });

      element<HTMLButtonElement>('new-script')!.click();
      fixture.detectChanges();

      expect(element('new-script-error')?.textContent).toContain('A Script named Orders Groovy already exists.');
      expect(element<HTMLButtonElement>('new-script')!.disabled).toBe(false);
      expect(selections).toEqual([]);
      expect(created).toEqual([]);
    });
  });
  describe('a Step that holds its own code', () => {
    const code = "'Hello ' + body";

    it('shows its code read-only with Move to a Script, and no Scripts to choose from', () => {
      show({ uri: code, options: '', holdsOwnCode: true, deletable: true });

      expect(element('own-code-hint')?.textContent).toContain('still holds its code itself');
      expect(element('own-code')?.tagName).toBe('PRE');
      expect(element('own-code')?.textContent).toBe(code);
      expect(element('move-to-script')?.textContent?.trim()).toBe('Move to a Script');
      expect(element('script-step-select')).toBeNull();
      expect(element('new-script')).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('Delete Step');
    });

    it('moves the code to a Script named after the Flow and the language, made unique, and has the Step use it', () => {
      const saved: IScript = { id: 9, name: 'Orders Groovy 2', language: 'groovy', content: code };
      create.mockReturnValue(of(saved));
      show({ uri: code, options: '', holdsOwnCode: true, flowName: 'Orders' });

      element<HTMLButtonElement>('move-to-script')!.click();

      expect(create).toHaveBeenCalledWith({ name: 'Orders Groovy 2', language: 'groovy', content: code });
      expect(created).toEqual([saved]);
      expect(selections).toEqual([{ uri: 'Orders Groovy 2', options: 'scriptId=9' }]);
    });

    it('names the Script after the Step when the Step has a name', () => {
      create.mockReturnValue(of({ id: 10, name: 'To XML', language: 'xslt', content: '<x/>' }));
      show({ language: 'xslt', uri: '<x/>', options: '', holdsOwnCode: true, flowName: 'Orders', stepName: ' To XML ' });

      element<HTMLButtonElement>('move-to-script')!.click();

      expect(create).toHaveBeenCalledWith({ name: 'To XML', language: 'xslt', content: '<x/>' });
    });

    it('shows why the server refused it and leaves the Step as it was', () => {
      create.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The name is too long.' } })));
      show({ uri: code, options: '', holdsOwnCode: true, flowName: 'Orders' });

      element<HTMLButtonElement>('move-to-script')!.click();
      fixture.detectChanges();

      expect(element('move-to-script-error')?.textContent).toContain('The name is too long.');
      expect(element<HTMLButtonElement>('move-to-script')!.disabled).toBe(false);
      expect(selections).toEqual([]);
      expect(created).toEqual([]);
    });
  });
});
