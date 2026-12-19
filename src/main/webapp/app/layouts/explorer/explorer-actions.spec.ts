import { TestBed } from '@angular/core/testing';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { firstValueFrom, of } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { ApiService } from 'app/entities/api/api.service';
import { FlowDeleteDialogComponent } from 'app/entities/flow/flow-delete-dialog.component';
import { FlowMoveDialogComponent } from 'app/entities/flow/flow-move-dialog.component';
import { SavedStep } from 'app/entities/flow/flow-path';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationDeleteDialogComponent } from 'app/entities/integration/integration-delete-dialog.component';
import { IntegrationDialogComponent } from 'app/entities/integration/integration-dialog.component';
import { IntegrationFlowsService } from 'app/entities/integration/integration-flows.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

import { ActionContext, ExplorerAction, ExplorerActions, explorerActions } from './explorer-actions';

const orderProcess: IIntegration = { id: 3, name: 'Order process' };
const defaultIntegration: IIntegration = { id: 1, name: 'default', standalone: true };
const orders: IFlow = { id: 7, name: 'Orders', editorType: 'visual', integrationId: 3 };
const handlerFlow: IFlow = { id: 9, name: 'Get orders', editorType: 'api', integrationId: 3 };

describe('the actions of an Explorer node', () => {
  let actions: ExplorerActions;
  let admin: boolean;
  let open: jest.SpyInstance;
  let componentInstance: Record<string, unknown>;
  let handlerOf: jest.Mock;
  let states: jest.Mock;
  let exportIntegration: jest.Mock;
  let exportFlow: jest.Mock;
  const context = (extra: Partial<ActionContext> = {}): ActionContext => ({
    integrations: [defaultIntegration, orderProcess],
    open: {},
    openPage: jest.fn(),
    rename: jest.fn(),
    deleteStep: jest.fn(),
    ...extra,
  });
  const itemsOf = (target: Parameters<ExplorerActions>[0], given = context()): Promise<ExplorerAction[]> =>
    firstValueFrom(actions(target, given));
  /** Each item as its label, and why it is blocked. */
  const shown = (items: ExplorerAction[]): (string | undefined)[][] => items.map(item => [item.label, item.blocked]);
  const item = (items: ExplorerAction[], label: string): ExplorerAction => items.find(each => each.label === label)!;

  beforeEach(() => {
    admin = true;
    handlerOf = jest.fn(() => of({ apiName: 'Shop', method: 'GET', fullPath: '/orders' }));
    states = jest.fn(() => of(new Map([[3, [{ id: 7, name: 'Orders', status: 'active' }]]])));
    exportIntegration = jest.fn();
    exportFlow = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: { hasAnyAuthority: () => admin } },
        { provide: ApiService, useValue: { handlerOf } },
        { provide: IntegrationFlowsService, useValue: { states } },
        { provide: FlowService, useValue: { exportIntegrationConfiguration: exportIntegration, exportFlowConfiguration: exportFlow } },
      ],
    });
    componentInstance = {};
    open = jest.spyOn(TestBed.inject(NgbModal), 'open').mockReturnValue({ componentInstance } as NgbModalRef);
    actions = TestBed.runInInjectionContext(() => explorerActions());
  });

  describe('of an Integration', () => {
    it('offers an Admin Open, Edit, Export and Delete', async () => {
      const items = await itemsOf({ integration: orderProcess });

      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Edit', undefined],
        ['Export', undefined],
        ['Delete', undefined],
      ]);
      expect(items.map(each => [each.icon, !!each.danger])).toEqual([
        ['folder-open', false],
        ['pencil-alt', false],
        ['file-export', false],
        ['trash', true],
      ]);
    });

    it('offers a user without the Admin role Open and Export', async () => {
      admin = false;

      expect(shown(await itemsOf({ integration: orderProcess }))).toEqual([
        ['Open', undefined],
        ['Export', undefined],
      ]);
    });

    it('keeps the Default Integration from being deleted, as its tile does', async () => {
      const items = await itemsOf({ integration: defaultIntegration });

      expect(item(items, 'Delete').blocked).toBe("The Default Integration holds the Standalone Flows, so it can't be deleted.");
    });

    it('leaves Edit and Delete to the canvas that has the Integration open', async () => {
      const items = await itemsOf({ integration: orderProcess }, context({ open: { integration: 3 } }));

      const reason = 'This Integration is open on its canvas. Do this there, or close it first.';
      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Edit', reason],
        ['Export', undefined],
        ['Delete', reason],
      ]);
    });

    it('keeps an Integration whose Flow is open in the Flow editor from being deleted', async () => {
      const items = await itemsOf({ integration: orderProcess }, context({ open: { flow: 7, flowIntegration: 3 } }));

      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Edit', undefined],
        ['Export', undefined],
        ['Delete', 'A Flow of this Integration is open in the Flow editor. Close it first.'],
      ]);
    });

    it('opens the canvas, exports, and opens the dialog of Edit with the Integration', async () => {
      const given = context();
      const items = await itemsOf({ integration: orderProcess }, given);

      item(items, 'Open').run();
      expect(given.openPage).toHaveBeenCalled();
      item(items, 'Export').run();
      expect(exportIntegration).toHaveBeenCalledWith(orderProcess);
      item(items, 'Edit').run();
      expect(open).toHaveBeenCalledWith(IntegrationDialogComponent, { backdrop: 'static', ariaLabelledBy: 'integration-dialog-title' });
      expect(componentInstance['integration']).toBe(orderProcess);
    });

    it('reads the Flows with their status before the dialog of Delete opens, as the overview has them', async () => {
      const items = await itemsOf({ integration: orderProcess }, context({ integrations: [orderProcess] }));

      item(items, 'Delete').run();

      expect(states).toHaveBeenCalledWith([3]);
      expect(open).toHaveBeenCalledWith(IntegrationDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
      expect(componentInstance).toEqual({
        integration: orderProcess,
        flows: [{ id: 7, name: 'Orders', status: 'active' }],
        only: true,
      });
    });

    it('lets the dialog of Delete ask the Gateway when the Flows could not be read', async () => {
      states.mockReturnValue(of(new Map([[3, null]])));
      const items = await itemsOf({ integration: orderProcess });

      item(items, 'Delete').run();

      expect(componentInstance).toEqual({ integration: orderProcess, flows: undefined, only: false });
    });
  });

  describe('of a Flow', () => {
    it('offers an Admin Open, Rename, Move to Integration, Export and Delete, without reading a handler', async () => {
      const items = await itemsOf({ flow: orders });

      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Rename', undefined],
        ['Move to Integration', undefined],
        ['Export', undefined],
        ['Delete', undefined],
      ]);
      expect(items.map(each => each.icon)).toEqual(['folder-open', 'edit', 'exchange-alt', 'file-export', 'trash']);
      expect(item(items, 'Delete').danger).toBe(true);
      expect(handlerOf).not.toHaveBeenCalled();
    });

    it('offers a user without the Admin role Export only', async () => {
      admin = false;

      expect(shown(await itemsOf({ flow: handlerFlow }))).toEqual([['Export', undefined]]);
      expect(handlerOf).not.toHaveBeenCalled();
    });

    it('keeps a Handler Flow from being deleted on its own, naming its Operation, read when the menu opens', async () => {
      const items = await itemsOf({ flow: handlerFlow });

      expect(handlerOf).toHaveBeenCalledWith(9);
      expect(item(items, 'Delete').blocked).toBe(
        'This Flow handles GET /orders of the API Shop. Delete that Operation instead; its Handler Flow goes with it.',
      );
    });

    it('lets an api Flow that handles no Operation be deleted', async () => {
      handlerOf.mockReturnValue(of(undefined));

      expect(item(await itemsOf({ flow: handlerFlow }), 'Delete').blocked).toBeUndefined();
    });

    it('has nowhere to move a Flow to while the Gateway has one Integration', async () => {
      const items = await itemsOf({ flow: orders }, context({ integrations: [orderProcess] }));

      expect(item(items, 'Move to Integration').blocked).toBe('Add a second Integration to move this Flow to.');
    });

    it('leaves Rename, Move and Delete to the Flow editor that has the Flow open', async () => {
      const items = await itemsOf({ flow: handlerFlow }, context({ open: { flow: 9 } }));

      const reason = 'This Flow is open in the Flow editor. Do this there, or close it first.';
      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Rename', reason],
        ['Move to Integration', reason],
        ['Export', undefined],
        ['Delete', reason],
      ]);
    });

    it('leaves the Flows of the canvas that is open alone: its Save would store its own copy over the change', async () => {
      const items = await itemsOf({ flow: orders }, context({ open: { integration: 3 } }));

      const reason = "This Flow's Integration is open on its canvas. Close the canvas first.";
      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Rename', reason],
        ['Move to Integration', reason],
        ['Export', undefined],
        ['Delete', reason],
      ]);
      expect(shown(await itemsOf({ flow: orders }, context({ open: { integration: 1 } }))).map(([, blocked]) => blocked)).toEqual(
        Array(5).fill(undefined),
      );
    });

    it('opens the Flow editor, renames in place, exports, and opens the dialogs of Move and Delete with the Flow', async () => {
      const given = context();
      const items = await itemsOf({ flow: orders }, given);

      item(items, 'Open').run();
      expect(given.openPage).toHaveBeenCalled();
      item(items, 'Rename').run();
      expect(given.rename).toHaveBeenCalled();
      item(items, 'Export').run();
      expect(exportFlow).toHaveBeenCalledWith(orders);

      item(items, 'Move to Integration').run();
      expect(open).toHaveBeenLastCalledWith(FlowMoveDialogComponent, { backdrop: 'static', ariaLabelledBy: 'flow-move-dialog-title' });
      expect(componentInstance['flow']).toBe(orders);

      componentInstance = {};
      open.mockReturnValue({ componentInstance } as NgbModalRef);
      item(items, 'Delete').run();
      expect(open).toHaveBeenLastCalledWith(FlowDeleteDialogComponent, { backdrop: 'static' });
      expect(componentInstance['flow']).toBe(orders);
    });
  });

  describe('of a Step', () => {
    const check: SavedStep = { id: '12', name: 'Check', ownName: 'Check', label: 'Log Data' };

    it('offers Open, Rename and Delete, each run by the tree', async () => {
      const given = context();
      const items = await itemsOf({ step: check, flow: orders }, given);

      expect(shown(items)).toEqual([
        ['Open', undefined],
        ['Rename', undefined],
        ['Delete', undefined],
      ]);
      expect(items.map(each => [each.icon, !!each.danger])).toEqual([
        ['folder-open', false],
        ['edit', false],
        ['trash', true],
      ]);
      item(items, 'Open').run();
      item(items, 'Rename').run();
      item(items, 'Delete').run();
      expect([given.openPage, given.rename, given.deleteStep].map(run => (run as jest.Mock).mock.calls.length)).toEqual([1, 1, 1]);
      expect(handlerOf).not.toHaveBeenCalled();
    });

    it('refuses what the Flow editor refuses, in its words', async () => {
      const source: SavedStep = {
        id: '10',
        name: 'File',
        label: 'File',
        deleteBlocked: "The Source can't be deleted: every Flow starts with one.",
      };

      expect(shown(await itemsOf({ step: source, flow: orders }))).toEqual([
        ['Open', undefined],
        ['Rename', undefined],
        ['Delete', "The Source can't be deleted: every Flow starts with one."],
      ]);
    });

    it('leaves the Steps of a Flow that an editor has open alone', async () => {
      const blocked = { ...check, renameBlocked: 'Read only.', deleteBlocked: 'Read only.' };

      expect(shown(await itemsOf({ step: blocked, flow: orders }, context({ open: { flow: 7 } })))).toEqual([
        ['Open', undefined],
        ['Rename', 'This Flow is open in the Flow editor. Do this there, or close it first.'],
        ['Delete', 'This Flow is open in the Flow editor. Do this there, or close it first.'],
      ]);
      expect(shown(await itemsOf({ step: blocked, flow: orders }, context({ open: { integration: 3 } }))).map(([, why]) => why)).toEqual([
        undefined,
        "This Flow's Integration is open on its canvas. Close the canvas first.",
        "This Flow's Integration is open on its canvas. Close the canvas first.",
      ]);
      expect(shown(await itemsOf({ step: blocked, flow: orders })).map(([, why]) => why)).toEqual([undefined, 'Read only.', 'Read only.']);
    });
  });
});
