// Inject kondor-compat.js into the page context
(function() {
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('kondor-compat.js');
  script.onload = function() {
    console.log('[Koinos Snap Bridge] Kondor compatibility layer injected');
    this.remove();
  };
  (document.head || document.documentElement).appendChild(script);
})();
