import { Params } from '@angular/router';

import { optionOf } from 'app/entities/integration/integration-graph';
import { IDataMapping } from 'app/entities/mapper/mapper.model';
import { IScript } from 'app/entities/script/script.model';
import { IFlow } from 'app/shared/model/flow.model';

import { flowEditorQuery } from '../flow-path';
import { scriptIdOption } from './code-step';
import { selectedMapperId } from './mapper-step-editor.component';

/** A page a Step leads to: the router link and its query parameters. */
export interface StepTarget {
  link: (string | number)[];
  queryParams: Params;
}

/** What the Flow editor knows that a Step may lead to. */
export interface StepTargetContext {
  flowId?: number;
  /** The API of a Handler Flow, and the query that opens it at the Operation. */
  apiId?: number;
  apiQuery?: Params;
  callableFlows: IFlow[];
  mappings: IDataMapping[];
  scripts: IScript[];
}

/**
 * What a double-click on a Step opens instead of the Step itself: the API of an Operation, the Flow a Call Flow calls,
 * or the Mapper or Script a Step uses. Undefined while none is chosen, or the chosen one no longer exists. The Flow
 * editor names the Step's panel; only these panels lead elsewhere.
 */
export function stepTarget(
  panel: string,
  step: { uri?: string | null; options?: string | null },
  context: StepTargetContext,
): StepTarget | undefined {
  const fromFlow = { flow: context.flowId };
  switch (panel) {
    case 'operation':
      return context.apiId ? { link: ['/rest-apis', context.apiId], queryParams: context.apiQuery ?? {} } : undefined;
    case 'callFlow': {
      const id = optionOf(step.options ?? undefined, 'targetFlowId');
      const flow = context.callableFlows.find(callable => String(callable.id) === id);
      return flow?.id ? { link: ['/flow/editor', flow.id], queryParams: flowEditorQuery(flow) } : undefined;
    }
    case 'mapper': {
      const id = selectedMapperId(context.mappings, step.uri, step.options);
      return id ? { link: ['/mappers', Number(id)], queryParams: fromFlow } : undefined;
    }
    case 'script': {
      const id = scriptIdOption(step.options);
      const script = context.scripts.find(known => String(known.id) === id);
      return script?.id ? { link: ['/scripts', script.id], queryParams: fromFlow } : undefined;
    }
    default:
      return undefined;
  }
}
