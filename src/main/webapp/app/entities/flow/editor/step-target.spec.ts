import { IDataMapping } from 'app/entities/mapper/mapper.model';
import { IScript } from 'app/entities/script/script.model';
import { Flow } from 'app/shared/model/flow.model';

import { StepTargetContext, stepTarget } from './step-target';

const mapping = { id: 7, name: 'Order to invoice' } as IDataMapping;
const script = { id: 9, name: 'Add total', language: 'groovy', content: '' } as IScript;
const store = Object.assign(new Flow(2, 'Order store'), { editorType: 'flow' });

const context: StepTargetContext = {
  flowId: 5,
  apiId: 3,
  apiQuery: { operationId: 11, flow: 5 },
  callableFlows: [store],
  mappings: [mapping],
  scripts: [script],
};

describe('stepTarget', () => {
  it('opens the API of an Operation at that Operation', () => {
    expect(stepTarget('operation', {}, context)).toEqual({ link: ['/rest-apis', 3], queryParams: { operationId: 11, flow: 5 } });
    expect(stepTarget('operation', {}, { ...context, apiId: undefined })).toBeUndefined();
  });

  it('opens the Flow a Call Flow calls, in its own editor', () => {
    expect(stepTarget('callFlow', { options: 'transport=sync&targetFlowId=2&exchangePattern=InOnly' }, context)).toEqual({
      link: ['/flow/editor', 2],
      queryParams: { mode: 'edit', editor: 'flow', id: 2 },
    });
  });

  it('opens the Mapper a Mapper Step uses, by id or by name, leading back to the Flow', () => {
    const target = { link: ['/mappers', 7], queryParams: { flow: 5 } };

    expect(stepTarget('mapper', { options: 'mapperId=7' }, context)).toEqual(target);
    expect(stepTarget('mapper', { uri: 'Order to invoice' }, context)).toEqual(target);
  });

  it('opens the Script a code Step uses, leading back to the Flow', () => {
    expect(stepTarget('script', { uri: 'Add total', options: 'scriptId=9' }, context)).toEqual({
      link: ['/scripts', 9],
      queryParams: { flow: 5 },
    });
  });

  it('leads nowhere while nothing is chosen, or the chosen one is gone', () => {
    expect(stepTarget('callFlow', { options: 'transport=sync&exchangePattern=InOnly' }, context)).toBeUndefined();
    expect(stepTarget('callFlow', { options: 'targetFlowId=99' }, context)).toBeUndefined();
    expect(stepTarget('mapper', { options: 'mapperId=99' }, context)).toBeUndefined();
    expect(stepTarget('script', { uri: 'println "own code"' }, context)).toBeUndefined();
    expect(stepTarget('script', { options: 'scriptId=99' }, context)).toBeUndefined();
  });

  it('leads nowhere for any other Step', () => {
    expect(stepTarget('step', { uri: 'file://in', options: 'mapperId=7' }, context)).toBeUndefined();
    expect(stepTarget('response', {}, context)).toBeUndefined();
  });
});
