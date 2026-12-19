import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { of, throwError } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { TutorialPanelState } from 'app/tutorials/tutorial-panel.state';

import Password from './password';
import { PasswordService } from './password.service';

describe('Password', () => {
  let comp: Password;
  let fixture: ComponentFixture<Password>;
  let service: PasswordService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AccountService,
          useValue: {
            isAuthenticated: vi.fn(),
          },
        },
      ],
    });
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(Password);
    comp = fixture.componentInstance;
    service = TestBed.inject(PasswordService);
  });

  it('should show error if passwords do not match', () => {
    // GIVEN
    comp.passwordForm.patchValue({
      newPassword: 'password1',
      confirmPassword: 'password2',
    });
    // WHEN
    comp.changePassword();
    // THEN
    expect(comp.doNotMatch()).toBe(true);
    expect(comp.error()).toBe(false);
    expect(comp.success()).toBe(false);
  });

  it('should call Auth.changePassword when passwords match', () => {
    // GIVEN
    const passwordValues = {
      currentPassword: 'oldPassword',
      newPassword: 'myPassword',
    };

    vi.spyOn(service, 'save').mockReturnValue(of(new HttpResponse({ body: true })));

    comp.passwordForm.patchValue({
      currentPassword: passwordValues.currentPassword,
      newPassword: passwordValues.newPassword,
      confirmPassword: passwordValues.newPassword,
    });

    // WHEN
    comp.changePassword();

    // THEN
    expect(service.save).toHaveBeenCalledWith(passwordValues.newPassword, passwordValues.currentPassword);
  });

  it('should set success to true upon success', () => {
    // GIVEN
    vi.spyOn(service, 'save').mockReturnValue(of(new HttpResponse({ body: true })));
    comp.passwordForm.patchValue({
      newPassword: 'myPassword',
      confirmPassword: 'myPassword',
    });

    // WHEN
    comp.changePassword();

    // THEN
    expect(comp.doNotMatch()).toBe(false);
    expect(comp.error()).toBe(false);
    expect(comp.success()).toBe(true);
  });

  it('should notify of error if change password fails', () => {
    // GIVEN
    vi.spyOn(service, 'save').mockReturnValue(throwError(Error));
    comp.passwordForm.patchValue({
      newPassword: 'myPassword',
      confirmPassword: 'myPassword',
    });

    // WHEN
    comp.changePassword();

    // THEN
    expect(comp.doNotMatch()).toBe(false);
    expect(comp.success()).toBe(false);
    expect(comp.error()).toBe(true);
  });
});

describe('Password on first login', () => {
  const showOnFirstVisit = vi.fn();

  function create(passwordChangeRequired: boolean, authorities = ['ROLE_USER', 'ROLE_ADMIN']): Password {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AccountService,
          useValue: {
            account: signal({ passwordChangeRequired }),
            identity: vi.fn(() => of(null)),
            isAuthenticated: vi.fn(),
            hasAnyAuthority: (role: string) => authorities.includes(role),
          },
        },
        { provide: TutorialPanelState, useValue: { showOnFirstVisit } },
      ],
    });
    const comp = TestBed.createComponent(Password).componentInstance;
    vi.spyOn(TestBed.inject(PasswordService), 'save').mockReturnValue(of(new HttpResponse({ body: true })));
    comp.passwordForm.patchValue({ currentPassword: 'oldPassword', newPassword: 'myNewPassword', confirmPassword: 'myNewPassword' });
    return comp;
  }

  beforeEach(() => showOnFirstVisit.mockClear());

  it('opens the Tutorials after the password they had to change', () => {
    create(true).changePassword();

    expect(showOnFirstVisit).toHaveBeenCalledOnce();
  });

  it('leaves the Tutorials alone for a user without the Admin role, as they walk through adding a Flow', () => {
    create(true, ['ROLE_USER']).changePassword();

    expect(showOnFirstVisit).not.toHaveBeenCalled();
  });

  it('leaves the Tutorials alone when the password was changed by choice', () => {
    create(false).changePassword();

    expect(showOnFirstVisit).not.toHaveBeenCalled();
  });
});
