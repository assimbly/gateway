import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import ModeToggle from './mode-toggle';

describe('Mode toggle', () => {
  let fixture: ComponentFixture<ModeToggle>;
  let modeChange: jest.Mock;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ModeToggle] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(ModeToggle);
    modeChange = jest.fn();
    fixture.componentInstance.modeChange.subscribe(modeChange);
  });

  const toggle = (): HTMLButtonElement => fixture.nativeElement.querySelector('[role="switch"]');
  const pressT = (target: EventTarget = document): boolean =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));

  it('asks for the other mode on a click and on T, and says which mode is on', () => {
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-checked')).toBe('false');

    toggle().click();
    pressT();
    expect(modeChange.mock.calls).toEqual([['test'], ['test']]);

    fixture.componentRef.setInput('mode', 'test');
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    toggle().click();
    expect(modeChange).toHaveBeenLastCalledWith('design');
  });

  it('closes its hint on a click, so it does not stay over the tabs of the mode it opened', () => {
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement.querySelector('.flow-editor-header__mode');
    host.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    expect(document.querySelector('ngb-tooltip-window.show')?.textContent).toBe('Switch between Design and Test (T)');

    toggle().click();
    fixture.detectChanges();

    expect(document.querySelector('ngb-tooltip-window.show')).toBeNull();
  });

  it('names the editing mode as the editor calls it', () => {
    fixture.componentRef.setInput('designLabel', 'Code');
    fixture.componentRef.setInput('designIcon', 'code');
    fixture.detectChanges();

    const options = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.flow-mode-toggle__option'));
    expect(options.map(option => option.textContent?.trim())).toEqual(['Code', 'Test']);
  });

  it("doesn't switch while it is blocked", () => {
    fixture.componentRef.setInput('blocked', 'Saving…');
    fixture.detectChanges();

    pressT();

    expect(toggle().disabled).toBe(true);
    expect(modeChange).not.toHaveBeenCalled();
  });

  it('leaves T alone while the user types, and while a dialog is on top of the editor', () => {
    fixture.detectChanges();
    const input = document.createElement('input');
    document.body.appendChild(input);

    pressT(input);
    jest.spyOn(TestBed.inject(NgbModal), 'hasOpenModals').mockReturnValue(true);
    pressT();

    expect(modeChange).not.toHaveBeenCalled();
    input.remove();
  });
});
