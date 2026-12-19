import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';

import type { EditorPathPart, PathChildren } from './editor-path';

/**
 * The arrow after a part of the path, or after the name of the page, that opens a menu of what is under it, such as the
 * Flows of an Integration. The list is read each time the menu opens, so it is never older than the click.
 */
@Component({
  selector: 'jhi-path-menu',
  imports: [RouterLink, FontAwesomeModule, NgbDropdownModule],
  templateUrl: './path-menu.html',
})
export default class PathMenu {
  readonly children = input.required<PathChildren>();
  /** Nothing while closed, so a closed menu has no links in the path. */
  readonly items = signal<EditorPathPart[] | 'closed' | 'loading' | 'failed'>('closed');

  private reading?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.reading?.unsubscribe());
  }

  openChange(open: boolean): void {
    this.reading?.unsubscribe();
    if (!open) {
      this.items.set('closed');
      return;
    }
    this.items.set('loading');
    this.reading = this.children()
      .read()
      .subscribe({
        next: items => this.items.set(items),
        error: () => this.items.set('failed'),
      });
  }

  list(): EditorPathPart[] | undefined {
    const items = this.items();
    return Array.isArray(items) ? items : undefined;
  }
}
