import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, NavigationEnd, ActivatedRoute, RouterModule } from '@angular/router';
import { filter } from 'rxjs/operators';
import { BusinessSettingsService } from './services/business-settings.service';
import { ServerWakeupService } from './services/server-wakeup.service';
import { ServerStartupLoaderComponent } from './components/server-startup-loader/server-startup-loader';

@Component({
  selector: 'app-root',
  imports: [RouterModule, ServerStartupLoaderComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly title = signal('Inventra');
  private router = inject(Router);
  private activatedRoute = inject(ActivatedRoute);
  private businessSettings = inject(BusinessSettingsService);
  private serverWakeup = inject(ServerWakeupService);

  ngOnInit(): void {
    this.serverWakeup.startMonitoring();
    if (localStorage.getItem('inv_token')) {
      this.businessSettings.loadSettings().subscribe();
    }

    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        let route = this.activatedRoute;
        while (route.firstChild) {
          route = route.firstChild;
        }
        const pageTitle = route.snapshot.data?.['title'] || '';
        this.businessSettings.updateDocumentTitle(pageTitle);
      });
  }
}
