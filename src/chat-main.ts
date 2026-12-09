// The stand-alone private chat page (chat.html), for teachers and scholars invited by a code.
// It has only the chat: no AI, no settings, no passcode.
import './style.css';
import { chatView } from './chat/chat-view';
import { normCode } from './chat/chat';
import { fillLogos } from './logo';
import { watchCalls } from './chat/call';

fillLogos();

const root = document.getElementById('chat-root')!;
const share = async (text: string) => {
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return true;
    }
  } catch {
    /* fall back to copying */
  }
  return false;
};

// The code comes in the link after "#"; it is never sent to the website. Remove it from the address bar afterwards.
function open() {
  const code = normCode(location.hash) ?? undefined;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  chatView(root, { defaultName: '', openCode: code, share });
}
open();
watchCalls();
setInterval(() => watchCalls(), 30_000);
// A second invite link opened in the same tab.
addEventListener('hashchange', () => location.hash.includes('c=') && open());
