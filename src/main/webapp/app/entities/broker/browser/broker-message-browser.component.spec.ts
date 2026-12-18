import { HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';

import { BrokerMessageBrowserComponent, isMissingEndpoint } from './broker-message-browser.component';

// What the app gets: the Broker's bare text, which Angular can't read as the JSON it is labelled as
const notFound = new HttpErrorResponse({ status: 400, error: 'Endpoint 1056 not found' });
const otherError = new HttpErrorResponse({ status: 400, error: { message: 'Broker not started', status: 400 } });

describe('Broker message browser', () => {
  it.each([
    ['the Broker has no such queue', notFound, true],
    ['the same answer as JSON', new HttpErrorResponse({ status: 400, error: { message: 'Endpoint 1056 not found', status: 400 } }), true],
    ['another error', otherError, false],
    ['a server error', new HttpErrorResponse({ status: 500, error: { message: 'Endpoint 1056 not found' } }), false],
  ])('tells %s apart', (_, response, missing) => {
    expect(isMissingEndpoint(response)).toBe(missing);
  });

  /** The browser on a queue whose count and browse calls both answer with the error, without rendering it. */
  function browser(error: HttpErrorResponse): { component: BrokerMessageBrowserComponent; addAlert: jest.Mock } {
    const component = Object.create(BrokerMessageBrowserComponent.prototype) as BrokerMessageBrowserComponent;
    const addAlert = jest.fn();
    Object.assign(component, {
      brokerService: { countMessages: () => throwError(() => error), browseMessages: () => throwError(() => error) },
      alertService: { addAlert },
      changeDetector: { detectChanges: jest.fn() },
      brokerType: 'artemis',
      endpointType: 'queue',
      endpointName: '1056',
      page: 1,
      numberOfMessages: 100,
      isLoading: true,
    });
    return { component, addAlert };
  }

  it('says a queue is not on the Broker yet, instead of alerting an error', () => {
    const { component, addAlert } = browser(notFound);

    component.getMessages();

    expect(component.endpointMissing).toBe(true);
    expect(component.isLoading).toBe(false);
    expect(addAlert).not.toHaveBeenCalled();
  });

  it('still alerts any other error', () => {
    const { component, addAlert } = browser(otherError);

    component.getMessages();

    expect(component.endpointMissing).toBe(false);
    expect(addAlert).toHaveBeenCalled();
  });

  it('looks again on Refresh, once the Flow may have started', () => {
    const { component } = browser(notFound);
    component.getMessages();
    Object.assign(component, {
      brokerService: { countMessages: () => throwError(() => otherError), browseMessages: () => throwError(() => otherError) },
    });

    component.getMessages();

    expect(component.endpointMissing).toBe(false);
  });
});
