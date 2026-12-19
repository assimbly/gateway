import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { firstValueFrom, of, throwError } from 'rxjs';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { EventManager } from 'app/core/util/event-manager.service';
import { ApiService } from 'app/entities/api/api.service';
import { ConfirmDialogComponent } from 'app/entities/flow/editor/confirm-dialog.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { LinkService } from 'app/entities/link/link.service';
import { StepService } from 'app/entities/step/step.service';
import { IFlow } from 'app/shared/model/flow.model';
import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import { StepEdits, stepEdits } from './explorer-step-edits';

const link = (name: string, bound: 'in' | 'out', extra: Partial<ILink> = {}): ILink => ({ name, bound, transport: 'sync', ...extra });
const step = (id: number, stepType: string, links: ILink[], extra: Partial<IStep> = {}): IStep =>
  ({
    id,
    stepType,
    componentType: 'file',
    uri: `file:dir${id}`,
    coordinateX: id * 10,
    coordinateY: 0,
    flowId: 7,
    links,
    ...extra,
  }) as IStep;
/** The Flow's Error Step: not on the canvas, so never one the tree changes. */
const errorStep = step(20, 'ERROR', [], { componentType: 'log', uri: '' });

/** Source → Check → Sink, with an Error Step. */
const orders: IFlow = {
  id: 7,
  name: 'Orders',
  editorType: 'visual',
  autoStart: true,
  steps: [
    step(10, 'SOURCE', [link('7-12', 'out')]),
    step(12, 'ACTION', [link('7-12', 'in'), link('7-13', 'out')], { name: 'Check', componentType: 'log', uri: 'log:check' }),
    step(13, 'SINK', [link('7-13', 'in')]),
    errorStep,
  ],
};

/** Source → Content router: its Default branch to a Sink, Branch b1 through an Action to another Sink. */
const routed: IFlow = {
  id: 7,
  name: 'Routed',
  editorType: 'visual',
  autoStart: true,
  steps: [
    step(10, 'SOURCE', [link('7-11', 'out')]),
    step(
      11,
      'ROUTER',
      [link('7-11', 'in'), link('7-13', 'out'), link('7-14', 'out', { rule: 'b1', language: 'simple', expression: '${body}' })],
      {
        componentType: 'content',
        uri: 'content',
      },
    ),
    step(13, 'SINK', [link('7-13', 'in')]),
    step(14, 'ACTION', [link('7-14', 'in'), link('7-15', 'out')], { componentType: 'log', uri: 'log:b1' }),
    step(15, 'SINK', [link('7-15', 'in')]),
    errorStep,
  ],
};

describe('editing a Step from the Explorer', () => {
  let edits: StepEdits;
  let requests: string[];
  let flowFind: jest.Mock;
  let flowUpdate: jest.Mock;
  let stepsUpdate: jest.Mock;
  let stepDelete: jest.Mock;
  let linksDelete: jest.Mock;
  let linkCreate: jest.Mock;
  let handlerOf: jest.Mock;
  let modalOpen: jest.SpyInstance;
  let dialog: Record<string, unknown>;
  let broadcast: jest.SpyInstance;

  const respond = <T>(body: T) => of(new HttpResponse({ body }));
  /** The Steps sent to be updated. */
  const updated = (): IStep[] => stepsUpdate.mock.calls[0][0];
  const created = (): string[] => linkCreate.mock.calls.map(([sent]: [ILink]) => `${sent.name} ${sent.bound} ${sent.stepId}`);
  const confirmWith = (choice: string | undefined): void => {
    dialog = {};
    modalOpen.mockReturnValue({ componentInstance: dialog, result: choice ? Promise.resolve(choice) : Promise.reject() } as NgbModalRef);
  };

  beforeEach(() => {
    requests = [];
    const record =
      <T>(name: string, answer: (sent: T) => unknown) =>
      (sent: T) => {
        requests.push(`${name} ${typeof sent === 'object' ? '' : sent}`.trim());
        return respond(answer(sent));
      };
    flowFind = jest.fn(() => respond(orders));
    flowUpdate = jest.fn(record('update Flow', (flow: IFlow) => flow));
    stepsUpdate = jest.fn(record('update Steps', (steps: IStep[]) => steps));
    stepDelete = jest.fn(record('delete Step', () => null));
    linksDelete = jest.fn(record('delete Links of', () => null));
    linkCreate = jest.fn(record('create Link', (sent: ILink) => sent));
    handlerOf = jest.fn(() => of({ method: 'GET', fullPath: '/orders', declaredStatuses: [] }));
    TestBed.configureTestingModule({
      providers: [
        { provide: FlowService, useValue: { find: flowFind, update: flowUpdate } },
        { provide: StepService, useValue: { updateMultiple: stepsUpdate, delete: stepDelete } },
        { provide: LinkService, useValue: { deleteByStepId: linksDelete, create: linkCreate } },
        { provide: ApiService, useValue: { handlerOf } },
      ],
    });
    modalOpen = jest.spyOn(TestBed.inject(NgbModal), 'open');
    confirmWith('delete');
    broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    edits = TestBed.runInInjectionContext(() => stepEdits());
  });

  describe('rename', () => {
    it('stores the name on the Flow read fresh, leaving every other Step and every Link as it was, and announces it', async () => {
      expect(await firstValueFrom(edits.rename(7, '12', '  Validate '))).toBeUndefined();

      expect(flowFind).toHaveBeenCalledWith(7, expect.anything());
      expect(flowFind.mock.calls[0][1].get(HANDLES_OWN_ERRORS)).toBe(true);
      const [source, check, sink] = orders.steps!;
      expect(updated()).toEqual([source, { ...check, name: 'Validate' }, sink]);
      expect(requests).toEqual([
        'update Steps',
        'delete Links of 10',
        'delete Links of 12',
        'delete Links of 13',
        'create Link',
        'create Link',
        'create Link',
        'create Link',
      ]);
      expect(created()).toEqual(['7-12 out 10', '7-12 in 12', '7-13 out 12', '7-13 in 13']);
      expect(flowUpdate).not.toHaveBeenCalled();
      expect(stepDelete).not.toHaveBeenCalled();
      expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
    });

    it('takes the name away with an empty one, so the Step is known by its Component again', async () => {
      await firstValueFrom(edits.rename(7, '12', '   '));

      expect(updated()[1].name).toBeUndefined();
    });

    it('stores an unchanged name not at all', async () => {
      expect(await firstValueFrom(edits.rename(7, '12', 'Check '))).toBeUndefined();

      expect(requests).toEqual([]);
      expect(broadcast).not.toHaveBeenCalled();
    });

    it("lets a Handler Flow's Source, its Operation, be named, as the Flow editor does", async () => {
      flowFind.mockReturnValue(respond({ ...orders, editorType: 'api' }));

      expect(await firstValueFrom(edits.rename(7, '10', 'Incoming'))).toBeUndefined();
      expect(handlerOf).toHaveBeenCalledWith(7);
      expect(updated()[0].name).toBe('Incoming');
    });
  });

  describe('delete', () => {
    it('joins the Steps around a deleted Action, after asking', async () => {
      expect(await firstValueFrom(edits.remove(7, '12'))).toBeUndefined();

      expect(modalOpen).toHaveBeenCalledWith(ConfirmDialogComponent, { backdrop: 'static' });
      expect(dialog['title']).toBe('Delete this Step?');
      expect(dialog['message']).toBe(
        'Check is deleted from the Flow Orders. The Steps before and after it are joined. A running Flow keeps the Step until it is restarted.',
      );
      expect(dialog['choices']).toEqual([
        { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
        { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
      ]);
      expect(updated().map(sent => sent.id)).toEqual([10, 13]);
      expect(requests).toEqual([
        'update Steps',
        'delete Links of 10',
        'delete Links of 13',
        'delete Links of 12',
        'delete Step 12',
        'create Link',
        'create Link',
      ]);
      expect(created()).toEqual(['7-13 out 10', '7-13 in 13']);
      expect(flowUpdate).not.toHaveBeenCalled();
      expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
    });

    it('leaves an open end after a deleted Sink, which makes the Flow a Draft that no longer starts automatically', async () => {
      await firstValueFrom(edits.remove(7, '13'));

      expect(dialog['message']).toBe(
        'File is deleted from the Flow Orders. The Flow becomes a Draft, so it no longer starts automatically. A running Flow keeps the Step until it is restarted.',
      );
      expect(flowUpdate).toHaveBeenCalledWith({ ...orders, autoStart: false });
      expect(requests[0]).toBe('update Flow');
      expect(updated().map(sent => sent.id)).toEqual([10, 12]);
      expect(stepDelete).toHaveBeenCalledWith(13);
      expect(created()).toEqual(['7-12 out 10', '7-12 in 12']);
    });

    it("deletes a Router with its other Branches' Steps, its Default branch taking its place", async () => {
      flowFind.mockReturnValue(respond(routed));

      await firstValueFrom(edits.remove(7, '11'));

      expect(dialog['message']).toBe(
        'Content router is deleted from the Flow Routed. Its Default branch takes its place. 2 other Steps go with it: Log Data, File. A running Flow keeps these Steps until it is restarted.',
      );
      expect(updated().map(sent => sent.id)).toEqual([10, 13]);
      expect(stepDelete.mock.calls.map(([id]) => id)).toEqual([11, 14, 15]);
      expect(linksDelete.mock.calls.map(([id]) => id)).toEqual([10, 13, 11, 14, 15]);
      expect(created()).toEqual(['7-13 out 10', '7-13 in 13']);
    });

    it('deletes the only Step of a Branch with its Branch', async () => {
      flowFind.mockReturnValue(
        respond({
          ...routed,
          steps: routed
            .steps!.filter(each => each.id !== 14)
            .map(each => (each.id === 15 ? { ...each, links: [link('7-14', 'in')] } : each)),
        }),
      );

      await firstValueFrom(edits.remove(7, '15'));

      expect(dialog['message']).toBe(
        'File is deleted from the Flow Routed. Its Branch goes with it. A running Flow keeps the Step until it is restarted.',
      );
      expect(stepDelete.mock.calls.map(([id]) => id)).toEqual([15]);
      expect(created()).toEqual(['7-11 out 10', '7-11 in 11', '7-13 out 11', '7-13 in 13']);
    });

    it('stores nothing when the dialog is closed without Delete', async () => {
      confirmWith(undefined);

      expect(await firstValueFrom(edits.remove(7, '12'))).toBeUndefined();
      expect(requests).toEqual([]);
      expect(broadcast).not.toHaveBeenCalled();
    });

    it('refuses the Source without asking, and requests nothing', async () => {
      expect(await firstValueFrom(edits.remove(7, '10'))).toBe("The Source can't be deleted: every Flow starts with one.");

      expect(modalOpen).not.toHaveBeenCalled();
      expect(requests).toEqual([]);
    });
  });

  it("never sends, deletes or drops the Flow's Error Step", async () => {
    await firstValueFrom(edits.remove(7, '13'));
    await firstValueFrom(edits.rename(7, '12', 'Validate'));

    const sent = stepsUpdate.mock.calls.flatMap(([steps]: [IStep[]]) => steps.map(each => each.id));
    expect(sent).not.toContain(20);
    expect(stepDelete).not.toHaveBeenCalledWith(20);
    expect(linksDelete).not.toHaveBeenCalledWith(20);
  });

  it('refuses a Flow the Flow editor only shows, with its reason', async () => {
    flowFind.mockReturnValue(respond({ ...orders, steps: [...orders.steps!, step(30, 'ROUTE', [])] }));

    expect(await firstValueFrom(edits.rename(7, '12', 'Validate'))).toBe("This Flow uses Step types the designer can't edit: ROUTE.");
    expect(await firstValueFrom(edits.remove(7, '12'))).toBe("This Flow uses Step types the designer can't edit: ROUTE.");
    expect(requests).toEqual([]);
  });

  it('says so when the Step is no longer in the Flow', async () => {
    expect(await firstValueFrom(edits.rename(7, '99', 'Validate'))).toBe('This Step is no longer in the Flow.');
    expect(requests).toEqual([]);
  });

  it("says why a request failed, in the Gateway's words when it gave them", async () => {
    stepsUpdate.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Name too long.' } })));
    expect(await firstValueFrom(edits.rename(7, '12', 'Validate'))).toBe('Name too long.');

    linkCreate.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    expect(await firstValueFrom(edits.remove(7, '12'))).toBe('The Step could not be deleted.');
    flowFind.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    expect(await firstValueFrom(edits.rename(7, '12', 'Validate'))).toBe('The Step could not be renamed.');
    expect(broadcast).not.toHaveBeenCalled();
  });
});
