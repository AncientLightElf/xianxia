const icon = (body: string): string => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  jump: icon('<path d="M16 26V8M8.5 15 16 7.5 23.5 15"/><path d="M8 28.5c4-1.6 12-1.6 16 0" opacity=".55"/>'),
  sprint: icon('<circle cx="20.5" cy="6.5" r="2.6" fill="currentColor" stroke="none"/><path d="m18.5 11-5.5 3.2-1.5 4.3M18.5 11l-2 7 4.8 3.4-.8 6.1M18.5 11l3.7 4.2 4.3.3M16.5 18l-3.2 5.2-5.3.8"/><path d="M3 11.5h5M2 16h4.5" opacity=".55"/>'),
  mount: icon('<path d="M9 28c-.4-5.5 1.8-8.5 5-10.8-2.2.6-4.6 1-6.3-.4-1.5-1.2-1.6-3-.2-4.3L14 7l.6-3.6L18 6.6c5 1.4 8 5.8 7.8 11.4-.1 4-1.3 7-2.8 10"/><circle cx="14.6" cy="10.8" r="1" fill="currentColor" stroke="none"/><path d="M20 9.5c2 2.2 2.7 5 2.2 8.5" opacity=".55"/>'),
  meditate: icon('<circle cx="16" cy="6.8" r="3"/><path d="M16 11c-3 0-4.6 2-5 5l-3.6 5M16 11c3 0 4.6 2 5 5l3.6 5M12 17.5V21M20 17.5V21"/><path d="M4.5 25.5c4-3.4 8-3.8 11.5-2 3.500-1.800 7.500-1.400 11.500 2-3.500 2.300-8 2.500-11.500.5-3.500 2-8 1.800-11.500-.5Z"/>'),
  map: icon('<path d="m4 8.500 8-3.500 8 3.500 8-3.500v19l-8 3.500-8-3.500-8 3.500ZM12 5v19M20 8.500v19"/>'),
  settings: icon('<path d="M5 9h13M25 9h2M5 16h3M15 16h12M5 23h11M23 23h4"/><circle cx="21.500" cy="9" r="3"/><circle cx="11.500" cy="16" r="3"/><circle cx="19.500" cy="23" r="3"/>'),
  fullscreen: icon('<path d="M5 12V5h7M20 5h7v7M27 20v7h-7M12 27H5v-7"/>'),
  heart: icon('<path d="M16 27C7 20.500 4 16 4 11.500 4 7.500 7 5 10.200 5c2.500 0 4.600 1.300 5.800 3.600C17.200 6.300 19.300 5 21.800 5 25 5 28 7.500 28 11.500 28 16 25 20.500 16 27Z" fill="currentColor" stroke="none"/>'),
  bolt: icon('<path d="M18.500 3 7 18.500h7.500L12.500 29 25 12.500h-8Z" fill="currentColor" stroke="none"/>'),
  close: icon('<path d="m8 8 16 16M24 8 8 24"/>'),
  compass: icon('<circle cx="16" cy="16" r="11"/><path d="m20.500 11.500-2.700 6.300-6.300 2.700 2.700-6.300Z"/>'),
} as const;
