import { IStep } from 'app/shared/model/step.model';
import dayjs from 'dayjs/esm';

/** The editor a Flow is made and opened in; `api` is a Handler Flow, edited as Visual. */
export type EditorType = 'visual' | 'mapper' | 'route' | 'script' | 'api';

/** The part a Flow plays in its Integration. */
export type FlowRole = 'source' | 'action' | 'sink';

/** Every Flow role, in the order a message passes them. */
export const FLOW_ROLES: readonly FlowRole[] = ['source', 'action', 'sink'];

export interface IFlow {
  id?: number;
  name?: string;
  notes?: string;
  autoStart?: boolean;
  maximumRedeliveries?: number;
  redeliveryDelay?: number;
  /** The Flow's role in its Integration; null when it has none. Not the editor, see `editorType`. */
  type?: FlowRole | null;
  editorType?: EditorType;
  loadBalancing?: boolean;
  parallelProcessing?: boolean;
  instances?: number;
  version?: number;
  created?: dayjs.Dayjs;
  lastModified?: dayjs.Dayjs;
  logLevel?: LogLevelType;
  integrationId?: number;
  steps?: IStep[];
  /** The Flow's own Variables by key; its Steps refer to them as @{key}, before a global Variable with that key. */
  variables?: Record<string, string>;
  /** Where the Flow stands on its Integration's canvas; null until the user has placed it there. */
  coordinateX?: number | null;
  coordinateY?: number | null;
}

export class Flow implements IFlow {
  variables?: Record<string, string>;

  constructor(
    public id?: number,
    public name?: string,
    public notes?: string,
    public autoStart?: boolean,
    public maximumRedeliveries?: number,
    public redeliveryDelay?: number,
    public type?: FlowRole | null,
    public loadBalancing?: boolean,
    public parallelProcessing?: boolean,
    public instances?: number,
    public version?: number,
    public created?: dayjs.Dayjs,
    public lastModified?: dayjs.Dayjs,
    public logLevel?: LogLevelType,
    public integrationId?: number,
    public steps?: IStep[],
    public editorType?: EditorType,
  ) {
    this.autoStart = this.autoStart || false;
    this.loadBalancing = this.loadBalancing || false;
    this.parallelProcessing = this.parallelProcessing || true;
  }
}

export const enum LogLevelType {
  OFF = 'OFF',
  ON = 'ON',
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR',
  DEBUG = 'DEBUG',
  TRACE = 'TRACE',
}
