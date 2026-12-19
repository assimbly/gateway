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
import { StepService } from './step.service';
import { IStepUse } from './step-uses';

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

/** Three File Steps in two Flows; the third is in a Flow without an Integration and has no name. */
const FILE_USES: IStepUse[] = [
  {
    id: 7,
    name: 'Read orders',
    stepType: 'SOURCE',
    component: 'file',
    uri: 'C:/in',
    options: 'autoCreate=true&delete=true',
    flowId: 3,
    flowName: 'Orders',
    integrationId: 2,
    integrationName: 'Webshop',
  },
  {
    id: 8,
    name: 'Archive',
    stepType: 'SINK',
    component: 'file',
    uri: 'C:/archive',
    options: 'autoCreate=true2&password=hunter2',
    flowId: 3,
    flowName: 'Orders',
    integrationId: 2,
    integrationName: 'Webshop',
  },
  { id: 9, name: null, stepType: 'ERROR', component: 'file', uri: 'C:/errors', options: 'autoCreate=false', flowId: 4, flowName: 'Errors' },
];

describe('Steps → a Component', () => {
  let harness: RouterTestingHarness;
  let getComponentOptions: jest.Mock<Observable<unknown>, [string, string?]>;
  let uses: jest.Mock<Observable<IStepUse[]>, [string?]>;

  async function open(
    url: string,
    schema: Observable<unknown> = of(new HttpResponse({ body: FILE_SCHEMA })),
    { stepUses = of(FILE_USES), admin = false }: { stepUses?: Observable<IStepUse[]>; admin?: boolean } = {},
  ): Promise<void> {
    getComponentOptions = jest.fn((_component: string, _type?: string) => schema);
    uses = jest.fn((_component?: string) => stepUses);
    const authorities = admin ? ['ROLE_USER', 'ROLE_ADMIN'] : ['ROLE_USER'];
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'steps', children: [] },
            { path: 'steps/:component', component: StepDetailComponent },
          ],
          withComponentInputBinding(),
        ),
        { provide: AccountService, useValue: { account: signal(null), hasAnyAuthority: (role: string) => authorities.includes(role) } },
        { provide: DocsUrlService, useValue: { url: signal('https://wiki'), load: jest.fn() } },
        { provide: StepService, useValue: { uses } },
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

  describe('Used in', () => {
    const router = (): Router => TestBed.inject(Router);
    const rows = (): string[] =>
      [...page().querySelectorAll('[data-cy=step-uses-table] tbody tr')].map(row => row.getAttribute('data-step-id')!);

    async function type(selector: string, text: string): Promise<void> {
      const field = page().querySelector<HTMLInputElement>(selector)!;
      field.value = text;
      field.dispatchEvent(new Event('input'));
      await settle();
    }

    it('asks for the uses of the Component when the page opens, and counts them in the tab', async () => {
      await open('/steps/file');

      expect(uses).toHaveBeenCalledWith('file');
      expect(page().querySelector('[data-cy=step-uses-count]')!.textContent!.trim()).toBe('3');
      expect(page().querySelector('[data-cy=step-uses]')).toBeNull();
    });

    it('opens with ?tab=used and lists the Integration, Flow, Step, Step type and path of each Step', async () => {
      await open('/steps/file?tab=used');

      expect(rows()).toEqual(['7', '8', '9']);
      expect(page().querySelector('[data-cy=step-options-Common]')).toBeNull();
      expect(texts('[data-step-id="7"] td')).toEqual(['Webshop', 'Orders', 'Read orders', 'Source', 'C:/in']);
      expect(page().querySelector('[data-step-id="7"] [data-cy=step-use-integration]')!.getAttribute('href')).toBe('/integrations/2');
      expect(texts('[data-step-id="9"] td')).toEqual(['', 'Errors', 'Unnamed Step', 'Error', 'C:/errors']);
      expect(page().querySelector('[data-step-id="9"] [data-cy=step-use-integration]')).toBeNull();
    });

    it('switches tabs through the address', async () => {
      await open('/steps/file');

      page().querySelector<HTMLButtonElement>('[data-cy=step-tab-used]')!.click();
      await settle();
      expect(router().url).toBe('/steps/file?tab=used');
      expect(rows()).toHaveLength(3);

      page().querySelector<HTMLButtonElement>('[data-cy=step-tab-options]')!.click();
      await settle();
      expect(router().url).toBe('/steps/file');
      expect(optionNames('Common')).toEqual(['delete', 'fileName']);
    });

    it('narrows the Steps to an Option and its value from the address, with the value in a column of its own', async () => {
      await open('/steps/file?tab=used&option=autoCreate&value=true');

      expect(rows()).toEqual(['7']);
      expect(page().querySelector('[data-cy=step-uses-shown]')!.textContent!.trim()).toBe('1 of 3 Steps');
      expect(texts('[data-cy=step-use-value]')).toEqual(['true']);
      expect(page().querySelector<HTMLInputElement>('[data-cy=step-uses-option]')!.value).toBe('autoCreate');
      expect(page().querySelector('[data-cy=step-uses-default-note]')!.textContent).toContain(
        'A Step that leaves it at its default is not.',
      );
    });

    it('keeps what is typed in the address and narrows the Steps as it goes', async () => {
      await open('/steps/file?tab=used');

      await type('[data-cy=step-uses-option]', 'autoCreate');
      expect(router().url).toBe('/steps/file?tab=used&option=autoCreate');
      expect(rows()).toEqual(['7', '8', '9']);
      expect(texts('[data-cy=step-use-value]')).toEqual(['true', 'true2', 'false']);

      await type('[data-cy=step-uses-value]', 'false');
      expect(router().url).toBe('/steps/file?tab=used&option=autoCreate&value=false');
      expect(rows()).toEqual(['9']);

      page().querySelector<HTMLButtonElement>('[data-cy=step-uses-option-clear]')!.click();
      await settle();
      expect(router().url).toBe('/steps/file?tab=used');
      expect(rows()).toEqual(['7', '8', '9']);
    });

    it('names the default of the Option when the schema knows it', async () => {
      await open('/steps/file?tab=used&option=delete');

      expect(rows()).toEqual(['7']);
      expect(page().querySelector('[data-cy=step-uses-default-note]')!.textContent).toContain('(default: false)');
    });

    it('suggests the keys in use, most used first, and no values for a secret Option', async () => {
      await open('/steps/file?tab=used&option=password');

      const keys = [...page().querySelectorAll<HTMLOptionElement>('#step-uses-options option')].map(option => option.value);
      expect(keys).toEqual(['autoCreate', 'delete', 'password']);
      expect(page().querySelectorAll('#step-uses-values option')).toHaveLength(0);
    });

    it("masks the value of an Option the schema marks secret, and of one whose name looks secret when the schema can't be read", async () => {
      await open('/steps/file?tab=used&option=password');
      expect(texts('[data-cy=step-use-value]')).toEqual(['••••']);
      expect(page().textContent).not.toContain('hunter2');

      TestBed.resetTestingModule();
      await open(
        '/steps/file?tab=used&option=password',
        throwError(() => new Error('down')),
      );
      expect(texts('[data-cy=step-use-value]')).toEqual(['••••']);
      expect(page().textContent).not.toContain('hunter2');
    });

    it('takes no value for a secret Option, so that the list never confirms a guess', async () => {
      await open('/steps/file?tab=used&option=password&value=wrong');

      expect(texts('[data-cy=step-use-value]')).toEqual(['••••']);
      const value = page().querySelector<HTMLInputElement>('[data-cy=step-uses-value]')!;
      expect(value.disabled).toBe(true);
      expect(value.value).toBe('');
    });

    it('links the Flow to its editor and the Step to the Step editor for an Admin', async () => {
      await open('/steps/file?tab=used', undefined, { admin: true });

      const flow = page().querySelector('[data-step-id="7"] [data-cy=step-use-flow]')!.getAttribute('href');
      const step = page().querySelector('[data-step-id="7"] [data-cy=step-use-step]')!.getAttribute('href');
      expect(flow).toBe('/flow/editor/3?mode=edit&editor=flow&id=3');
      expect(step).toBe('/flow/editor/3?mode=edit&editor=flow&id=3&step=7');
    });

    it('shows a user without the Admin role the Flow and the Step without a link', async () => {
      await open('/steps/file?tab=used');

      expect(page().querySelectorAll('[data-cy=step-use-flow], [data-cy=step-use-step]')).toHaveLength(0);
      expect(page().querySelectorAll('[data-cy=step-uses-table] a[href^="/flow"]')).toHaveLength(0);
      expect(texts('[data-step-id="7"] td')).toEqual(['Webshop', 'Orders', 'Read orders', 'Source', 'C:/in']);
    });

    it('says when no Step uses the Component', async () => {
      await open('/steps/file?tab=used', undefined, { stepUses: of([]) });

      expect(page().querySelector('[data-cy=step-no-uses]')!.textContent!.trim()).toBe('No Step uses File yet.');
      expect(page().querySelector('[data-cy=step-uses-option]')).toBeNull();
    });

    it("shows an error line when the uses can't be read, and the Options tab still works", async () => {
      await open('/steps/file?tab=used', undefined, { stepUses: throwError(() => new Error('down')) });

      expect(page().querySelector('[data-cy=step-uses-error]')).not.toBeNull();
      expect(page().querySelector('[data-cy=step-uses-count]')).toBeNull();

      page().querySelector<HTMLButtonElement>('[data-cy=step-tab-options]')!.click();
      await settle();
      expect(optionNames('Common')).toEqual(['delete', 'fileName']);
    });
  });
});
