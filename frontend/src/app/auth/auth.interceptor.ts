import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../../environments/environment';

function shouldAttachToken(url: string): boolean {
  if (!url) return false;
  const apiBase = environment.apiUrl.replace(/\/+$/, '');
  const isApiUrl = url.startsWith(apiBase) || url.startsWith('/api');
  if (!isApiUrl) return false;
  return !url.endsWith('/auth/login') && !url.endsWith('/settings/public');
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = localStorage.getItem('inv_token');

  if (token && !req.headers.has('Authorization') && shouldAttachToken(req.url)) {
    const authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
    return next(authReq);
  }

  return next(req);
};
