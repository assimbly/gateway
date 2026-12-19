import { ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { Components } from 'app/shared/camel/component-type';
import { categoryChips, categoryTitle, labelsOf, searchCatalogue } from 'app/shared/camel/catalogue';
import { EmptyState } from 'app/shared/empty-state';
import { OverviewMenu, SearchToolbar } from 'app/shared/filter';
import { CatalogStepType, catalogTiles } from './step-catalog';

const CHIPS_SHOWN = 6;

/** Steps → the Catalog: every Component and Router kind a Step can be. */
@Component({
  selector: 'jhi-step-catalog',
  templateUrl: './step-catalog.component.html',
  styleUrl: './step-catalog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyState, SearchToolbar, OverviewMenu],
})
export class StepCatalogComponent {
  /** The Step type tab, from the `type` query parameter, so that Back returns to it; none is All. */
  readonly type = input<string>();

  readonly tabs: { id?: CatalogStepType; label: string }[] = [
    { label: 'All' },
    { id: 'source', label: 'Source' },
    { id: 'action', label: 'Action' },
    { id: 'router', label: 'Router' },
    { id: 'sink', label: 'Sink' },
  ];
  readonly stepTypeLabels: Record<CatalogStepType, string> = { source: 'Source', action: 'Action', router: 'Router', sink: 'Sink' };
  readonly categoryTitle = categoryTitle;
  readonly labelsOf = labelsOf;

  readonly query = signal('');
  /** A catalogue label; null shows every tile. */
  readonly category = signal<string | null>(null);
  readonly showAllCategories = signal(false);

  private readonly searchToolbar = viewChild(SearchToolbar);
  private readonly router = inject(Router);
  private readonly modalService = inject(NgbModal);
  private readonly tiles = catalogTiles(inject(Components).types);

  readonly tab = computed(() => this.tabs.find(tab => tab.id === this.type())?.id);
  private readonly tabTiles = computed(() => {
    const tab = this.tab();
    return tab ? this.tiles.filter(tile => tile.stepTypes.includes(tab)) : this.tiles;
  });
  readonly chips = computed(() => categoryChips(this.tabTiles(), CHIPS_SHOWN));
  /** The tiles of the tab in the chosen category that match the search, closest match first. */
  readonly matches = computed(() => {
    const category = this.category();
    const tiles = category ? this.tabTiles().filter(tile => labelsOf(tile).includes(category)) : this.tabTiles();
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

  chooseCategory(label: string): void {
    this.category.update(category => (category === label ? null : label));
  }

  clearFilters(): void {
    // Through the toolbar, so that the search it keeps for the next visit is cleared too.
    this.searchToolbar()?.clear();
    this.chooseTab();
  }

  openImport(): void {
    this.modalService.open(ImportDialogComponent, { size: 'lg', ariaLabelledBy: 'import-flow-title' });
  }
}
