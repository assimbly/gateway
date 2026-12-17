import { Component, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

/** One level above the editor in its path, such as its Integration or its Flow, and where it leads. */
export interface EditorPathPart {
  label: string;
  /** Router commands, such as `['/integrations', 3]`, or a path. */
  link: string | unknown[];
  queryParams?: Params;
}

/**
 * The path before the name at the top of an editor, such as `Integrations / Order process /`, each part a link a level
 * up. The editor's name field after it is the path's last part. Nothing shows without parts.
 */
@Component({
  selector: 'jhi-editor-path',
  imports: [RouterLink],
  templateUrl: './editor-path.html',
})
export default class EditorPath {
  readonly parts = input.required<EditorPathPart[]>();
}
