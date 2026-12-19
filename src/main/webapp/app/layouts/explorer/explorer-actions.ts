import { inject } from '@angular/core';

import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, map, of, take } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { ApiService } from 'app/entities/api/api.service';
import { FlowDeleteDialogComponent } from 'app/entities/flow/flow-delete-dialog.component';
import { FlowMoveDialogComponent } from 'app/entities/flow/flow-move-dialog.component';
import { SavedStep } from 'app/entities/flow/flow-path';
import { MOVE_BLOCKED, handlerDeleteBlocked } from 'app/entities/flow/flow-status';
import { FlowService } from 'app/entities/flow/flow.service';
import { DEFAULT_DELETE_BLOCKED } from 'app/entities/integration/integration-actions';
import { IntegrationDeleteDialogComponent } from 'app/entities/integration/integration-delete-dialog.component';
import { IntegrationDialogComponent } from 'app/entities/integration/integration-dialog.component';
import { IntegrationFlowsService } from 'app/entities/integration/integration-flows.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

/** An item of a node's menu; `blocked` says why it can't be chosen. */
export interface ExplorerAction {
  label: string;
  icon: IconProp;
  danger?: boolean;
  blocked?: string;
  run: () => void;
}

/** What a node's menu needs besides its own Integration or Flow. */
export interface ActionContext {
  /** Every Integration of the Gateway: a Flow moves only with a second one, and the last one is never deleted. */
  integrations: IIntegration[];
  /** The Integration open on its canvas, and the Flow open in the Flow editor with its Integration: each holds its own copy. */
  open: { integration?: number; flow?: number; flowIntegration?: number };
  /** Opens the node's own page, as a click on it does. */
  openPage: () => void;
  /** Turns a Flow or Step node's name into a field. */
  rename: () => void;
  /** Deletes a Step node's Step, once the user confirms. */
  deleteStep: () => void;
}

export type ExplorerActions = (
  target: { integration: IIntegration } | { flow: IFlow } | { step: SavedStep; flow: IFlow },
  context: ActionContext,
) => Observable<ExplorerAction[]>;

export const FLOW_OPEN_IN_EDITOR = 'This Flow is open in the Flow editor. Do this there, or close it first.';
export const INTEGRATION_OPEN_ON_CANVAS = 'This Integration is open on its canvas. Do this there, or close it first.';
export const FLOW_ON_OPEN_CANVAS = "This Flow's Integration is open on its canvas. Close the canvas first.";
export const FLOW_OF_INTEGRATION_OPEN = 'A Flow of this Integration is open in the Flow editor. Close it first.';

/** Why a Flow can't be renamed, moved or deleted from the tree: the editor that has it open would store its own copy over the change. */
export function flowHeldOpen(flow: IFlow, open: ActionContext['open']): string | undefined {
  if (open.flow === flow.id) {
    return FLOW_OPEN_IN_EDITOR;
  }
  return open.integration !== undefined && open.integration === flow.integrationId ? FLOW_ON_OPEN_CANVAS : undefined;
}

/**
 * Makes what an Integration or a Flow node of the Explorer offers, each doing what it does on the tile or the row. A
 * Handler Flow's Operation is read when its menu opens. Call it where `inject` works.
 */
export function explorerActions(): ExplorerActions {
  const modals = inject(NgbModal);
  const flows = inject(FlowService);
  const integrationFlows = inject(IntegrationFlowsService);
  const apis = inject(ApiService);
  const account = inject(AccountService);

  const integrationActions = (integration: IIntegration, context: ActionContext, admin: boolean): ExplorerAction[] => {
    const onCanvas = context.open.integration === integration.id ? INTEGRATION_OPEN_ON_CANVAS : undefined;
    const flowOpen = context.open.flowIntegration === integration.id ? FLOW_OF_INTEGRATION_OPEN : undefined;
    const open: ExplorerAction = { label: 'Open', icon: 'folder-open', run: context.openPage };
    const exportIt: ExplorerAction = { label: 'Export', icon: 'file-export', run: () => flows.exportIntegrationConfiguration(integration) };
    const edit = (): void => {
      const dialog = modals.open(IntegrationDialogComponent, { backdrop: 'static', ariaLabelledBy: 'integration-dialog-title' });
      dialog.componentInstance.integration = integration;
    };
    // The dialog needs the Flows' status, as the overview has it, to keep running Flows from being deleted with it.
    const remove = (): void => {
      integrationFlows
        .states([integration.id!])
        .pipe(take(1))
        .subscribe(states => {
          const dialog = modals.open(IntegrationDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
          dialog.componentInstance.integration = integration;
          dialog.componentInstance.flows = states.get(integration.id!) ?? undefined;
          dialog.componentInstance.only = context.integrations.length === 1;
        });
    };
    if (!admin) {
      return [open, exportIt];
    }
    const deleteBlocked = integration.standalone ? DEFAULT_DELETE_BLOCKED : (onCanvas ?? flowOpen);
    return [
      open,
      { label: 'Edit', icon: 'pencil-alt', blocked: onCanvas, run: edit },
      exportIt,
      { label: 'Delete', icon: 'trash', danger: true, blocked: deleteBlocked, run: remove },
    ];
  };

  const flowActions = (flow: IFlow, context: ActionContext, admin: boolean, handlerBlock: string | undefined): ExplorerAction[] => {
    const exportIt: ExplorerAction = { label: 'Export', icon: 'file-export', run: () => flows.exportFlowConfiguration(flow) };
    // Without the Admin role there is no Flow editor to open, and nothing to change.
    if (!admin) {
      return [exportIt];
    }
    const inEditor = flowHeldOpen(flow, context.open);
    const move = (): void => {
      const dialog = modals.open(FlowMoveDialogComponent, { backdrop: 'static', ariaLabelledBy: 'flow-move-dialog-title' });
      dialog.componentInstance.flow = flow;
    };
    const remove = (): void => {
      const dialog = modals.open(FlowDeleteDialogComponent, { backdrop: 'static' });
      dialog.componentInstance.flow = flow;
    };
    return [
      { label: 'Open', icon: 'folder-open', run: context.openPage },
      { label: 'Rename', icon: 'edit', blocked: inEditor, run: context.rename },
      {
        label: 'Move to Integration',
        icon: 'exchange-alt',
        blocked: inEditor ?? (context.integrations.length < 2 ? MOVE_BLOCKED : undefined),
        run: move,
      },
      exportIt,
      { label: 'Delete', icon: 'trash', danger: true, blocked: inEditor ?? handlerBlock, run: remove },
    ];
  };

  // Only an Admin sees Steps. Rename and Delete are refused as the Flow editor refuses them.
  const stepActions = (step: SavedStep, flow: IFlow, context: ActionContext): ExplorerAction[] => {
    const inEditor = flowHeldOpen(flow, context.open);
    return [
      { label: 'Open', icon: 'folder-open', run: context.openPage },
      { label: 'Rename', icon: 'edit', blocked: inEditor ?? step.renameBlocked, run: context.rename },
      { label: 'Delete', icon: 'trash', danger: true, blocked: inEditor ?? step.deleteBlocked, run: context.deleteStep },
    ];
  };

  return (target, context) => {
    const admin = account.hasAnyAuthority('ROLE_ADMIN');
    if ('step' in target) {
      return of(stepActions(target.step, target.flow, context));
    }
    if ('integration' in target) {
      return of(integrationActions(target.integration, context, admin));
    }
    const { flow } = target;
    // Only an Admin gets Delete, so only for them is a Handler Flow's Operation read.
    const handler = admin && flow.editorType === 'api' ? apis.handlerOf(flow.id!) : of(undefined);
    return handler.pipe(map(info => flowActions(flow, context, admin, info ? handlerDeleteBlocked(info) : undefined)));
  };
}
