// app.config.ts
import { ApplicationConfig, importProvidersFrom } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { LUCIDE_ICONS, LucideIconProvider } from 'lucide-angular';
import {
  Plus,
  Download,
  Search,
  FileText,
  ChevronUp,
  ChevronDown,
  Trash2,
  Phone,
  Edit2,
  Check,
  X
} from 'lucide-angular';

import { routes } from './app.routes';
import { authInterceptor } from './auth/auth.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    importProvidersFrom(FormsModule),
    {
      provide: LUCIDE_ICONS,
      multi: true,
      useValue: new LucideIconProvider({
        'plus': Plus,
        'download': Download,
        'search': Search,
        'file-text': FileText,
        'chevron-up': ChevronUp,
        'chevron-down': ChevronDown,
        'trash-2': Trash2,
        'phone': Phone,
        'edit-2': Edit2,
        'check': Check,
        'x': X
      }),
    },
  ],
};