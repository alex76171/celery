// "Lessn Chats": the messenger as its own app (own icon on the home screen). The normal Lessn icon leaves this mode.
import { S } from './core.js';
import { setView, render } from './app.js';

export function enterChatApp() {
  S.chatApp = true;
  document.documentElement.classList.add('chat-app');
  if (S.view !== 'msgs' && S.view !== 'msg-room') setView('msgs', 'fade'); else render();
}
export function exitChatApp(go = true) {
  if (!S.chatApp) return;
  S.chatApp = false;
  document.documentElement.classList.remove('chat-app');
  if (go) setView((S.settings.tabs || ['today'])[0] || 'today', 'fade');
}
