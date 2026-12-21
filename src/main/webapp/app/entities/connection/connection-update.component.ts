import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertError } from 'app/shared/alert';
import { ForbiddenConnectionNamesValidatorDirective } from './connection-validation.directive';
import { ForbiddenConnectionKeysValidatorDirective } from './connection-keys-validation.directive';

import { Observable } from 'rxjs';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { AlertService } from 'app/core/util/alert.service';
import { IConnection } from 'app/shared/model/connection.model';
import { ConnectionKeys } from 'app/shared/model/connection-keys.model';
import { ConnectionService } from './connection.service';
import { ConnectionKeysService } from '../connection-keys/connection-keys.service';
import { RequiredConnectionKey } from '../connection-keys/connection-keys.component';

import { Connections } from '../../shared/camel/connections';
import { FieldTabDirective } from 'app/shared/form/field-tab.directive';
import { SaveShortcutDirective } from 'app/shared/keyboard';

@Component({
  selector: 'jhi-connection-update',
  templateUrl: './connection-update.component.html',
  imports: [
    FormsModule,
    FontAwesomeModule,
    AlertError,
    ForbiddenConnectionNamesValidatorDirective,
    ForbiddenConnectionKeysValidatorDirective,
    FieldTabDirective,
    SaveShortcutDirective,
  ],
})
export class ConnectionUpdateComponent implements OnInit {
  protected connectionService = inject(ConnectionService);
  protected connectionKeysService = inject(ConnectionKeysService);
  connections = inject(Connections);
  protected eventManager = inject(EventManager);
  protected alertService = inject(AlertService);
  protected activatedRoute = inject(ActivatedRoute);
  protected router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  connection!: IConnection;
  isSaving!: boolean;
  connectionKeys: Array<ConnectionKeys> = [];
  connectionNames: Array<string> = [];
  connectionKeysKeys: Array<string> = [];

  public driversList: Array<string> = this.connections.driversList;
  jmsProvidersList: Array<string> = ['Artemis', 'ActiveMQ', 'AMQ'];
  pooledList: Array<String> = ['true', 'false'];

  public disableType!: boolean;

  requiredConnectionKey: Array<RequiredConnectionKey> = [];
  requiredType!: RequiredConnectionKey;
  connectionKeysRemoveList: Array<ConnectionKeys> = [];

  ngOnInit() {
    this.isSaving = false;
    this.addRequiredConnectionKeys();
    this.activatedRoute.data.subscribe(({ connection }) => {
      this.connection = connection;
    });
    this.connectionService.query().subscribe(
      res => {
        this.connectionNames = res.body!.map(s => s.name!);
        this.cdr.markForCheck();
      },
      res => this.onError(res.body),
    );
    if (this.activatedRoute.snapshot.fragment && this.activatedRoute.snapshot.fragment !== 'clone') {
      this.connection.type = this.connections.connectionsList.find(st => st === this.activatedRoute.snapshot.fragment);
      this.disableType = this.connections.connectionsList.some(st => st === this.activatedRoute.snapshot.fragment);
    }

    if (this.activatedRoute.snapshot.fragment === 'clone') {
      this.loadConnectionKeys(true);
    } else {
      this.loadConnectionKeys(false);
    }
  }

  changeType(cloneHeader: boolean) {
    if (typeof this.requiredType !== 'undefined') {
      this.connectionKeysRemoveList = [];
      this.requiredType.connectionKeys.forEach(rsk => {
        this.connectionKeysRemoveList.push(
          this.connectionKeys.splice(
            this.connectionKeys.indexOf(this.connectionKeys.find(sk => rsk.connectionKeyName === sk.key && sk.id !== undefined)!),
            1,
          )[0],
        );
      });
    }

    this.requiredType = this.requiredConnectionKey.find(x => x.name === this.connection.type)!;

    const requiredConnectionKeys = new Array<ConnectionKeys>();
    this.requiredType.connectionKeys.forEach(sk => {
      const ersk = this.connectionKeys.find(s => s.key === sk.connectionKeyName);
      let rsk = new ConnectionKeys();
      if (typeof ersk !== 'undefined') {
        if (ersk.value !== '') {
          rsk = ersk;
          this.connectionKeys.splice(this.connectionKeys.indexOf(ersk), 1);
        }
      }
      rsk.id = cloneHeader ? null! : rsk.id;
      rsk.key = sk.connectionKeyName;
      rsk.valueType = sk.valueType;
      rsk.placeholder = sk.placeholder;
      rsk.isRequired = sk.isRequired;
      rsk.value = rsk.value || sk.defaultValue;
      requiredConnectionKeys.push(rsk);
    });
    this.connectionKeys.unshift(...requiredConnectionKeys);
  }

  addConnectionKeys() {
    const newConnectionKeys = new ConnectionKeys();
    this.connectionKeys.push(newConnectionKeys);
    this.mapConnectionKeysKeys();
  }

  removeConnectionKeys(i: number) {
    this.connectionKeys.splice(i, 1);
    this.mapConnectionKeysKeys();
    if (this.connectionKeys.length === 0) {
      this.addConnectionKeys();
    }
  }

  previousState() {
    window.history.back();
  }

  save() {
    this.isSaving = true;
    if (this.connection.id) {
      this.subscribeToSaveResponse(this.connectionService.update(this.connection));
    } else {
      this.subscribeToSaveResponse(this.connectionService.create(this.connection));
    }
  }

  protected subscribeToSaveResponse(result: Observable<HttpResponse<IConnection>>) {
    result.subscribe(
      (res: HttpResponse<IConnection>) => this.onSaveSuccess(res.body!),
      (res: HttpErrorResponse) => this.onSaveError(),
    );
  }

  protected onSaveSuccess(result: IConnection) {
    this.eventManager.broadcast(new EventWithContent('connectionListModification', 'OK'));

    this.isSaving = false;

    this.connectionKeysRemoveList.forEach(skrl => {
      this.connectionKeysService.delete(skrl.id!).subscribe();
    });

    this.connectionKeys.forEach(connectionKey => {
      connectionKey.connectionId = result.id;
      if (connectionKey.id) {
        this.connectionKeysService.update(connectionKey).subscribe(sk => {
          connectionKey = sk.body!;
        });
      } else {
        this.connectionKeysService.create(connectionKey).subscribe(sk => {
          connectionKey = sk.body!;
        });
      }
    });
    this.connectionKeysService.update(this.connectionKeys[0]);

    this.navigateToConnection();
  }

  private onError(error: any) {
    this.alertService.addAlert({
      type: 'danger',
      message: error.message,
    });
  }

  protected onSaveError() {
    this.isSaving = false;
  }

  deleteConnectionKeys(connectionKey: ConnectionKeys) {
    this.connectionKeysService.delete(connectionKey.id!).subscribe(() => {
      this.removeConnectionKeys(this.connectionKeys.indexOf(connectionKey));
    });
  }

  navigateToConnection() {
    this.router.navigate(['/connection']);
  }

  navigateToConnectionDetail(connectionId: number) {
    this.router.navigate(['/connection', connectionId]);
    setTimeout(() => {
      this.previousState();
    }, 0);
  }

  private loadConnectionKeys(cloneHeader: boolean) {
    if (this.connection.id) {
      this.connectionKeysService.query().subscribe(res => {
        this.connectionKeys = res.body!.filter(sk => sk.connectionId === this.connection.id);
        this.changeType(cloneHeader);
        this.connection.id = cloneHeader ? null! : this.connection.id;
        // The page is OnPush, so the keys that arrive from the server only show once it is marked for check.
        this.cdr.markForCheck();
      });
    } else if (this.connection.type) {
      this.changeType(cloneHeader);
      this.connection.id = cloneHeader ? null! : this.connection.id;
    }
  }

  private mapConnectionKeysKeys() {
    if (typeof this.connectionKeys !== 'undefined') {
      this.connectionKeysKeys = this.connectionKeys.map(sk => sk.key!);
      this.connectionKeysKeys = this.connectionKeysKeys.filter(k => k !== undefined);
    }
  }

  private addRequiredConnectionKeys() {
    this.requiredConnectionKey = this.connections.keysList;
  }
}
