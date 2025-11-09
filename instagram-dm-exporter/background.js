// background.js - Service worker for Instagram DM Exporter
// Handles screenshot via chrome.debugger and returns data URL to content script.

// Listen for extension installed
chrome.runtime.onInstalled.addListener(() => {
  console.log('Instagram DM Exporter v2.0 installed');
});

// Helper to send async responses from onMessage
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request && request.type === 'capture_full_page') {
      // Ensure we have a tab id
      const tabId = sender.tab && sender.tab.id;
      if (typeof tabId !== 'number') {
          sendResponse({ error: 'No tab id available to capture.' });
          return true;
      }

      // Protocol version
      const protocolVersion = '1.3';
      try {
          chrome.debugger.attach({ tabId }, protocolVersion, () => {
              if (chrome.runtime.lastError) {
                  const msg = chrome.runtime.lastError.message || 'Unknown error attaching debugger';
                  console.error('Debugger attach error:', msg);
                  sendResponse({ error: `Debugger attach failed: ${msg}` });
                  return;
              }

              // Enable the Page domain (optional, but sometimes required)
              chrome.debugger.sendCommand({ tabId }, 'Page.enable', {}, (enableResp) => {
                  // ignore enableResp; proceed to capture
                  chrome.debugger.sendCommand(
                      { tabId },
                      'Page.captureScreenshot',
                      { format: 'png', captureBeyondViewport: true, fromSurface: true },
                      (response) => {
                          // detach regardless of result
                          try {
                              chrome.debugger.detach({ tabId }, () => {
                                  if (chrome.runtime.lastError) {
                                      console.warn('Debugger detach warning:', chrome.runtime.lastError.message);
                                  }
                              });
                          } catch (err) {
                              console.warn('Error detaching debugger:', err);
                          }

                          if (chrome.runtime.lastError) {
                              const emsg = chrome.runtime.lastError.message || 'Unknown error capturing screenshot';
                              console.error('Page.captureScreenshot lastError:', emsg);
                              sendResponse({ error: `Capture error: ${emsg}` });
                              return;
                          }

                          if (response && response.data) {
                              sendResponse({ dataUrl: 'data:image/png;base64,' + response.data });
                          } else {
                              console.error('Page.captureScreenshot returned no data:', response);
                              sendResponse({ error: 'Capture returned no data' });
                          }
                      }
                  );
              });
          });
      } catch (err) {
          console.error('Unexpected error during capture:', err);
          sendResponse({ error: 'Unexpected background error: ' + (err && err.message ? err.message : String(err)) });
      }

      // Keep the message channel open for async response
      return true;
  }

  // Allow other messages to pass (e.g., progress forwarding) – not handled here
  return false;
});

// Optional: log connections to keep worker alive briefly during debug
chrome.runtime.onConnect.addListener(() => {
  console.log('background service worker connected');
});