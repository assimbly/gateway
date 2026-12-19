import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { downloadText } from 'app/entities/api/download';
import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { SCRIPT_LANGUAGES } from './script-language';
import { ScriptListComponent } from './script-list.component';
import { IScript } from './script.model';
import { ScriptService } from './script.service';

jest.mock('app/entities/api/download', () => ({ downloadText: jest.fn() }));

describe('ScriptListComponent', () => {
  const sampleList: IScript[] = [
    {
      id: 1,
      name: 'Orders to JSON',
      language: 'groovy',
      content: "'Hello ' + body",
      handlerFlowCount: 2,
      lastModifiedDate: '2026-12-01T09:30:00Z',
    },
    { id: 2, name: 'Invoice stylesheet', language: 'xslt', content: '<xsl:stylesheet/>', handlerFlowCount: 0 },
  ];

  /** An Admin, unless a test signs in another user. */
  const account = signal({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
  let scriptServiceMock: { query: jest.Mock; delete: jest.Mock };

  beforeEach(async () => {
    // The view and the filter text are kept in the browser; each test starts without them.
    localStorage.clear();
    account.set({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
    scriptServiceMock = {
      query: jest.fn().mockReturnValue(of(sampleList)),
      delete: jest.fn().mockReturnValue(of(undefined)),
    };

    await TestBed.configureTestingModule({
      imports: [ScriptListComponent],
      providers: [
        provideRouter([]),
        { provide: ScriptService, useValue: scriptServiceMock },
        { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => account().authorities.includes(role) } },
      ],
    }).compileComponents();

    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    (downloadText as jest.Mock).mockClear();
  });

  /** Opened as Tiles, unless it is given the view chosen before. */
  function render(view?: string) {
    if (view) {
      localStorage.setItem('scriptsView', view);
    }
    const fixture = TestBed.createComponent(ScriptListComponent);
    fixture.detectChanges();
    return fixture;
  }

  function modalOf(fixture: ReturnType<typeof render>): NgbModal {
    return fixture.debugElement.injector.get(NgbModal);
  }

  function texts(fixture: ReturnType<typeof render>, selector: string): string[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(element => element.textContent!.trim());
  }

  /** The toolbar's buttons by their text, or by their name when they show only an icon. */
  function toolbar(fixture: ReturnType<typeof render>): (string | null)[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn')).map(
      action => action.textContent!.trim() || action.getAttribute('aria-label'),
    );
  }

  it('shows each Script with its language and number of Handler Flows, sorted by name', () => {
    const fixture = render('list');

    const rows = Array.from<HTMLTableRowElement>(fixture.nativeElement.querySelectorAll('tbody tr'));
    expect(rows.map(row => Array.from(row.cells, cell => cell.textContent!.trim()).slice(0, 3))).toEqual([
      ['Invoice stylesheet', 'XSLT', '0'],
      ['Orders to JSON', 'Groovy', '2'],
    ]);
    expect(rows[1].querySelector('a')!.getAttribute('href')).toBe('/scripts/1');
    expect(rows[1].cells[3].textContent!.trim()).toMatch(/^1 Dec 2026 \d\d:30:00$/);
    expect(rows[0].cells[3].textContent!.trim()).toBe('—');
  });

  it('filters by name and by language label', () => {
    const comp = render().componentInstance;

    comp.searchText = 'invoice';
    expect(comp.filteredScripts.map(s => s.name)).toEqual(['Invoice stylesheet']);
    comp.searchText = 'groovy';
    expect(comp.filteredScripts.map(s => s.name)).toEqual(['Orders to JSON']);
  });

  it('shows the empty state when there are no Scripts', () => {
    scriptServiceMock.query.mockReturnValue(of([]));
    const fixture = render();

    expect(fixture.componentInstance.showEmptyState).toBe(true);
    expect(texts(fixture, 'jhi-empty-state h2')).toEqual(['Add your first Script']);
    expect(texts(fixture, 'jhi-empty-state [aria-labelledby="add-script-menu"] .btn-fx-dropdown-item')).toHaveLength(
      SCRIPT_LANGUAGES.length,
    );
  });

  it('says so when the Scripts could not be loaded', () => {
    scriptServiceMock.query.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    const fixture = render();

    expect(fixture.componentInstance.showEmptyState).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('The Scripts could not be loaded. Click Refresh to try again.');
  });

  it('shows Tiles | List, Menu, Add and Refresh in the toolbar, with Import in the Menu opening the Flow import', () => {
    const fixture = render();
    const open = jest.spyOn(modalOf(fixture), 'open').mockImplementation(() => ({}) as never);

    expect(toolbar(fixture)).toEqual(['Tiles', 'List', 'Menu', 'Add', 'Refresh']);
    fixture.nativeElement.querySelectorAll('jhi-overview-menu .btn-fx-dropdown-item')[2].click();
    expect(open).toHaveBeenCalledWith(ImportDialogComponent, expect.anything());
  });

  it('lets Add ask for the language, each a link to a new Script in that language', () => {
    const fixture = render();

    const items = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('[aria-labelledby="add-script-menu"] a'));
    expect(items.map(item => [item.textContent!.trim(), item.getAttribute('href')])).toEqual(
      SCRIPT_LANGUAGES.map(language => [language.label, `/scripts/new?language=${language.value}`]),
    );
  });

  it('adds a Script in the default language with the N key, but not while typing in a field', () => {
    const fixture = render();
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.nativeElement.querySelector('#searchScriptsId').dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).not.toHaveBeenCalled();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).toHaveBeenCalledWith(['/scripts/new'], { queryParams: { language: 'groovy' } });
  });

  it('exports the code of a Script under its name and the extension of its language', () => {
    render().componentInstance.exportScript(sampleList[0]);

    expect(downloadText).toHaveBeenCalledWith("'Hello ' + body", 'Orders-to-JSON.groovy', 'text/plain');
  });

  it('asks before deleting a Script, then deletes it and loads the list again', async () => {
    const fixture = render();
    const dialog = { componentInstance: {}, result: Promise.resolve('delete') } as NgbModalRef;
    jest.spyOn(modalOf(fixture), 'open').mockReturnValue(dialog);

    fixture.componentInstance.deleteScript(sampleList[0]);
    await dialog.result;
    await Promise.resolve();

    expect(dialog.componentInstance).toEqual(
      expect.objectContaining({ message: "Delete Script 'Orders to JSON'? This cannot be undone." }),
    );
    expect(scriptServiceMock.delete).toHaveBeenCalledWith(1);
    expect(scriptServiceMock.query).toHaveBeenCalledTimes(2);
  });

  it('shows the reason when the server refuses to delete a Script', async () => {
    const reason = '"Orders to JSON" can\'t be deleted while the Flow Orders uses it. Give those Steps another Script first.';
    scriptServiceMock.delete.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: reason } })));
    const fixture = render();
    const dialog = { componentInstance: {}, result: Promise.resolve('delete') } as NgbModalRef;
    jest.spyOn(modalOf(fixture), 'open').mockReturnValue(dialog);

    fixture.componentInstance.deleteScript(sampleList[0]);
    await dialog.result;
    await Promise.resolve();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.alert-danger').textContent).toContain(reason);
    expect(scriptServiceMock.query).toHaveBeenCalledTimes(1);
  });

  it('keeps the Script when the user cancels', async () => {
    const fixture = render();
    const dialog = { componentInstance: {}, result: Promise.resolve('cancel') } as NgbModalRef;
    jest.spyOn(modalOf(fixture), 'open').mockReturnValue(dialog);

    fixture.componentInstance.deleteScript(sampleList[0]);
    await dialog.result;
    await Promise.resolve();

    expect(scriptServiceMock.delete).not.toHaveBeenCalled();
  });

  describe('for a user without the Admin role', () => {
    beforeEach(() => account.set({ authorities: ['ROLE_USER'] }));

    it('reads the list and exports a Script, without Add, Import, a link to the editor, Edit, Test or Delete', () => {
      const fixture = render('list');
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      expect(toolbar(fixture)).toEqual(['Tiles', 'List', 'Menu', 'Refresh']);
      expect(texts(fixture, 'jhi-overview-menu .btn-fx-dropdown-item')).toEqual(['Variables', 'Connections']);
      expect(texts(fixture, 'tbody tr:first-child .table-fx-identity')).toEqual(['Invoice stylesheet']);
      expect(fixture.nativeElement.querySelectorAll('tbody a').length).toBe(0);
      expect(texts(fixture, 'tbody tr:first-child .btn-fx-dropdown-item')).toEqual(['Export']);

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
      expect(navigate).not.toHaveBeenCalled();
    });

    it('reads that there are no Scripts yet, without a language to start one in', () => {
      scriptServiceMock.query.mockReturnValue(of([]));
      const fixture = render();

      expect(texts(fixture, 'jhi-empty-state h2')).toEqual(['No Scripts yet']);
      expect(texts(fixture, 'jhi-empty-state .empty-state__lead')).toEqual([
        'A Script is code in one language, such as Groovy, Python or XSLT, that a Step of any Flow can use.',
      ]);
      expect(fixture.nativeElement.querySelectorAll('jhi-empty-state a, jhi-empty-state button').length).toBe(0);
    });
  });

  describe('Tiles and List', () => {
    const tiles = (fixture: ReturnType<typeof render>): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('[data-cy="script-tile"]'));
    const rows = (fixture: ReturnType<typeof render>): HTMLTableRowElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));
    const facts = (parent: Element): string[] => Array.from(parent.children, fact => fact.textContent!.trim());
    /** The name of a tile or a row, where it leads, and the actions of its menu. */
    const shown = (item: HTMLElement): (string | null | string[])[] => [
      item.querySelector('h2, .table-fx-identity')!.textContent!.trim(),
      item.querySelector('h2 a, .table-fx-identity a')?.getAttribute('href') ?? null,
      Array.from<HTMLElement>(item.querySelectorAll('.btn-fx-dropdown-item')).map(action => action.textContent!.trim()),
    ];

    it('opens as Tiles in the order of the list, each with the facts of its row', () => {
      scriptServiceMock.query.mockReturnValue(
        of([...sampleList, { id: 3, name: 'Mail template', language: 'python', content: '', handlerFlowCount: 1 }]),
      );
      const fixture = render();

      expect(rows(fixture)).toEqual([]);
      expect(fixture.nativeElement.querySelector('[data-cy="view-tiles"]').getAttribute('aria-pressed')).toBe('true');
      expect(tiles(fixture).map(tile => tile.getAttribute('data-script-name'))).toEqual([
        'Invoice stylesheet',
        'Mail template',
        'Orders to JSON',
      ]);
      const [invoice, mail, orders] = tiles(fixture);
      expect(invoice.querySelector('.record-tile__detail')!.textContent!.trim()).toBe('XSLT');
      expect(facts(invoice.querySelector('.record-tile__footer')!)).toEqual(['Used by 0 Flows']);
      expect(facts(mail.querySelector('.record-tile__footer')!)).toEqual(['Used by 1 Flow']);
      const [used, modified] = facts(orders.querySelector('.record-tile__footer')!);
      expect(used).toBe('Used by 2 Flows');
      expect(modified).toMatch(/^Modified 1 Dec 2026 \d\d:30:00$/);
    });

    it('switches to List from the toolbar and remembers it', () => {
      const fixture = render();

      fixture.nativeElement.querySelector('[data-cy="view-list"]').click();
      fixture.detectChanges();

      expect(tiles(fixture)).toEqual([]);
      expect(rows(fixture).length).toBe(2);
      expect(localStorage.getItem('scriptsView')).toBe('list');
    });

    it.each([
      ['an Admin', ['ROLE_USER', 'ROLE_ADMIN']],
      ['a user without the Admin role', ['ROLE_USER']],
    ])('shows %s a tile with the name, the link and the menu of its row', (_, authorities) => {
      account.set({ authorities });
      const tileShown = tiles(render()).map(shown);
      const rowShown = rows(render('list')).map(shown);

      expect(tileShown).toEqual(rowShown);
      expect(tileShown[1][1]).toBe(authorities.includes('ROLE_ADMIN') ? '/scripts/1' : null);
    });

    it('narrows the tiles with the filter, and says so when none match', () => {
      const fixture = render();
      const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchScriptsId');

      input.value = 'groovy';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tiles(fixture).map(tile => tile.getAttribute('data-script-name'))).toEqual(['Orders to JSON']);

      input.value = 'nothing';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tiles(fixture)).toEqual([]);
      expect(texts(fixture, 'p[role="status"]')).toEqual(['No Scripts match this filter.']);
    });

    it('says in Tiles that the Scripts could not be loaded', () => {
      scriptServiceMock.query.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      const fixture = render();

      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(texts(fixture, 'p[role="status"]')).toEqual(['The Scripts could not be loaded. Click Refresh to try again.']);
    });
  });
});
