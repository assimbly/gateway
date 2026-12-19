import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import { ApiImportComponent } from './api-import.component';

describe('Import OpenAPI', () => {
  it('leads up to APIs by its path, followed by its title', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(ApiImportComponent);
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-cy="editor-breadcrumb"] a');
    expect([link.textContent!.trim(), link.getAttribute('href')]).toEqual(['APIs', '/rest-apis']);
    expect(fixture.nativeElement.querySelector('.page-path > h2').textContent).toBe('Import OpenAPI');
  });
});
