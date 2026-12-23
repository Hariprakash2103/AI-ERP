import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ServerWakeupService } from '../../services/server-wakeup.service';
import { BusinessSettingsService } from '../../services/business-settings.service';

@Component({
  selector: 'app-server-startup-loader',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './server-startup-loader.html',
  styleUrls: ['./server-startup-loader.css'],
})
export class ServerStartupLoaderComponent {
  readonly wakeup = inject(ServerWakeupService);
  readonly branding = inject(BusinessSettingsService);
}
