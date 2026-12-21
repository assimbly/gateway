import { EditorType } from 'app/shared/model/flow.model';

/** The Flow an import created or replaced, and what to tell the user about it. */
export interface IFlowImportResult {
  flowId: number;
  name: string;
  /** The editor the Flow opens in: `visual`, `mapper`, `route`, `script` or `api`. */
  editorType: EditorType;
  replaced: boolean;
  warnings: string[];
}

/** What to do when the imported Flow has the name of an existing Flow. */
export type ImportConflict = 'replace' | 'rename';
