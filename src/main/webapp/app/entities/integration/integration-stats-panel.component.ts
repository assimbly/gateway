import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { FlowStatusView, RuntimeStatus, flowStatusView } from 'app/entities/flow/flow-status';
import { FlowStatsSections } from 'app/entities/flow/flow-stats-sections.component';
import { NodeView, StatsRow, flowStatsPanel } from './integration-canvas-view';

export type SelectedFlowStats = ReturnType<typeof flowStatsPanel> & {
  node: NodeView;
  detailsLink?: (string | number)[];
  testQuery: Params;
};

/**
 * The Stats tab of Test mode on the Integration canvas: either every Flow of this Integration with its message counts,
 * or the detailed stats of the selected Flow.
 */
@Component({
  selector: 'jhi-integration-stats-panel',
  templateUrl: './integration-stats-panel.component.html',
  styleUrl: './integration-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FontAwesomeModule, FlowStatsSections],
  host: { style: 'display: contents' },
})
export class IntegrationStatsPanelComponent {
  readonly selectedStats = input<SelectedFlowStats | undefined>(undefined);
  readonly statsRows = input.required<StatsRow[]>();
  readonly statsLoading = input(false);
  readonly statuses = input.required<Map<number, RuntimeStatus>>();
  readonly isAdmin = input(false);
  readonly saving = input(false);

  readonly closePanel = output();
  readonly selectFlow = output<number>();

  statusView(status: RuntimeStatus): FlowStatusView {
    return flowStatusView(status, false);
  }
}
