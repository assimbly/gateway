import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthorityService } from './authority.service';

describe('The roles the Gateway lists', () => {
  it('reads the role names the Gateway sends into authorities with a name, as the Add user form shows them', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(AuthorityService);

    service.authoritiesParams.set({});
    TestBed.tick();
    TestBed.inject(HttpTestingController)
      .expectOne(request => request.url.endsWith('api/authorities'))
      .flush(['ROLE_ADMIN', 'ROLE_USER']);
    await TestBed.inject(ApplicationRef).whenStable();

    expect(service.authorities()).toEqual([{ name: 'ROLE_ADMIN' }, { name: 'ROLE_USER' }]);
  });
});
