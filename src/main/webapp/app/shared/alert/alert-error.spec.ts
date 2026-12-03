import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AlertModel, AlertService, EventManager } from 'app/core/util';
import { MESSAGE_ERROR_HEADER_NAME, MESSAGE_PARAM_HEADER_NAME } from 'app/shared/jhipster/constants';
import { ProblemWithMessageType } from 'app/shared/jhipster/problem-details';

import { AlertError } from './alert-error';

describe('Alert Error Component', () => {
  let comp: AlertError;
  let fixture: ComponentFixture<AlertError>;
  let eventManager: EventManager;
  let alertService: AlertService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [EventManager, AlertService],
    });
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AlertError);
    comp = fixture.componentInstance;
    eventManager = TestBed.inject(EventManager);
    alertService = TestBed.inject(AlertService);
    alertService.addAlert = (alert: AlertModel, alerts?: WritableSignal<AlertModel[]>) => {
      alerts?.update(current => [...current, alert]);
      return alert;
    };
  });

  describe('Error Handling', () => {
    it('should display an alert on status 0', () => {
      // GIVEN
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 0 } });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Server not reachable');
    });

    it('should display a repeated error only once while it is shown', () => {
      // GIVEN
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 0 } });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 0 } });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 0 } });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Server not reachable');
    });

    it('should display the error again after the user closed it', () => {
      // GIVEN
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 0 } });
      comp.alerts.set([]);
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 0 } });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
    });

    it('should display an alert on status 404', () => {
      // GIVEN
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { status: 404 } });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Not found');
    });

    it('should display an alert on generic error', () => {
      // GIVEN
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { error: { message: 'Error Message' } } });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: { error: 'Second Error Message' } });
      // THEN
      expect(comp.alerts()).toHaveLength(2);
      expect(comp.alerts()[0].message).toBe('Error Message');
      expect(comp.alerts()[1].message).toBe('Second Error Message');
    });

    it('should display an alert on status 400 for generic error', () => {
      // GIVEN
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders(),
        status: 400,
        statusText: 'Bad Request',
        error: {
          type: ProblemWithMessageType,
          title: 'Bad Request',
          status: 400,
          path: '/api/foos',
          message: 'error.validation',
        },
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('error.validation');
    });

    it('should display an alert on status 400 for generic error without message', () => {
      // GIVEN
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders(),
        status: 400,
        error: 'Bad Request',
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Bad Request');
    });

    it('should display an alert on status 400 for invalid parameters', () => {
      // GIVEN
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders(),
        status: 400,
        statusText: 'Bad Request',
        error: {
          type: ProblemWithMessageType,
          title: 'Method argument not valid',
          status: 400,
          path: '/api/foos',
          message: 'error.validation',
          fieldErrors: [{ objectName: 'foo', field: 'minField', message: 'Min' }],
        },
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Error on field "minField"');
    });

    it('should display an alert on status 400 for error headers', () => {
      // GIVEN
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders().append(MESSAGE_ERROR_HEADER_NAME, 'header.error').append(MESSAGE_PARAM_HEADER_NAME, 'foo'),
        status: 400,
        statusText: 'Bad Request',
        error: {
          status: 400,
          message: 'error.validation',
        },
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('header.error');
    });

    it('should display an alert on status 500 with detail', () => {
      // GIVEN
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders(),
        status: 500,
        statusText: 'Internal server error',
        error: {
          status: 500,
          message: 'error.http.500',
          detail: 'Detailed error message',
        },
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Detailed error message');
    });

    it('should display an alert on status 502 without a body', () => {
      // GIVEN a proxy that cannot reach the backend
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders(),
        status: 502,
        statusText: 'Bad Gateway',
        error: null,
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Http failure response for http://localhost:8080/api/foos: 502 Bad Gateway');
    });

    it('should display an alert on status 400 without a body', () => {
      // GIVEN
      const response = new HttpErrorResponse({
        url: 'http://localhost:8080/api/foos',
        headers: new HttpHeaders(),
        status: 400,
        statusText: 'Bad Request',
        error: null,
      });
      eventManager.broadcast({ name: 'gatewayApp.httpError', content: response });
      // THEN
      expect(comp.alerts()).toHaveLength(1);
      expect(comp.alerts()[0].message).toBe('Http failure response for http://localhost:8080/api/foos: 400 Bad Request');
    });
  });
});
