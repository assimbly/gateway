import { IApiParameter } from './api.model';
import { pathParameterNames, tidyPath, withPathParameters } from './path-parameters';

describe('Path parameters', () => {
  it('tidies a path: one leading slash, none doubled or at the end', () => {
    // pasted after the / a new Operation starts with
    expect(tidyPath('//{name}')).toBe('/{name}');
    expect(tidyPath('{name}')).toBe('/{name}');
    expect(tidyPath(' /customers//{id}/orders/ ')).toBe('/customers/{id}/orders');
    expect(tidyPath('/{name}')).toBe('/{name}');
  });

  it('keeps the path of the API itself', () => {
    expect(tidyPath('/')).toBe('/');
    expect(tidyPath('')).toBe('/');
    expect(tidyPath(undefined)).toBe('/');
  });

  it('reads the parameters of a path template in order', () => {
    expect(pathParameterNames('/customers/{customerId}/orders/{orderId}')).toEqual(['customerId', 'orderId']);
    expect(pathParameterNames('/customers')).toEqual([]);
  });

  it('follows the path template: added and required, removed with it, keeping their type and description', () => {
    const given: IApiParameter[] = [
      { name: 'id', in: 'path', type: 'integer', required: false, description: 'The customer' },
      { name: 'stale', in: 'path', type: 'string', required: true },
      { name: 'limit', in: 'query', type: 'integer', required: false },
    ];

    expect(withPathParameters('/{id}/orders/{orderId}', given)).toEqual([
      { name: 'id', in: 'path', type: 'integer', required: true, description: 'The customer' },
      { name: 'orderId', in: 'path', type: 'string', required: true, description: undefined },
      { name: 'limit', in: 'query', type: 'integer', required: false },
    ]);
  });
});
