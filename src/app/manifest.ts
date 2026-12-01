import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Business ERP - Voice POS',
    short_name: 'ERP',
    description: 'Offline-first POS & Business Management for Pakistani Businesses',
    start_url: '/',
    display: 'standalone',
    background_color: '#F5F7FA',
    theme_color: '#14213D',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
