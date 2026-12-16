import { IFlow } from 'app/shared/model//flow.model';
import { IEnvironmentVariables } from 'app/shared/model//environment-variables.model';

export const enum GatewayType {
  FULL = 'FULL',
  CONNECTOR = 'CONNECTOR',
  BROKER = 'BROKER',
}

export const enum EnvironmentType {
  DEVELOPMENT = 'DEVELOPMENT',
  TEST = 'TEST',
  ACCEPTANCE = 'ACCEPTANCE',
  PRODUCTION = 'PRODUCTION',
}

export const enum ConnectorType {
  CAMEL = 'CAMEL',
  SPRINGINTEGRATION = 'SPRINGINTEGRATION',
  CURL = 'CURL',
}

export interface IIntegration {
  id?: number;
  name?: string;
  description?: string | null;
  type?: GatewayType;
  environmentName?: string;
  stage?: EnvironmentType;
  connectorType?: ConnectorType;
  defaultFromComponentType?: string;
  defaultToComponentType?: string;
  defaultErrorComponentType?: string;
  flows?: IFlow[];
  environmentVariables?: IEnvironmentVariables[];
  /** How many Systems are placed on its canvas; read-only. */
  systemCount?: number;
  /** Whether it is the Default Integration, which holds the Standalone Flows; read-only. */
  standalone?: boolean;
}

/** A System: an application outside Assimbly, such as SAP, defined once for the whole Gateway and placed on any canvas. */
export interface ISystem {
  id?: number;
  name: string;
  description?: string | null;
  /** Its website: an http or https url, opened from its card on the canvas. */
  url?: string | null;
  /** The Integrations whose canvas it is placed on, by name; read-only. */
  integrations?: { id: number; name: string }[];
}

/**
 * Which way messages go on a line between a System and a Flow: TO_FLOW when the System sends to the Flow, FROM_FLOW when
 * the Flow sends to the System, ENRICH when the Flow asks the System and carries on with its answer.
 */
export type LineDirection = 'TO_FLOW' | 'FROM_FLOW' | 'ENRICH';

/** A line between a System on an Integration's canvas and a Flow. */
export interface ISystemLine {
  id?: number;
  flowId: number;
  direction: LineDirection;
}

/**
 * A System, an application outside Assimbly, as placed on one Integration's canvas, with its lines to Flows. A System is
 * placed at most once per Integration.
 */
export interface ISystemPlacement {
  /** Unset for a System placed since the last save. */
  id?: number;
  systemId: number;
  name: string;
  description?: string | null;
  url?: string | null;
  /** Unset until the user places it; the canvas then puts it beside the Flows. */
  x?: number | null;
  y?: number | null;
  lines: ISystemLine[];
}

/** The settings that hold for the whole Gateway; each Integration keeps a copy, and saving them writes to all. */
export interface IGatewaySettings {
  type?: GatewayType;
  stage?: EnvironmentType;
  environmentName?: string;
  connectorType?: ConnectorType;
  defaultFromComponentType?: string;
  defaultToComponentType?: string;
  defaultErrorComponentType?: string;
}

export class Integration implements IIntegration {
  constructor(
    public id?: number,
    public name?: string,
    public type?: GatewayType,
    public environmentName?: string,
    public stage?: EnvironmentType,
    public connectorType?: ConnectorType,
    public defaultFromComponentType?: string,
    public defaultToComponentType?: string,
    public defaultErrorComponentType?: string,
    public flows?: IFlow[],
    public environmentVariables?: IEnvironmentVariables[],
    public description?: string | null,
  ) {}
}
