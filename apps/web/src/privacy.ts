// The privacy page's script (apps/web/privacy.html): the app's saved language, without the app.
import { setLocale } from '@/i18n';

const buttons = document.querySelectorAll<HTMLButtonElement>('button[data-locale]');

function show(locale: 'sl' | 'en') {
  setLocale(locale); // also sets <html lang>, which hides the other text
  for (const button of buttons)
    button.setAttribute('aria-pressed', String(button.dataset.locale === locale));
}

for (const button of buttons)
  button.addEventListener('click', () => show(button.dataset.locale === 'en' ? 'en' : 'sl'));
show(document.documentElement.lang === 'en' ? 'en' : 'sl');
document.documentElement.dataset.ready = '';
