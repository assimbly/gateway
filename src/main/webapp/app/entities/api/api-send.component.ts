import { Component, OnInit, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';

import { EditorPathPart } from 'app/shared/editor';
import { OverviewMenu } from 'app/shared/filter';
import SendToolbar from 'app/shared/send/send-toolbar';
import { IApi } from './api.model';
import { ApiService, errorMessage } from './api.service';
import { OperationTryComponent } from './operation-try.component';

/**
 * APIs → Send: calls an Operation of one of the Gateway's APIs, as Flows → Send sends a message to a Flow. Choose the
 * API and the Operation, fill in its parameters, headers and body, and Send shows what the Operation answers. It is
 * the Test panel of the API editor's Test mode, for any Operation. Opened from an API, that API is chosen already.
 */
@Component({
  selector: 'jhi-api-send',
  templateUrl: './api-send.component.html',
  styleUrl: './api.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [FormsModule, RouterModule, NgSelectModule, SendToolbar, OperationTryComponent, OverviewMenu],
})
export class ApiSendComponent implements OnInit {
  private readonly apiService = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly request = viewChild(OperationTryComponent);

  readonly apis = signal<IApi[]>([]);
  readonly loading = signal(true);
  readonly message = signal<string | undefined>(undefined);
  readonly apiId = signal<number | undefined>(undefined);
  readonly operationId = signal<number | undefined>(undefined);
  /** The page was opened from an API, which Back returns to. */
  readonly openedFromApi = signal(false);
  private readonly fromApiId = signal<number | undefined>(undefined);

  /** APIs, then the API the page was opened from once the list names it, even after the user chose another. */
  readonly path = computed<EditorPathPart[]>(() => {
    const from = this.apis().find(api => api.id === this.fromApiId());
    const apis = { label: 'APIs', link: '/rest-apis' };
    return from ? [apis, { label: from.name ?? '', link: ['/rest-apis', from.id] }] : [apis];
  });

  readonly api = computed(() => this.apis().find(api => api.id === this.apiId()));
  readonly operation = computed(() => this.api()?.operations?.find(operation => operation.id === this.operationId()));
  /** The Operations of the chosen API, named as a caller knows them: method and path. */
  readonly operationOptions = computed(() =>
    (this.api()?.operations ?? []).map(operation => ({
      id: operation.id,
      label: `${operation.method} ${operation.fullPath ?? operation.path}`,
    })),
  );

  get sending(): boolean {
    return !!this.request()?.sending;
  }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const apiId = Number(params.get('apiId')) || undefined;
    const operationId = Number(params.get('operationId')) || undefined;
    this.openedFromApi.set(apiId !== undefined);
    this.fromApiId.set(apiId);
    this.apiService.query().subscribe({
      next: apis => {
        this.apis.set(apis);
        this.loading.set(false);
        // The API in the link, or else the only one there is.
        this.chooseApi(apis.find(api => api.id === apiId)?.id ?? (apis.length === 1 ? apis[0].id : undefined), operationId);
      },
      error: error => {
        this.loading.set(false);
        this.message.set(errorMessage(error));
      },
    });
  }

  /** Chooses the API, and the Operation asked for or else its first one. */
  chooseApi(apiId: number | undefined, operationId?: number): void {
    this.apiId.set(apiId);
    const operations = this.api()?.operations ?? [];
    this.operationId.set((operations.find(operation => operation.id === operationId) ?? operations[0])?.id);
  }

  send(): void {
    this.request()?.send();
  }

  back(): void {
    this.location.back();
  }
}
