import { describe, expect, it } from 'vitest';
import { isStoreUrl, storeHttpsUrl } from './store-links';

describe('store-links', () => {
  it('reconoce las fichas de las tiendas', () => {
    expect(isStoreUrl('//play.google.com/store/apps/details?id=es.fiestea.app')).toBe(true);
    expect(isStoreUrl('https://play.google.com/store/apps/details?id=es.fiestea.app')).toBe(true);
    expect(isStoreUrl('https://apps.apple.com/es/app/fiestea/id6824473615')).toBe(true);
  });
  it('no confunde rutas de la app ni otras webs', () => {
    expect(isStoreUrl('/home')).toBe(false);
    expect(isStoreUrl('/chat/123')).toBe(false);
    expect(isStoreUrl('//evil.example/play.google.com/store/apps/details?')).toBe(false);
    expect(isStoreUrl('https://apps.apple.com.evil.example/')).toBe(false);
  });
  it('pone https a las direcciones sin protocolo', () => {
    expect(storeHttpsUrl('//play.google.com/store/apps/details?id=x')).toBe('https://play.google.com/store/apps/details?id=x');
    expect(storeHttpsUrl('https://apps.apple.com/x')).toBe('https://apps.apple.com/x');
  });
});
