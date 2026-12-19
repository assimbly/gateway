import { Component, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import PathMenu from './path-menu';

/** One level above the editor in its path, such as its Integration or its Flow, and where it leads. */
export interface EditorPathPart {
  label: string;
  /** Router commands, such as `['/integrations', 3]`, or a path. */
  link: string | unknown[];
  queryParams?: Params;
  /** What is under the part, which its menu lists; without it the part has no menu. */
  children?: PathChildren;
  /** In a menu: the page the user is on, or the next part of the path. */
  current?: boolean;
}

/** What a menu of the path lists, read each time it opens; `label` names the menu for a screen reader. */
export interface PathChildren {
  label: string;
  read: () => Observable<EditorPathPart[]>;
}

/**
 * The path before the name at the top of an editor, such as `Integrations / Order process /`, each part a link a level
 * up, with a menu of what is under it when it has one. The editor's name field after it is the path's last part. Nothing
 * shows without parts.
 */
@Component({
  selector: 'jhi-editor-path',
  imports: [RouterLink, PathMenu],
  templateUrl: './editor-path.html',
})
export default class EditorPath {
  readonly parts = input.required<EditorPathPart[]>();
}
