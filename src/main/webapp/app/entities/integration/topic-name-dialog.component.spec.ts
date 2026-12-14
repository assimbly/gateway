import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { TopicNameDialogComponent } from './topic-name-dialog.component';

describe('Topic name dialog', () => {
  let activeModal: { close: jest.Mock; dismiss: jest.Mock };

  async function open(title: string, name = '', suggestions: string[] = []): Promise<ComponentFixture<TopicNameDialogComponent>> {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: NgbActiveModal, useValue: activeModal }] });
    const fixture = TestBed.createComponent(TopicNameDialogComponent);
    Object.assign(fixture.componentInstance, { title, name, suggestions });
    fixture.detectChanges();
    // ngModel writes the starting value to the field asynchronously.
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const field = (fixture: ComponentFixture<TopicNameDialogComponent>): HTMLInputElement =>
    fixture.nativeElement.querySelector('[data-cy="topic-name"]');
  const next = (fixture: ComponentFixture<TopicNameDialogComponent>): HTMLButtonElement =>
    fixture.nativeElement.querySelector('[data-cy="topic-name-next"]');
  const problem = (fixture: ComponentFixture<TopicNameDialogComponent>): string | undefined =>
    fixture.nativeElement.querySelector('[data-cy="topic-name-problem"]')?.textContent.trim();
  const type = (fixture: ComponentFixture<TopicNameDialogComponent>, value: string): void => {
    field(fixture).value = value;
    field(fixture).dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  it('asks for the name of a Topic to listen to, suggesting the Topics in use, with Next disabled while it is empty', async () => {
    const fixture = await open('Listen to a Topic', '', ['invoices', 'orders']);

    expect(fixture.nativeElement.querySelector('#topic-name-title').textContent.trim()).toBe('Listen to a Topic');
    expect(field(fixture).id).toBe('field_topic');
    expect(field(fixture).value).toBe('');
    expect(Array.from<HTMLOptionElement>(fixture.nativeElement.querySelectorAll('datalist option')).map(option => option.value)).toEqual([
      'invoices',
      'orders',
    ]);
    expect([next(fixture).disabled, next(fixture).textContent!.trim(), problem(fixture)]).toEqual([true, 'Next', undefined]);
  });

  it('starts with the current name when renaming', async () => {
    const fixture = await open('Rename the Topic', 'orders');

    expect(field(fixture).value).toBe('orders');
    expect(next(fixture).disabled).toBe(false);
  });

  it('says what a Topic name may hold and keeps Next disabled while the name is invalid', async () => {
    const fixture = await open('Listen to a Topic');

    type(fixture, 'new orders');

    expect(problem(fixture)).toBe('A Topic name has letters, digits, dots, dashes and underscores only.');
    expect(field(fixture).classList).toContain('is-invalid');
    expect(field(fixture).getAttribute('aria-describedby')).toBe('topic-name-problem');
    expect(next(fixture).disabled).toBe(true);
    next(fixture).click();
    expect(activeModal.close).not.toHaveBeenCalled();
  });

  it('closes with the name given, without the spaces around it, on Next and on Enter', async () => {
    const fixture = await open('Listen to a Topic');
    type(fixture, ' orders.eu ');
    expect([problem(fixture), next(fixture).disabled]).toEqual([undefined, false]);

    next(fixture).click();
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));

    expect(activeModal.close.mock.calls).toEqual([['orders.eu'], ['orders.eu']]);
  });

  it('closes without a name on Cancel and on the ×', async () => {
    const fixture = await open('Listen to a Topic', 'orders');

    fixture.nativeElement.querySelector('[data-cy="confirm-cancel"]').click();
    fixture.nativeElement.querySelector('.btn-close').click();

    expect(activeModal.dismiss).toHaveBeenCalledTimes(2);
    expect(activeModal.close).not.toHaveBeenCalled();
  });
});
