import { renderMemory } from './memory';
import { renderSettings } from './settings';
import { OPTIONS_CSS } from './styles';
import { renderWelcome } from './welcome';

type Route = 'settings' | 'welcome' | 'memory';

function currentRoute(): Route {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (hash === 'welcome') return 'welcome';
  if (hash === 'memory') return 'memory';
  return 'settings';
}

const app = document.getElementById('app') as HTMLElement;

function render(): void {
  const route = currentRoute();
  const version = chrome.runtime.getManifest().version;
  app.innerHTML = `
    <header class="topbar">
      <div class="brand"><span class="logo"></span><span>SightChat</span></div>
      <nav class="tabs">
        <a href="#/settings" class="${route === 'settings' ? 'active' : ''}">设置</a>
        <a href="#/memory" class="${route === 'memory' ? 'active' : ''}">记忆</a>
        <a href="#/welcome" class="${route === 'welcome' ? 'active' : ''}">引导</a>
      </nav>
      <div class="grow"></div>
      <span class="ver">v${version}</span>
    </header>
    <main class="view" id="view"></main>
  `;
  const view = document.getElementById('view') as HTMLElement;
  if (route === 'welcome') void renderWelcome(view);
  else if (route === 'memory') void renderMemory(view);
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
