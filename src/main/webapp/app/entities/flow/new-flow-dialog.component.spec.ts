import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import { NewFlowDialogComponent } from './new-flow-dialog.component';

@Component({ template: '' })
class EditorStub {}

describe('New Flow dialog', () => {
  let fixture: ComponentFixture<NewFlowDialogComponent>;
  let activeModal: { close: jest.Mock; dismiss: jest.Mock };

  beforeEach(() => {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    TestBed.configureTestingModule({
      imports: [NewFlowDialogComponent],
      providers: [
        provideRouter([
          { path: 'flow/editor', component: EditorStub },
          { path: 'rest-apis/new', component: EditorStub },
        ]),
        { provide: NgbActiveModal, useValue: activeModal },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(NewFlowDialogComponent);
    fixture.detectChanges();
  });

  it('is titled Add a Flow', () => {
    expect(fixture.nativeElement.querySelector('.modal-title').textContent.trim()).toBe('Add a Flow');
  });

  it.each([
    ['Visual', 'flow'],
    ['Script', 'script'],
    ['Camel route', 'route'],
  ])('opens the %s editor for a new Flow', async (choice, editor) => {
    choiceNamed(choice).click();
    await fixture.whenStable();

    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(url.root.children['primary'].segments.map(s => s.path)).toEqual(['flow', 'editor']);
    expect(url.queryParams).toEqual({ mode: 'edit', editor });
    expect(activeModal.close).toHaveBeenCalled();
  });

  it('opens the Visual editor for a new Mapper Flow, and describes it', async () => {
    const card = choiceNamed('Mapper');
    expect(card.querySelector('.flow-type-choice__audience')!.textContent!.trim()).toBe(
      'Translate a message from one format to another: a Source, a Mapper Step and a Sink.',
    );
    expect(card.querySelector('fa-icon')!.innerHTML).not.toBe(choiceNamed('Visual').querySelector('fa-icon')!.innerHTML);

    card.click();
    await fixture.whenStable();

    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(url.root.children['primary'].segments.map(s => s.path)).toEqual(['flow', 'editor']);
    expect(url.queryParams).toEqual({ mode: 'edit', editor: 'flow', template: 'mapper' });
    expect(activeModal.close).toHaveBeenCalled();
  });

  it('opens the API designer for a new API', async () => {
    choiceNamed('API').click();
    await fixture.whenStable();

    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(url.root.children['primary'].segments.map(s => s.path)).toEqual(['rest-apis', 'new']);
    expect(activeModal.close).toHaveBeenCalled();
  });

  it('offers Visual, Mapper (no code), Camel route (low code), Script (code) and API, in that order, and no Import', () => {
    const titles = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.flow-type-choice__title')).map(e =>
      e.textContent?.trim(),
    );
    const levels = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.flow-type-choice__level')).map(e =>
      e.textContent?.trim(),
    );

    expect(titles).toEqual(['Visual', 'Mapper', 'Camel route', 'Script', 'API']);
    expect(levels.slice(1, 5)).toEqual(['No code', 'Low code', 'Code', 'Design']);
  });

  it('opens a new Visual Flow made from an Example Flow', async () => {
    const examples: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.flow-example'));
    expect(examples.map(e => e.querySelector('.flow-example__title')?.textContent?.trim())).toEqual([
      'Folder to folder',
      'Scheduled HTTP call',
      'Route by content',
    ]);

    examples[2].click();
    await fixture.whenStable();

    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(url.root.children['primary'].segments.map(s => s.path)).toEqual(['flow', 'editor']);
    expect(url.queryParams).toEqual({ mode: 'edit', editor: 'flow', template: 'route-by-content' });
    expect(activeModal.close).toHaveBeenCalled();
  });

  it('asks for the Integration of the new Flow, preselected as its opener says', async () => {
    // Its opener sets them before the dialog is first drawn.
    fixture = TestBed.createComponent(NewFlowDialogComponent);
    fixture.componentInstance.integrations = [
      { id: 1, name: 'Order process' },
      { id: 2, name: 'Invoice process' },
    ];
    fixture.componentInstance.integrationId = 1;
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('select').value).toBe('1');
    choiceNamed('Script').click();
    await fixture.whenStable();

    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(url.queryParams).toEqual({ mode: 'edit', editor: 'script', integration: '1' });
  });

  it('leads the editor back to where its opener says', async () => {
    fixture = TestBed.createComponent(NewFlowDialogComponent);
    fixture.componentInstance.returnTo = '/integrations/1';
    fixture.detectChanges();

    choiceNamed('Visual').click();
    await fixture.whenStable();

    const url = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(url.queryParams).toEqual({ mode: 'edit', editor: 'flow', returnTo: '/integrations/1' });
  });

  function choiceNamed(name: string): HTMLElement {
    const choices: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('a, button'));
    const choice = choices.find(element => element.querySelector('.flow-type-choice__title')?.textContent?.trim() === name);
    if (!choice) {
      throw new Error(`No choice named ${name}`);
    }
    return choice;
  }
});
