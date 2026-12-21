import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { faArrowUpRightFromSquare, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';

import { IDataMapping } from 'app/entities/mapper/mapper.model';

import { MapperStepEditorComponent, MapperStepSelection, parseMapperIdOption } from './mapper-step-editor.component';

describe('MapperStepEditorComponent', () => {
  const sampleMappings: IDataMapping[] = [
    {
      id: 11,
      name: 'Order XML to JSON',
      description: 'Maps incoming XML orders to canonical JSON.',
      sourceMimeType: 'application/xml',
      targetMimeType: 'application/json',
      mode: 'visual',
      mappingIr: '{}',
    },
    {
      id: 12,
      name: 'Invoice CSV to JSON',
      sourceMimeType: 'application/csv',
      targetMimeType: 'application/json',
      mode: 'code',
      mappingIr: '{}',
    },
  ];

  let fixture: ComponentFixture<MapperStepEditorComponent>;
  let component: MapperStepEditorComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapperStepEditorComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    TestBed.inject(FaIconLibrary).addIcons(faArrowUpRightFromSquare, faPlus, faTrash);

    fixture = TestBed.createComponent(MapperStepEditorComponent);
    component = fixture.componentInstance;
  });

  it('extracts mapperId from options strings', () => {
    expect(parseMapperIdOption('mapperId=11')).toBe('11');
    expect(parseMapperIdOption('bodyMediaType=application/xml&mapperId=42')).toBe('42');
    expect(parseMapperIdOption('')).toBe('');
    expect(parseMapperIdOption(null)).toBe('');
  });

  it('preselects the mapping from mapperId option and renders an Open Mapper Editor link', () => {
    fixture.componentRef.setInput('mappings', sampleMappings);
    fixture.componentRef.setInput('uri', 'Order XML to JSON');
    fixture.componentRef.setInput('options', 'mapperId=11');
    fixture.detectChanges();

    expect(component.selectedMapperId).toBe('11');
    const link = fixture.nativeElement.querySelector('[data-cy="open-mapper-editor"]') as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/mappers/11');
  });

  it('falls back to matching by mapping name when mapperId option is absent', () => {
    fixture.componentRef.setInput('mappings', sampleMappings);
    fixture.componentRef.setInput('uri', 'Invoice CSV to JSON');
    fixture.componentRef.setInput('options', '');
    fixture.detectChanges();

    expect(component.selectedMapperId).toBe('12');
    expect(component.selectedMapping?.name).toBe('Invoice CSV to JSON');
  });

  it('emits uri and mapperId option when a mapping is selected', () => {
    fixture.componentRef.setInput('mappings', sampleMappings);
    fixture.detectChanges();

    const emitted: MapperStepSelection[] = [];
    component.selectionChange.subscribe(change => emitted.push(change));

    component.selectedMapperId = '12';
    component.emit();

    expect(emitted).toEqual([{ uri: 'Invoice CSV to JSON', options: 'mapperId=12' }]);
  });

  it('shows a link to create a mapping when none exist yet', () => {
    fixture.componentRef.setInput('mappings', []);
    fixture.detectChanges();

    const createLink = fixture.nativeElement.querySelector('[data-cy="create-mapper-link"]') as HTMLAnchorElement | null;
    expect(createLink).not.toBeNull();
    expect(createLink?.getAttribute('href')).toBe('/mappers/new');
  });

  it('offers a new mapping below the choice of mapping when mappings exist', () => {
    fixture.componentRef.setInput('flowId', 7);
    fixture.componentRef.setInput('mappings', sampleMappings);
    fixture.detectChanges();

    const select = fixture.nativeElement.querySelector('[data-cy="mapper-step-select"]') as HTMLSelectElement | null;
    const createLinks = fixture.nativeElement.querySelectorAll('[data-cy="create-mapper-link"]') as NodeListOf<HTMLAnchorElement>;
    expect(select?.options[0].textContent).toBe('Choose a mapping…');
    expect(createLinks.length).toBe(1);
    expect(createLinks[0].textContent!.trim()).toBe('New mapping');
    expect(createLinks[0].getAttribute('href')).toBe('/mappers/new?flow=7');
    expect(select!.compareDocumentPosition(createLinks[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens and creates a Mapper with the saved Flow, which the Mapper editor's path leads back to", () => {
    fixture.componentRef.setInput('flowId', 7);
    fixture.componentRef.setInput('mappings', []);
    fixture.detectChanges();
    const href = (cy: string): string | null => fixture.nativeElement.querySelector(`[data-cy="${cy}"]`).getAttribute('href');

    expect(href('create-mapper-link')).toBe('/mappers/new?flow=7');

    fixture.componentRef.setInput('mappings', sampleMappings);
    fixture.componentRef.setInput('options', 'mapperId=11');
    fixture.detectChanges();

    expect(href('open-mapper-editor')).toBe('/mappers/11?flow=7');
  });

  it('warns when a configured mapping cannot be found', () => {
    fixture.componentRef.setInput('mappings', sampleMappings);
    fixture.componentRef.setInput('uri', 'Deleted Mapping');
    fixture.componentRef.setInput('options', 'mapperId=999');
    fixture.detectChanges();

    const warning = fixture.nativeElement.querySelector('[data-cy="mapper-missing-warning"]') as HTMLElement | null;
    expect(warning?.textContent).toContain('Deleted Mapping');
  });
});
