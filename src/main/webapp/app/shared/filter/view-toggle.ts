import { Component, OnInit, input, model } from '@angular/core';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

/** How an overview shows its items: as tiles or as rows of a table. */
export type OverviewView = 'tiles' | 'list';

/** The Tiles | List switch in the top bar of an overview; with a `persistKey` it keeps the choice in this browser. */
@Component({
  selector: 'jhi-view-toggle',
  imports: [FontAwesomeModule],
  templateUrl: './view-toggle.html',
  styleUrl: './view-toggle.scss',
})
export default class ViewToggle implements OnInit {
  readonly view = model<OverviewView>('tiles');
  readonly persistKey = input<string | undefined>(undefined);

  ngOnInit(): void {
    const key = this.persistKey();
    if (!key) {
      return;
    }
    const saved = this.read(key);
    if (saved === 'tiles' || saved === 'list') {
      this.view.set(saved);
    }
  }

  choose(view: OverviewView): void {
    this.view.set(view);
    const key = this.persistKey();
    if (!key) {
      return;
    }
    try {
      localStorage.setItem(key, view);
    } catch {
      // Ignore quota / private-mode failures: the choice then holds until the page closes.
    }
  }

  private read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
}
