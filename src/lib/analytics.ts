import { APP_NAME } from './brand';

const measurementId = 'G-1FKZMHPZLC';
const productionOrigin = 'https://rairio.jp';

export const analyticsEnabled =
  import.meta.env.MODE === 'public' && window.location.origin === productionOrigin;

const analyticsWindow = window as Window & { dataLayer?: IArguments[] };
let started = false;

function gtag(..._args: unknown[]) {
  (analyticsWindow.dataLayer ??= []).push(arguments);
}

export function startAnalytics() {
  if (!analyticsEnabled || started) return;
  started = true;

  // Rairio shares a single canonical page. Send only the origin of the referrer.
  gtag('js', new Date());
  gtag('config', measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: `${productionOrigin}/`,
    page_title: APP_NAME,
    page_referrer: document.referrer ? new URL(document.referrer).origin : '',
  });
  gtag('event', 'page_view');

  const tag = document.createElement('script');
  tag.async = true;
  tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.append(tag);
}

export function trackAnalytics(event: 'timetable_open' | 'journey_search') {
  if (started) gtag('event', event);
}
