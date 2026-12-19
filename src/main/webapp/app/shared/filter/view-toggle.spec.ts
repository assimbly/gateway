import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import ViewToggle, { OverviewView } from './view-toggle';

describe('ViewToggle', () => {
  const KEY = 'testOverviewView';

  beforeEach(() => {
    localStorage.removeItem(KEY);
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  });

  function open(persistKey?: string): ComponentFixture<ViewToggle> {
    const fixture = TestBed.createComponent(ViewToggle);
    fixture.componentRef.setInput('persistKey', persistKey);
    fixture.detectChanges();
    return fixture;
  }

  const button = (fixture: ComponentFixture<ViewToggle>, view: OverviewView): HTMLButtonElement =>
    fixture.nativeElement.querySelector(`[data-cy="view-${view}"]`);
  const pressed = (fixture: ComponentFixture<ViewToggle>): (string | null)[] =>
    (['tiles', 'list'] as const).map(view => button(fixture, view).getAttribute('aria-pressed'));

  it('opens as Tiles', () => {
    const fixture = open(KEY);

    expect(fixture.componentInstance.view()).toBe('tiles');
    expect(pressed(fixture)).toEqual(['true', 'false']);
    expect(button(fixture, 'tiles').classList).toContain('active');
    expect([button(fixture, 'tiles').getAttribute('aria-label'), button(fixture, 'list').getAttribute('aria-label')]).toEqual([
      'Tiles',
      'List',
    ]);
  });

  it('opens as List when List was chosen before', () => {
    localStorage.setItem(KEY, 'list');
    const fixture = open(KEY);

    expect(fixture.componentInstance.view()).toBe('list');
    expect(pressed(fixture)).toEqual(['false', 'true']);
  });

  it('switches on a click, says so, and remembers the choice', () => {
    const fixture = open(KEY);
    const chosen: OverviewView[] = [];
    fixture.componentInstance.view.subscribe(view => chosen.push(view));

    button(fixture, 'list').click();
    fixture.detectChanges();

    expect(chosen).toEqual(['list']);
    expect(pressed(fixture)).toEqual(['false', 'true']);
    expect(localStorage.getItem(KEY)).toBe('list');

    button(fixture, 'tiles').click();
    expect(chosen).toEqual(['list', 'tiles']);
    expect(localStorage.getItem(KEY)).toBe('tiles');
  });

  it('keeps Tiles when what is stored is not a view', () => {
    localStorage.setItem(KEY, 'table');
    const fixture = open(KEY);

    expect(fixture.componentInstance.view()).toBe('tiles');
  });

  it('stores nothing without a persistKey', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    const fixture = open();

    button(fixture, 'list').click();

    expect(fixture.componentInstance.view()).toBe('list');
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
