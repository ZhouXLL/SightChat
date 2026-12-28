import { renderSettings } from './settings';
import { OPTIONS_CSS } from './styles';
import { renderWelcome } from './welcome';

type Route = 'settings' | 'welcome';

function currentRoute(): Route {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  return hash === 'welcome' ? 'welcome' : 'settings';
}

const app = document.getElementById('app') as HTMLElement;

function render(): void {
  const route = currentRoute();
  const version = chrome.runtime.getManifest().version;
  app.innerHTML = `
    <header class="topbar">
      <div class="brand"><img class="logo" src="icons/icon48.png" alt="" width="24" height="24" /><span>SightChat</span></div>
      <nav class="tabs">
        <a href="#/settings" class="${route === 'settings' ? 'active' : ''}">设置</a>
        <a href="#/welcome" class="${route === 'welcome' ? 'active' : ''}">引导</a>
      </nav>
      <div class="grow"></div>
      <span class="ver">v${version}</span>
    </header>
    <main class="view" id="view"></main>
  `;
  const view = document.getElementById('view') as HTMLElement;
  if (route === 'welcome') void renderWelcome(view);
  else void renderSettings(view);
}

function boot(): void {
  const style = document.createElement('style');
  style.textContent = OPTIONS_CSS;
  document.head.appendChild(style);
  window.addEventListener('hashchange', render);
  render();
}

boot();
