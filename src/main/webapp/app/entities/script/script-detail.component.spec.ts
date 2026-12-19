import { Location } from '@angular/common';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { CodemirrorComponent } from '@ctrl/ngx-codemirror';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { ApiService } from 'app/entities/api/api.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { ScriptDetailComponent } from './script-detail.component';
import { ScriptTrial, starterScript } from './script-language';
import { IHandlerFlow, IScript } from './script.model';
import { ScriptService } from './script.service';

// jsdom can't measure text, which CodeMirror does
Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }) as DOMRect;
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;

const GROOVY_SCRIPT: IScript = {
  id: 5,
  name: 'Add total',
  description: 'Adds the order total',
  language: 'groovy',
  content: 'body.toUpperCase()',
  handlerFlowCount: 0,
  lastModifiedDate: '2026-12-01T10:00:00Z',
};

const ORDERS_FLOW: IHandlerFlow = { id: 7, name: 'Orders', integrationId: 3, integrationName: 'Order process' };

describe('ScriptDetailComponent', () => {
  let routeId: string;
  let scriptServiceMock: {
    query: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    handlerFlows: jest.Mock;
  };
  let tryScript: jest.Mock;

  beforeEach(async () => {
    routeId = 'new';
    scriptServiceMock = {
      query: jest
        .fn()
        .mockReturnValue(
          of([{ ...GROOVY_SCRIPT, id: 9, name: 'Split lines' }, GROOVY_SCRIPT, { ...GROOVY_SCRIPT, id: 6, name: 'archive' }]),
        ),
      find: jest.fn().mockReturnValue(of(GROOVY_SCRIPT)),
      create: jest.fn().mockImplementation((script: IScript) => of({ ...script, id: 42, handlerFlowCount: 0 })),
      update: jest.fn().mockImplementation((_id: number, script: IScript) => of({ ...script, lastModifiedDate: '2026-12-17T09:00:00Z' })),
      delete: jest.fn().mockReturnValue(of(undefined)),
      handlerFlows: jest.fn().mockReturnValue(of([])),
    };
    tryScript = jest.fn().mockReturnValue(of({ ok: true, body: 'HELLO' }));

    await TestBed.configureTestingModule({
      imports: [ScriptDetailComponent],
      providers: [
        provideRouter([]),
        { provide: ScriptService, useValue: scriptServiceMock },
        { provide: ApiService, useValue: {} },
        {
          provide: FlowService,
          useValue: {
            find: (id: number) =>
              id === 7
                ? of(new HttpResponse({ body: { id: 7, name: 'Orders', integrationId: 3, editorType: 'flow' } }))
                : throwError(() => new HttpErrorResponse({ status: 404 })),
            tryScript,
            getFlowByIntegrationId: () => of(new HttpResponse({ body: [{ id: 2, name: 'Billing' }, ORDERS_FLOW] })),
          },
        },
        {
          provide: IntegrationService,
          useValue: {
            find: () => of(new HttpResponse({ body: { id: 3, name: 'Order process' } })),
            query: () =>
              of(
                new HttpResponse({
                  body: [
                    { id: 1, name: 'default' },
                    { id: 3, name: 'Order process' },
                  ],
                }),
              ),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            get paramMap() {
              return of(convertToParamMap({ id: routeId }));
            },
          },
        },
      ],
    }).compileComponents();

    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  });

  afterEach(() => TestBed.inject(Location).replaceState('/'));

  function editor(url: string): ComponentFixture<ScriptDetailComponent> {
    TestBed.inject(Location).replaceState(url);
    routeId = url.split('?')[0].split('/')[2];
    const fixture = TestBed.createComponent(ScriptDetailComponent);
    fixture.detectChanges();
    return fixture;
  }

  const text = (fixture: ComponentFixture<ScriptDetailComponent>, selector: string): string | undefined =>
    (fixture.nativeElement as HTMLElement).querySelector(selector)?.textContent?.trim();

  function answer(fixture: ComponentFixture<ScriptDetailComponent>, choice: string): jest.SpyInstance {
    const dialog = { componentInstance: {}, result: Promise.resolve(choice) } as NgbModalRef;
    return jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockReturnValue(dialog);
  }

  function showTab(fixture: ComponentFixture<ScriptDetailComponent>, tab: string): void {
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`[data-cy="script-tab-${tab}"]`)!.click();
    fixture.detectChanges();
  }

  describe('a new Script', () => {
    it('opens with the starter and the label of the language in the link', () => {
      const fixture = editor('/scripts/new?language=python');
      const comp = fixture.componentInstance;

      expect(comp.isNew).toBe(true);
      expect(comp.form.controls.content.value).toBe(starterScript('python'));
      expect(text(fixture, '[data-cy="script-language-badge"]')).toBe('Python');
      expect(comp.form.controls.name.value).toBe('');
      expect(comp.hasUnsavedChanges).toBe(false);
      expect(scriptServiceMock.handlerFlows).not.toHaveBeenCalled();
    });

    it('opens in the default language when the link names an unknown one, or none', () => {
      for (const url of ['/scripts/new?language=cobol', '/scripts/new']) {
        const fixture = editor(url);
        expect(fixture.componentInstance.form.controls.language.value).toBe('groovy');
        expect(text(fixture, '[data-cy="script-language-badge"]')).toBe('Groovy');
      }
    });

    it('is created on save and then opened by its id, keeping the Flow it was opened from', () => {
      const fixture = editor('/scripts/new?language=jslt&flow=7');
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const comp = fixture.componentInstance;

      comp.form.controls.name.setValue(' Order to JSON ');
      comp.save();

      expect(scriptServiceMock.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Order to JSON', language: 'jslt', content: starterScript('jslt'), description: null }),
      );
      expect(navigate).toHaveBeenCalledWith(['/scripts', 42], { replaceUrl: true, queryParams: { flow: 7 } });
      expect(comp.hasUnsavedChanges).toBe(false);
    });

    it('needs a name before it saves', () => {
      const fixture = editor('/scripts/new?language=groovy');
      const comp = fixture.componentInstance;

      comp.save();
      fixture.detectChanges();

      expect(scriptServiceMock.create).not.toHaveBeenCalled();
      expect(text(fixture, '#script-name_hint')).toBe('Name the Script to save it.');
    });

    it('has no Delete', () => {
      const fixture = editor('/scripts/new?language=groovy');
      showTab(fixture, 'settings');
      expect((fixture.nativeElement as HTMLElement).querySelector('[data-cy="script-delete"]')).toBeNull();
    });
  });

  describe('an existing Script', () => {
    it('loads with its name, language and code', () => {
      const fixture = editor('/scripts/5');
      const comp = fixture.componentInstance;

      expect(scriptServiceMock.find).toHaveBeenCalledWith(5);
      expect(comp.form.getRawValue()).toEqual({
        name: 'Add total',
        description: 'Adds the order total',
        language: 'groovy',
        content: 'body.toUpperCase()',
        sampleInput: '',
      });
      expect(comp.hasUnsavedChanges).toBe(false);
    });

    it("shows why it can't be read instead of a blank page", () => {
      scriptServiceMock.find.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Script 9 not found' } })),
      );
      const fixture = editor('/scripts/9');

      expect(text(fixture, '[data-cy="script-message"]')).toBe('Script 9 not found');
    });

    it('shows "Unsaved changes" as soon as the code is typed in', async () => {
      const fixture = editor('/scripts/5');
      const codeEditor = fixture.debugElement.query(By.directive(CodemirrorComponent)).componentInstance as CodemirrorComponent;
      for (let attempt = 0; attempt < 100 && !codeEditor.codeMirror; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }

      codeEditor.codeMirror!.replaceRange(' + 1', { line: 0, ch: 18 });
      fixture.detectChanges();

      expect(fixture.componentInstance.form.controls.content.value).toBe('body.toUpperCase() + 1');
      expect(text(fixture, '[data-cy="save-state"]')).toBe('Unsaved changes');
    });

    it('says "Script saved." after an update, and has no unsaved changes then', () => {
      const fixture = editor('/scripts/5');
      const comp = fixture.componentInstance;

      comp.form.controls.content.setValue('body.reverse()');
      comp.form.markAsDirty();
      fixture.detectChanges();
      expect(text(fixture, '[data-cy="save-state"]')).toBe('Unsaved changes');

      comp.save();
      fixture.detectChanges();

      expect(scriptServiceMock.update).toHaveBeenCalledWith(5, expect.objectContaining({ id: 5, content: 'body.reverse()' }));
      expect(comp.script()?.lastModifiedDate).toBe('2026-12-17T09:00:00Z');
      expect(comp.hasUnsavedChanges).toBe(false);
      expect(text(fixture, '[data-cy="script-notice"]')).toBe('Script saved.');
      expect(text(fixture, '[data-cy="save-state"]')).toBe('');
    });

    it("shows the server's message when the save is refused", () => {
      const refusal = new HttpErrorResponse({ status: 400, error: { message: "A Script named 'Add total' already exists." } });
      scriptServiceMock.update.mockReturnValue(throwError(() => refusal));
      const fixture = editor('/scripts/5');
      const comp = fixture.componentInstance;

      comp.form.markAsDirty();
      comp.save();
      fixture.detectChanges();

      expect(text(fixture, '[data-cy="script-message"]')).toContain("A Script named 'Add total' already exists.");
      expect(comp.saving()).toBe(false);
      expect(comp.hasUnsavedChanges).toBe(true);
    });
  });

  describe('leaving with unsaved changes', () => {
    it('leaves without asking when nothing changed', async () => {
      const fixture = editor('/scripts/5');
      const open = answer(fixture, 'stay');

      await expect(fixture.componentInstance.canDeactivate()).resolves.toBe(true);
      expect(open).not.toHaveBeenCalled();
    });

    it('asks first, and stays or leaves as the user chooses', async () => {
      const fixture = editor('/scripts/5');
      fixture.componentInstance.form.markAsDirty();

      const open = answer(fixture, 'stay');
      await expect(fixture.componentInstance.canDeactivate()).resolves.toBe(false);
      expect(open).toHaveBeenCalledTimes(1);

      open.mockReturnValue({ componentInstance: {}, result: Promise.resolve('leave') } as NgbModalRef);
      await expect(fixture.componentInstance.canDeactivate()).resolves.toBe(true);
    });
  });

  describe('the language', () => {
    it('is locked while Flows use the Script, and says why', () => {
      scriptServiceMock.handlerFlows.mockReturnValue(of([ORDERS_FLOW]));
      const fixture = editor('/scripts/5');
      showTab(fixture, 'settings');

      expect(fixture.componentInstance.form.controls.language.disabled).toBe(true);
      expect((fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#script-language')!.disabled).toBe(true);
      expect(text(fixture, '[data-cy="script-language-locked"]')).toBe(
        "The Steps that use this Script show its language, so it can't change while a Flow uses it.",
      );
    });

    it('can change while no Flow uses the Script', () => {
      const fixture = editor('/scripts/5');
      showTab(fixture, 'settings');

      expect(fixture.componentInstance.form.controls.language.enabled).toBe(true);
      expect((fixture.nativeElement as HTMLElement).querySelector('[data-cy="script-language-locked"]')).toBeNull();
    });

    function chooseLanguage(fixture: ComponentFixture<ScriptDetailComponent>, language: string): void {
      const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#script-language')!;
      select.value = language;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    it("swaps a starter for the new language's starter", () => {
      const fixture = editor('/scripts/new?language=groovy');
      showTab(fixture, 'settings');

      chooseLanguage(fixture, 'python');

      expect(fixture.componentInstance.form.controls.content.value).toBe(starterScript('python'));
      expect(text(fixture, '[data-cy="script-language-badge"]')).toBe('Python');
      expect(fixture.componentInstance.hasUnsavedChanges).toBe(true);
    });

    it('keeps code the user wrote', () => {
      const fixture = editor('/scripts/5');
      showTab(fixture, 'settings');

      chooseLanguage(fixture, 'javascript');

      expect(fixture.componentInstance.form.controls.content.value).toBe('body.toUpperCase()');
      expect(fixture.componentInstance.form.controls.language.value).toBe('javascript');
    });
  });

  describe('the Handler Flows', () => {
    it('are listed with a link to their editor and their Integration, and counted in the tab', () => {
      scriptServiceMock.handlerFlows.mockReturnValue(of([ORDERS_FLOW, { id: 8, name: 'Invoices', integrationName: 'Billing' }]));
      const fixture = editor('/scripts/5');

      expect(text(fixture, '[data-cy="script-tab-flows"]')).toBe('Handler Flows (2)');
      showTab(fixture, 'flows');

      const rows = Array.from<HTMLTableRowElement>(
        (fixture.nativeElement as HTMLElement).querySelectorAll('[data-cy="script-handler-flows"] tbody tr'),
      );
      expect(
        rows.map(row => [
          row.querySelector('a')!.textContent!.trim(),
          row.querySelector('a')!.getAttribute('href'),
          row.cells[1].textContent!.trim(),
        ]),
      ).toEqual([
        ['Orders', '/flow/editor/7?mode=edit&editor=flow&id=7', 'Order process'],
        ['Invoices', '/flow/editor/8?mode=edit&editor=flow&id=8', 'Billing'],
      ]);
    });

    it('say so when no Flow uses the Script yet', () => {
      const fixture = editor('/scripts/5');
      showTab(fixture, 'flows');

      expect(text(fixture, '[data-cy="script-tab-flows"]')).toBe('Handler Flows (0)');
      expect(text(fixture, '[data-cy="script-no-handler-flows"]')).toBe('No Flow uses this Script yet: a code Step of a Flow can pick it.');
    });
  });

  describe('Delete', () => {
    it('asks, deletes and goes to the Scripts', async () => {
      const fixture = editor('/scripts/5');
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const open = answer(fixture, 'delete');

      fixture.componentInstance.deleteScript();
      await fixture.whenStable();

      expect(open).toHaveBeenCalledTimes(1);
      expect(scriptServiceMock.delete).toHaveBeenCalledWith(5);
      expect(navigate).toHaveBeenCalledWith(['/scripts']);
    });

    it('deletes nothing when the user cancels', async () => {
      const fixture = editor('/scripts/5');
      answer(fixture, 'cancel');

      fixture.componentInstance.deleteScript();
      await fixture.whenStable();

      expect(scriptServiceMock.delete).not.toHaveBeenCalled();
    });

    it("shows the server's message when the Script is in use", async () => {
      const refusal = new HttpErrorResponse({ status: 400, error: { message: "Script 'Add total' is used by Orders." } });
      scriptServiceMock.delete.mockReturnValue(throwError(() => refusal));
      const fixture = editor('/scripts/5');
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      answer(fixture, 'delete');

      fixture.componentInstance.deleteScript();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(text(fixture, '[data-cy="script-message"]')).toContain("Script 'Add total' is used by Orders.");
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('Test', () => {
    const element = (fixture: ComponentFixture<ScriptDetailComponent>, selector: string): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);

    function toggleMode(fixture: ComponentFixture<ScriptDetailComponent>): void {
      element(fixture, '[data-cy="mode-toggle"]')!.click();
      fixture.detectChanges();
    }

    function typeSample(fixture: ComponentFixture<ScriptDetailComponent>, sample: string): void {
      const textarea = element(fixture, '[data-cy="script-sample-input"]') as HTMLTextAreaElement;
      textarea.value = sample;
      textarea.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    function run(fixture: ComponentFixture<ScriptDetailComponent>): void {
      element(fixture, '[data-cy="script-run"]')!.click();
      fixture.detectChanges();
    }

    it('opens from a link with view=test, in place of the tabs and the code', () => {
      const fixture = editor('/scripts/5?view=test');

      expect(fixture.componentInstance.mode()).toBe('test');
      expect(element(fixture, '[data-cy="mode-toggle"]')!.getAttribute('aria-checked')).toBe('true');
      expect(element(fixture, '[data-cy="script-test"]')).not.toBeNull();
      expect(element(fixture, '[data-cy="script-tab-script"]')).toBeNull();
      expect(element(fixture, '[data-cy="script-code"]')!.classList).toContain('d-none');
      expect(text(fixture, '[data-cy="script-test-before-run"]')).toBe(
        'Run runs the code in the editor once on the sample body, without saving it or starting a Flow, and shows the resulting body here.',
      );
    });

    it('is switched to and back without asking, keeping unsaved changes and the mode in the link', () => {
      const fixture = editor('/scripts/5?flow=7');
      const open = answer(fixture, 'leave');
      const location = TestBed.inject(Location);
      const comp = fixture.componentInstance;
      comp.form.controls.content.setValue('body.reverse()');
      comp.form.markAsDirty();

      toggleMode(fixture);
      expect(element(fixture, '[data-cy="script-test"]')).not.toBeNull();
      expect(location.path()).toBe('/scripts/5?view=test&flow=7');

      toggleMode(fixture);
      expect(element(fixture, '[data-cy="script-test"]')).toBeNull();
      expect(element(fixture, '[data-cy="script-code"]')!.classList).not.toContain('d-none');
      expect(location.path()).toBe('/scripts/5?flow=7');

      expect(open).not.toHaveBeenCalled();
      expect(comp.form.controls.content.value).toBe('body.reverse()');
      expect(text(fixture, '[data-cy="save-state"]')).toBe('Unsaved changes');
    });

    it('runs the code as it is in the editor, unsaved, on the sample body, and shows the resulting body', () => {
      const fixture = editor('/scripts/5');
      fixture.componentInstance.form.controls.content.setValue('body.reverse()');
      toggleMode(fixture);

      typeSample(fixture, 'hello');
      run(fixture);

      expect(tryScript).toHaveBeenCalledWith('groovy', 'body.reverse()', 'hello');
      expect(text(fixture, '[data-cy="script-test-result"]')).toBe('HELLO');
      expect(element(fixture, '[data-cy="script-test-before-run"]')).toBeNull();
      expect(scriptServiceMock.update).not.toHaveBeenCalled();
    });

    it('shows the error the language reported, such as a language the runtime does not serve', () => {
      tryScript.mockReturnValue(of({ ok: false, error: 'Unsupported scripting language' }));
      const fixture = editor('/scripts/5?view=test');

      run(fixture);

      expect(text(fixture, '[data-cy="script-test-error"] .script-message')).toBe('Unsupported scripting language');
      expect(element(fixture, '[data-cy="script-test-result"]')).toBeNull();
    });

    it("can't run again while it runs", () => {
      const trial = new Subject<ScriptTrial>();
      tryScript.mockReturnValue(trial);
      const fixture = editor('/scripts/5?view=test');
      const button = element(fixture, '[data-cy="script-run"]') as HTMLButtonElement;

      run(fixture);
      expect(button.disabled).toBe(true);
      expect(button.textContent!.trim()).toBe('Running…');

      trial.next({ ok: true, body: null });
      fixture.detectChanges();
      expect(button.disabled).toBe(false);
      expect(text(fixture, '[data-cy="script-test-result"]')).toBe('The Script left the body empty.');
    });

    it('loads the sample body with the Script, and saves a changed one with it', () => {
      scriptServiceMock.find.mockReturnValue(of({ ...GROOVY_SCRIPT, sampleInput: 'line 1\r\nline 2' }));
      const fixture = editor('/scripts/5?view=test');
      const comp = fixture.componentInstance;

      expect((element(fixture, '[data-cy="script-sample-input"]') as HTMLTextAreaElement).value).toBe('line 1\nline 2');
      expect(comp.hasUnsavedChanges).toBe(false);

      typeSample(fixture, 'hello');
      expect(text(fixture, '[data-cy="save-state"]')).toBe('Unsaved changes');

      comp.save();
      expect(scriptServiceMock.update).toHaveBeenCalledWith(5, expect.objectContaining({ sampleInput: 'hello' }));
    });

    it('says that a running Flow keeps its code when Flows use the Script', () => {
      scriptServiceMock.handlerFlows.mockReturnValue(of([ORDERS_FLOW]));
      expect(text(editor('/scripts/5?view=test'), '[data-cy="script-test-running-flows"]')).toBe(
        'A running Flow keeps the code it started with. Restart the Flow to use the changed code.',
      );
    });

    it('says nothing about running Flows while no Flow uses the Script', () => {
      expect(element(editor('/scripts/5?view=test'), '[data-cy="script-test-running-flows"]')).toBeNull();
    });
  });

  describe('the path before its name', () => {
    const path = (fixture: ComponentFixture<ScriptDetailComponent>): string[][] =>
      Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('[data-cy="editor-breadcrumb"] a')).map(link => [
        link.textContent!.trim(),
        link.getAttribute('href')!,
      ]);

    it('leads to the Scripts when opened from them, as a Script belongs to no single Flow', () => {
      expect(path(editor('/scripts/5'))).toEqual([['Scripts', '/scripts']]);
    });

    it('leads back to the Flow it was opened from, in its Integration', () => {
      expect(path(editor('/scripts/5?flow=7'))).toEqual([
        ['Integrations', '/integrations'],
        ['Order process', '/integrations/3'],
        ['Orders', '/flow/editor/7?mode=edit&editor=flow&id=7'],
      ]);
    });

    /** The name of each menu of the path, in order. */
    const menus = (fixture: ComponentFixture<ScriptDetailComponent>): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy="path-menu"]')).map(menu =>
        menu.getAttribute('aria-label')!,
      );
    /** Opens the menu with this name and gives its items as their text, where they lead and whether they are where the user is. */
    const openMenu = (fixture: ComponentFixture<ScriptDetailComponent>, label: string): (string | null)[][] => {
      fixture.nativeElement.querySelector(`[data-cy="path-menu"][aria-label="${label}"]`).click();
      fixture.detectChanges();
      return Array.from<HTMLAnchorElement>(document.querySelectorAll(`[data-cy="path-menu-items"][aria-label="${label}"] a`)).map(item => [
        item.textContent!.trim(),
        item.getAttribute('href'),
        item.getAttribute('aria-current'),
      ]);
    };

    it('lists every Script from the Scripts, by name as their overview, this one marked', () => {
      const fixture = editor('/scripts/5');

      expect(menus(fixture)).toEqual(['Scripts']);
      expect(openMenu(fixture, 'Scripts')).toEqual([
        ['Add total', '/scripts/5', 'page'],
        ['archive', '/scripts/6', null],
        ['Split lines', '/scripts/9', null],
      ]);
      expect(scriptServiceMock.query.mock.calls[0][0].get(HANDLES_OWN_ERRORS)).toBe(true);
    });

    it('lists every Script from a new Script, none marked', () => {
      const fixture = editor('/scripts/new');

      expect(openMenu(fixture, 'Scripts').map(([, , current]) => current)).toEqual([null, null, null]);
    });

    it('lists the Integrations and the Flows, its own marked, and the Steps of the Flow it was opened from, none marked', () => {
      const fixture = editor('/scripts/5?flow=7');
      const flow = jest.spyOn(TestBed.inject(FlowService), 'find');

      expect(menus(fixture)).toEqual(['Integrations', 'Flows of Order process', 'Steps of Orders']);
      expect(openMenu(fixture, 'Integrations')).toEqual([
        ['default', '/integrations/1', null],
        ['Order process', '/integrations/3', 'page'],
      ]);
      expect(openMenu(fixture, 'Flows of Order process')).toEqual([
        ['Billing', '/flow/editor/2?mode=edit&editor=flow&id=2', null],
        ['Orders', '/flow/editor/7?mode=edit&editor=flow&id=7', 'page'],
      ]);
      openMenu(fixture, 'Steps of Orders');
      expect(flow).toHaveBeenCalledWith(7, expect.anything());
      expect(scriptServiceMock.query).not.toHaveBeenCalled();
    });

    it("leads to the Scripts when the Flow it was opened from can't be read", () => {
      expect(path(editor('/scripts/new?flow=8'))).toEqual([['Scripts', '/scripts']]);
    });
  });
});
