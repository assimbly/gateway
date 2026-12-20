import { ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { Components } from 'app/shared/camel/component-type';
import { categoryChips, categoryTitle, labelsOf, searchCatalogue } from 'app/shared/camel/catalogue';
import { EmptyState } from 'app/shared/empty-state';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import { OverviewView, SearchToolbar, ViewToggle } from 'app/shared/filter';
import { DataTable, DataTableColumn } from 'app/shared/table';
import { CatalogStepType, STEP_TYPE_LABELS, catalogTiles } from './step-catalog';
import { StepService } from './step.service';
import { useCounts, usedByText } from './step-uses';

const CHIPS_SHOWN = 6;

/** Steps → the Catalog: every Component and Router kind a Step can be. */
@Component({
  selector: 'jhi-step-catalog',
  templateUrl: './step-catalog.component.html',
  styleUrl: './step-catalog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyState, SearchToolbar, ViewToggle, HasAnyAuthorityDirective, DataTable, RouterLink, FontAwesomeModule],
})
export class StepCatalogComponent {
  /** The Step type tab, from the `type` query parameter, so that Back returns to it; none is All. */
  readonly type = input<string>();
  /** `true` shows only the tiles some Step uses, from the `used` query parameter. */
  readonly used = input<string>();

  readonly tabs: { id?: CatalogStepType; label: string }[] = [
    { label: 'All' },
    { id: 'source', label: 'Source' },
    { id: 'action', label: 'Action' },
    { id: 'router', label: 'Router' },
    { id: 'sink', label: 'Sink' },
  ];
  readonly stepTypeLabels = STEP_TYPE_LABELS;
  readonly categoryTitle = categoryTitle;
  readonly labelsOf = labelsOf;
  readonly usedByText = usedByText;

  readonly query = signal('');
  /** A catalogue label; null shows every tile. */
  readonly category = signal<string | null>(null);
  readonly showAllCategories = signal(false);
  readonly view = signal<OverviewView>('tiles');
  /** No sort: the rows keep the search's order, closest match first. */
  readonly columns: DataTableColumn[] = [
    { key: 'name', header: 'Name' },
    { key: 'id', header: 'Id' },
    { key: 'stepTypes', header: 'Step types' },
    { key: 'supportLevel', header: 'Support level' },
    { key: 'usedBy', header: 'Used by' },
  ];

  private readonly searchToolbar = viewChild(SearchToolbar);
  private readonly router = inject(Router);
  private readonly modalService = inject(NgbModal);
  private readonly tiles = catalogTiles(inject(Components).types);
  private readonly stepService = inject(StepService);

  /** Every Step once, for the counts; the Catalog works without them, so a failure only leaves them out. */
  private readonly uses = rxResource({ stream: () => this.stepService.uses() });
  readonly counts = computed(() => (this.uses.hasValue() ? useCounts(this.uses.value()) : undefined));
  /** No chip to offer when nothing is in use or the counts didn't load, and then no filter either. */
  readonly showInUse = computed(() => !!this.counts()?.size);
  readonly inUse = computed(() => this.showInUse() && this.used() === 'true');

  readonly tab = computed(() => this.tabs.find(tab => tab.id === this.type())?.id);
  private readonly tabTiles = computed(() => {
    const tab = this.tab();
    return tab ? this.tiles.filter(tile => tile.stepTypes.includes(tab)) : this.tiles;
  });
  readonly chips = computed(() => categoryChips(this.tabTiles(), CHIPS_SHOWN));
  /** The tiles of the tab in the chosen category that match the search, closest match first. */
  readonly matches = computed(() => {
    const category = this.category();
    const counts = this.counts();
    const tiles = this.tabTiles()
      .filter(tile => !category || labelsOf(tile).includes(category))
      .filter(tile => !this.inUse() || counts?.has(tile.name));
    return searchCatalogue(tiles, this.query());
  });

  readonly emptyText = computed(() => {
    const query = this.query().trim();
    return query ? `No Component or Router matches "${query}" with these filters.` : 'No Component or Router matches these filters.';
  });

  /** A tab of its own keeps no chip: its categories differ. */
  chooseTab(id?: CatalogStepType): void {
    this.category.set(null);
    void this.router.navigate([], { queryParams: { type: id ?? null }, queryParamsHandling: 'merge' });
  }

  toggleInUse(): void {
    void this.router.navigate([], { queryParams: { used: this.inUse() ? null : 'true' }, queryParamsHandling: 'merge' });
  }

  refresh(): void {
    this.uses.reload();
  }

  chooseCategory(label: string): void {
    this.category.update(category => (category === label ? null : label));
  }

  clearFilters(): void {
    // Through the toolbar, so that the search it keeps for the next visit is cleared too.
    this.searchToolbar()?.clear();
    this.category.set(null);
    void this.router.navigate([], { queryParams: { type: null, used: null }, queryParamsHandling: 'merge' });
  }

  openImport(): void {
    this.modalService.open(ImportDialogComponent, { size: 'lg', ariaLabelledBy: 'import-flow-title' });
  }
}
