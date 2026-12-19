import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import dayjs from 'dayjs/esm';

import { AccountService } from 'app/core/auth';
import { downloadText } from 'app/entities/api/download';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import { FormatMediumDatetimePipe } from 'app/shared/date';
import { EmptyState } from 'app/shared/empty-state';
import { OverviewMenu, OverviewView, SearchToolbar, ViewToggle } from 'app/shared/filter';
import { isPlainKey, isTypingTarget } from 'app/shared/keyboard';
import { SortState } from 'app/shared/sort';
import { DataTable, DataTableColumn, OverflowActionDirective, RowActions, Truncate, sortRows } from 'app/shared/table';
import { DEFAULT_SCRIPT_LANGUAGE, SCRIPT_LANGUAGES, scriptFileName, scriptLanguageLabel } from './script-language';
import { IScript } from './script.model';
import { ScriptService, scriptErrorMessage } from './script.service';

/** Scripts -> the list of every Script, with its language and the number of Flows that use it, as the Mappers list. */
@Component({
  selector: 'jhi-script-list',
  templateUrl: './script-list.component.html',
  imports: [
    NgTemplateOutlet,
    RouterModule,
    FontAwesomeModule,
    NgbDropdownModule,
    EmptyState,
    SearchToolbar,
    OverviewMenu,
    ViewToggle,
    DataTable,
    RowActions,
    OverflowActionDirective,
    Truncate,
    FormatMediumDatetimePipe,
    HasAnyAuthorityDirective,
  ],
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class ScriptListComponent implements OnInit {
  readonly scripts = signal<IScript[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly message = signal<string | undefined>(undefined);
  readonly languages = SCRIPT_LANGUAGES;
  readonly view = signal<OverviewView>('tiles');
  searchText = '';
  sortState: SortState = { predicate: 'name', order: 'asc' };

  readonly columns: DataTableColumn[] = [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'language', header: 'Language', sortable: true },
    { key: 'handlerFlows', header: 'Handler Flows', numeric: true, sortable: true },
    { key: 'modified', header: 'Modified', sortable: true },
    { key: 'actions', header: 'Actions', align: 'end' as const },
  ];

  private readonly scriptService = inject(ScriptService);
  private readonly modalService = inject(NgbModal);
  private readonly router = inject(Router);
  private readonly accountService = inject(AccountService);

  /** Adding, editing, testing and deleting is design work, which is for an Admin; another user reads the list and exports. */
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));

  get showEmptyState(): boolean {
    return !this.loading() && !this.loadFailed() && !this.scripts().length;
  }

  get filteredScripts(): IScript[] {
    const text = this.searchText.trim().toLowerCase();
    const list = this.scripts().filter(
      item => !text || item.name.toLowerCase().includes(text) || scriptLanguageLabel(item.language).toLowerCase().includes(text),
    );
    return sortRows(list, this.sortState, {
      name: item => item.name,
      language: item => scriptLanguageLabel(item.language),
      handlerFlows: item => item.handlerFlowCount ?? 0,
      // By the moment, not the text: the server may write a different number of fractional digits.
      modified: item => (item.lastModifiedDate ? Date.parse(item.lastModifiedDate) : undefined),
    });
  }

  ngOnInit(): void {
    this.load();
  }

  onKeydown(event: KeyboardEvent): void {
    if (
      this.isAdmin() &&
      (isPlainKey(event, 'n') || isPlainKey(event, 'N')) &&
      !isTypingTarget(event.target) &&
      !this.modalService.hasOpenModals()
    ) {
      event.preventDefault();
      void this.router.navigate(['/scripts/new'], { queryParams: { language: DEFAULT_SCRIPT_LANGUAGE } });
    }
  }

  /** Scripts have no import of their own here, so the Menu's Import opens the one of the Flows list. */
  openImport(): void {
    this.modalService.open(ImportDialogComponent, { size: 'lg', ariaLabelledBy: 'import-flow-title' });
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.scriptService.query().subscribe({
      next: list => {
        this.scripts.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadFailed.set(true);
      },
    });
  }

  languageLabel(language: string): string {
    return scriptLanguageLabel(language);
  }

  modified(item: IScript): dayjs.Dayjs | undefined {
    return item.lastModifiedDate ? dayjs(item.lastModifiedDate) : undefined;
  }

  exportScript(item: IScript): void {
    downloadText(item.content ?? '', scriptFileName(item), 'text/plain');
  }

  deleteScript(item: IScript): void {
    const message = `Delete Script '${item.name}'? This cannot be undone.`;
    void confirmChoice(this.modalService, 'Delete Script', message, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]).then(choice => {
      if (choice === 'delete' && item.id) {
        this.scriptService.delete(item.id).subscribe({
          next: () => this.load(),
          error: error => this.message.set(scriptErrorMessage(error)),
        });
      }
    });
  }
}
