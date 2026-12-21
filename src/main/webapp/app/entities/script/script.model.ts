/** Code in one language that a Step of any Flow can use. */
export interface IScript {
  id?: number;
  name: string;
  description?: string | null;
  /** Lower case, one of `SCRIPT_LANGUAGES`. */
  language: string;
  content: string;
  sampleInput?: string | null;
  handlerFlowCount?: number;
  integrationId?: number | null;
  lastModifiedDate?: string | null;
}

/** A Flow with a Step that uses the Script. */
export interface IHandlerFlow {
  id: number;
  name: string;
  integrationId?: number | null;
  integrationName?: string | null;
}
