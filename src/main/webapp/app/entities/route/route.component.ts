import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { HttpResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { DataUtils } from 'app/core/util/data-util.service';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AccountService } from 'app/core/auth/account.service';
import { AlertError } from 'app/shared/alert';

import { IRoute } from 'app/shared/model/route.model';
import { RouteService } from './route.service';
import { RouteDeleteDialogComponent } from './route-delete-dialog.component';

@Component({
  selector: 'jhi-route',
  templateUrl: './route.component.html',
  imports: [RouterModule, FontAwesomeModule, AlertError],
})
export class RouteComponent implements OnInit, OnDestroy {
    protected routeService = inject(RouteService);
    protected dataUtils = inject(DataUtils);
    protected eventManager = inject(EventManager);
    protected modalService = inject(NgbModal);
    protected accountService = inject(AccountService);

    routes?: IRoute[];
    eventSubscriber?: Subscription;

    loadAll(): void {
        this.routeService.query().subscribe((res: HttpResponse<IRoute[]>) => (this.routes = res.body || []));
    }

    ngOnInit(): void {
        this.loadAll();
        this.registerChangeInRoutes();
    }

    get isAdmin(): boolean {
        return this.accountService.hasAnyAuthority('ROLE_ADMIN');
    }

    ngOnDestroy(): void {
        if (this.eventSubscriber) {
            this.eventManager.destroy(this.eventSubscriber);
        }
    }


    byteSize(base64String: string): string {
        return this.dataUtils.byteSize(base64String);
    }

    openFile(contentType: string, base64String: string): void {
        return this.dataUtils.openFile(contentType, base64String);
    }

    registerChangeInRoutes(): void {
        this.eventSubscriber = this.eventManager.subscribe('routeListModification', () => this.loadAll());
    }

    delete(route: IRoute): void {
        const modalRef = this.modalService.open(RouteDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
        modalRef.componentInstance.route = route;
    }
}
