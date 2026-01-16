// Background script for Koinos Snap Bridge
// Responds to any extension messages that KoinDX might send to check if wallet is installed

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[Koinos Snap Bridge] Background received message:', message);

  // Respond to ping/check messages
  if (message.command === 'ping' || message.type === 'ping') {
    sendResponse({ status: 'ok', isKondor: true });
    return true;
  }

  // For any other message, acknowledge it
  sendResponse({ status: 'ok' });
  return true;
});

// Listen for external messages (from web pages)
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  console.log('[Koinos Snap Bridge] External message from:', sender.url, message);
  sendResponse({ status: 'ok', isKondor: true });
  return true;
});

console.log('[Koinos Snap Bridge] Background script loaded');
