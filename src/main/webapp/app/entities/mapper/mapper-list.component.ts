import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { AccountService } from 'app/core/auth';
import { downloadText } from 'app/entities/api/download';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import { EmptyState } from 'app/shared/empty-state';
import { OverviewMenu, OverviewView, SearchToolbar, ViewToggle } from 'app/shared/filter';
import { isPlainKey, isTypingTarget } from 'app/shared/keyboard';
import { SortState } from 'app/shared/sort';
import { DataTable, DataTableColumn, OverflowActionDirective, RowActions, Truncate, sortRows } from 'app/shared/table';
import { IDataMapping, formatMimeBadge } from './mapper.model';
import { MapperService, mapperErrorMessage } from './mapper.service';

/** Mapper -> Manage page listing saved DataSonnet mappings, mirroring ApiListComponent. */
@Component({
  selector: 'jhi-mapper-list',
  templateUrl: './mapper-list.component.html',
  styleUrl: './mapper.scss',
  encapsulation: ViewEncapsulation.None,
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
    HasAnyAuthorityDirective,
  ],
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class MapperListComponent implements OnInit {
  readonly mappings = signal<IDataMapping[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly message = signal<string | undefined>(undefined);
  readonly view = signal<OverviewView>('tiles');
  searchText = '';
  sortState: SortState = { predicate: 'name', order: 'asc' };

  readonly columns: DataTableColumn[] = [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'source', header: 'Source', sortable: true },
    { key: 'target', header: 'Target', sortable: true },
    { key: 'mode', header: 'Mode', sortable: true },
    { key: 'mappings', header: 'Fields', numeric: true, sortable: true },
    { key: 'actions', header: 'Actions', align: 'end' as const },
  ];

  private readonly mapperService = inject(MapperService);
  private readonly modalService = inject(NgbModal);
  private readonly router = inject(Router);
  private readonly accountService = inject(AccountService);

  /** Adding, editing, testing and deleting is design work, which is for an Admin; another user reads the list and exports. */
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));

  get showEmptyState(): boolean {
    return !this.loading() && !this.loadFailed() && !this.mappings().length;
  }

  get filteredMappings(): IDataMapping[] {
    const text = this.searchText.trim().toLowerCase();
    const list = this.mappings().filter(
      item =>
        !text ||
        item.name.toLowerCase().includes(text) ||
        item.sourceMimeType.toLowerCase().includes(text) ||
        item.targetMimeType.toLowerCase().includes(text) ||
        item.mode.toLowerCase().includes(text),
    );
    return sortRows(list, this.sortState, {
      name: item => item.name,
      source: item => formatMimeBadge(item.sourceMimeType),
      target: item => formatMimeBadge(item.targetMimeType),
      mode: item => item.mode,
      mappings: item => item.mappingCount ?? 0,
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
      void this.router.navigate(['/mappers/new']);
    }
  }

  /** Mappings have no import of their own, so the Menu's Import opens the one of the Flows list. */
  openImport(): void {
    this.modalService.open(ImportDialogComponent, { size: 'lg', ariaLabelledBy: 'import-flow-title' });
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.mapperService.query().subscribe({
      next: list => {
        this.mappings.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadFailed.set(true);
      },
    });
  }

  formatBadge(mimeType: string): string {
    return formatMimeBadge(mimeType);
  }

  formatBadgeClass(mimeType: string): string {
    const badge = formatMimeBadge(mimeType).toLowerCase();
    return `mapper-format-badge mapper-format-badge--${badge}`;
  }

  exportScript(item: IDataMapping): void {
    if (!item.id) {
      return;
    }
    this.mapperService.exportScript(item.id).subscribe({
      next: ({ text, fileName }) => downloadText(text, fileName, 'text/plain'),
      error: error => this.message.set(mapperErrorMessage(error)),
    });
  }

  exportIr(item: IDataMapping): void {
    const safeName = item.name.replace(/[^A-Za-z0-9._-]+/g, '-') || 'mapping';
    downloadText(item.mappingIr, `${safeName}.mapping.json`, 'application/json');
  }

  deleteMapping(item: IDataMapping): void {
    const message = `Delete mapping '${item.name}'? This cannot be undone.`;
    void confirmChoice(this.modalService, 'Delete Mapping', message, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]).then(choice => {
      if (choice === 'delete' && item.id) {
        this.mapperService.delete(item.id).subscribe({
          next: () => this.load(),
          error: error => this.message.set(mapperErrorMessage(error)),
        });
      }
    });
  }
}
