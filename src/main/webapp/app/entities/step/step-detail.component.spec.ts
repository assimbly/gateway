import { HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';

import { AccountService } from 'app/core/auth/account.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { DocsUrlService } from 'app/shared/empty-state';

import { StepDetailComponent } from './step-detail.component';

/** A small File schema: a path part and an Option under each heading, one for a Source only and one for a Sink only. */
const FILE_SCHEMA = {
  component: { syntax: 'file:directoryName' },
  properties: {
    directoryName: {
      kind: 'path',
      displayName: 'Directory Name',
      group: 'common',
      type: 'string',
      required: true,
      description: 'The directory.',
    },
    fileName: { kind: 'parameter', displayName: 'File Name', group: 'common', type: 'string', required: true, description: 'The file.' },
    delete: { kind: 'parameter', displayName: 'Delete', group: 'consumer', label: 'consumer', type: 'boolean', defaultValue: false },
    fileExist: {
      kind: 'parameter',
      displayName: 'File Exist',
      group: 'producer',
      label: 'producer',
      type: 'object',
      enum: ['Override', 'Append', 'Fail'],
      defaultValue: 'Override',
    },
    bufferSize: {
      kind: 'parameter',
      displayName: 'Buffer Size',
      group: 'advanced',
      label: 'advanced',
      type: 'integer',
      defaultValue: 131072,
    },
    password: { kind: 'parameter', displayName: 'Password', group: 'security', label: 'security', type: 'string', secret: true },
  },
};

describe('Steps → a Component', () => {
  let harness: RouterTestingHarness;
  let getComponentOptions: jest.Mock<Observable<unknown>, [string, string?]>;

  async function open(url: string, schema: Observable<unknown> = of(new HttpResponse({ body: FILE_SCHEMA }))): Promise<void> {
    getComponentOptions = jest.fn((_component: string, _type?: string) => schema);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'steps', children: [] },
            { path: 'steps/:component', component: StepDetailComponent },
          ],
          withComponentInputBinding(),
        ),
        { provide: AccountService, useValue: { account: signal(null), hasAnyAuthority: () => false } },
        { provide: DocsUrlService, useValue: { url: signal('https://wiki'), load: jest.fn() } },
        {
          provide: FlowService,
          useValue: { getComponentOptions, getCamelDocUrl: () => of(new HttpResponse({ body: 'https://camel' })) },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await settle();
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  const page = (): HTMLElement => harness.routeNativeElement!;
  const texts = (selector: string): string[] => [...page().querySelectorAll(selector)].map(element => element.textContent!.trim());
  const optionNames = (heading: string): string[] =>
    [...page().querySelectorAll(`[data-cy=step-options-${heading}] tbody tr`)].map(row => row.getAttribute('data-option')!);

  it("shows File's title, id, Step types and both documentation links, with the path back to the Catalog", async () => {
    await open('/steps/file');

    expect(page().querySelector('h1')!.textContent!.trim()).toBe('File');
    expect(page().querySelector('[data-cy=step-id]')!.textContent!.trim()).toBe('file');
    expect(texts('[data-cy=step-type]')).toEqual(['Source', 'Action', 'Sink']);
    expect(page().querySelector('[data-cy=editor-breadcrumb] a')!.getAttribute('href')).toBe('/steps');

    const camel = page().querySelector<HTMLAnchorElement>('[data-cy=step-camel-docs]')!;
    const wiki = page().querySelector<HTMLAnchorElement>('[data-cy=step-wiki-docs]')!;
    expect(camel.getAttribute('href')).toBe('https://camel/file-component.html');
    expect(wiki.getAttribute('href')).toBe('https://wiki/component-file');
    for (const link of [camel, wiki]) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('shows the path syntax and its parts, and the Options under Common, Advanced and Security with required, default and enum', async () => {
    await open('/steps/file');

    expect(getComponentOptions).toHaveBeenCalledWith('file', 'source');
    expect(page().querySelector('[data-cy=step-syntax]')!.textContent!.trim()).toBe('file:directoryName');
    expect(texts('h3')).toEqual(['Path', 'Common', 'Advanced', 'Security']);
    expect(optionNames('Path')).toEqual(['directoryName']);
    expect(optionNames('Common')).toEqual(['delete', 'fileName']);
    expect(optionNames('Advanced')).toEqual(['bufferSize']);
    expect(optionNames('Security')).toEqual(['password']);

    expect(page().querySelector('[data-option=fileName] [data-cy=step-option-required]')).not.toBeNull();
    expect(page().querySelector('[data-option=delete] [data-cy=step-option-required]')).toBeNull();
    expect(page().querySelector('[data-option=bufferSize] [data-cy=step-option-default]')!.textContent!.trim()).toBe('131072');
  });

  it('asks the schema as a Sink with ?role=sink, showing the enum of a Sink Option and leaving out an Option for a Source only', async () => {
    await open('/steps/file?role=sink');

    expect(getComponentOptions).toHaveBeenCalledWith('file', 'sink');
    expect(texts('[data-cy=step-role].active')).toEqual(['Action and Sink']);
    expect(optionNames('Common')).toEqual(['fileExist', 'fileName']);
    expect(texts('[data-option=fileExist] [data-cy=step-option-enum] code')).toEqual(['Override', 'Append', 'Fail']);
    expect(page().querySelector('[data-option=fileExist] [data-cy=step-option-default]')!.textContent!.trim()).toBe('Override');
  });

  it('keeps the chosen Step type in the address, and leaves it out for the first', async () => {
    await open('/steps/file');
    expect(texts('[data-cy=step-role]')).toEqual(['Source', 'Action and Sink']);

    page().querySelectorAll<HTMLButtonElement>('[data-cy=step-role]')[1].click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/steps/file?role=sink');
    expect(getComponentOptions).toHaveBeenLastCalledWith('file', 'sink');

    page().querySelectorAll<HTMLButtonElement>('[data-cy=step-role]')[0].click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/steps/file');
  });

  it('has no switch for a Component with one Step type', async () => {
    await open('/steps/atom');

    expect(texts('[data-cy=step-type]')).toEqual(['Source']);
    expect(page().querySelector('[data-cy=step-role]')).toBeNull();
    expect(getComponentOptions).toHaveBeenCalledWith('atom', 'source');
  });

  it("names a Fixed-slot Router's Branches", async () => {
    await open('/steps/split', of(new HttpResponse({ body: {} })));

    expect(page().querySelector('h1')!.textContent!.trim()).toBe('Split');
    expect(page().querySelector('[data-cy=step-router-shape]')!.textContent).toContain('Fixed-slot Router');
    expect(texts('[data-cy=step-branches] li')).toEqual([
      'The split Branch, which has a Condition',
      'The Default branch, which carries on once the split Branch is done',
    ]);
    // No Options came back, so a Router shows no Options section.
    expect(page().querySelector('#step-options-title')).toBeNull();
  });

  it("names a List Router's Branches", async () => {
    await open('/steps/recipient', of(new HttpResponse({ body: {} })));

    expect(page().querySelector('[data-cy=step-router-shape]')!.textContent).toContain('List Router');
    expect(texts('[data-cy=step-branches] li')).toEqual(['Any number of Branches you add']);
  });

  it("shows a Router's Options when its schema has some", async () => {
    const splitSchema = { properties: { expression: { kind: 'parameter', displayName: 'Expression', group: 'common', type: 'string' } } };
    await open('/steps/split', of(new HttpResponse({ body: splitSchema })));

    expect(getComponentOptions).toHaveBeenCalledWith('split', 'router');
    expect(optionNames('Common')).toEqual(['expression']);
    expect(page().querySelector('[data-cy=step-syntax]')).toBeNull();
  });

  it('shows the empty state with a link back to the Catalog for a name that is no Component or Router', async () => {
    await open('/steps/nosuchthing');

    const empty = page().querySelector('jhi-empty-state')!;
    expect(empty.textContent).toContain('There is no Component or Router named "nosuchthing".');
    expect(empty.querySelector('a')!.getAttribute('href')).toBe('/steps');
    expect(getComponentOptions).not.toHaveBeenCalled();
  });

  it("shows an error line and keeps the header when the schema can't be read", async () => {
    await open(
      '/steps/file',
      throwError(() => new Error('down')),
    );

    expect(page().querySelector('h1')!.textContent!.trim()).toBe('File');
    expect(page().querySelector('[data-cy=step-options-error]')).not.toBeNull();
    expect(page().querySelector('[data-cy=step-options-Common]')).toBeNull();
  });
});
