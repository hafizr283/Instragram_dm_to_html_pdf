// content.js - Extracts messages using COLOR detection and improved scrolling
// Adapted from proven Instagram message deleter logic

let extractionInProgress = false;
let stopExtractionFlag = false;

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function reportProgress(progress, message, messageCount = null, scrollProgress = 0) {
    try {
        chrome.runtime.sendMessage({
            type: 'extractionProgress',
            progress: Math.min(100, Math.floor(progress)),
            message,
            messageCount,
            scrollProgress
        });
    } catch (err) {
        console.warn('reportProgress failed', err);
    }
}

function reportComplete(partial = false) {
    try {
        chrome.runtime.sendMessage({
            type: partial ? 'extractionStopped' : 'extractionComplete'
        });
    } catch (e) {}
}

function reportError(err) {
    try {
        chrome.runtime.sendMessage({
            type: 'extractionError',
            error: String(err)
        });
    } catch (e) {}
}

function escapeHtml(str) {
    if (!str && str !== 0) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function getConversationTitle() {
    const selectors = [
        'header h1', 'header h2', 'header span[dir="auto"]',
        'header a[role="link"] span', '[role="banner"] span', 'header div span'
    ];
    for (const sel of selectors) {
        try {
            const els = document.querySelectorAll(sel);
            for (const el of els) {
                const txt = el.textContent && el.textContent.trim();
                if (txt && txt.length > 0 && txt.length < 100 && !/message|direct|details|search/i.test(txt)) {
                    return txt.trim();
                }
            }
        } catch (e) {}
    }
    return 'Instagram_Conversation';
}

// ===== COLOR-BASED MESSAGE DETECTION (From deleter script) =====
function isMyMessage(row) {
    // Find the message bubble inside the row
    const bubbles = row.querySelectorAll('div');

    for (let bubble of bubbles) {
        const bgColor = window.getComputedStyle(bubble).backgroundColor;

        // Parse RGB values
        const rgbMatch = bgColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
        if (rgbMatch) {
            const r = parseInt(rgbMatch[1]);
            const g = parseInt(rgbMatch[2]);
            const b = parseInt(rgbMatch[3]);

            // Instagram blue is typically rgb(0, 149, 246) or similar
            // Check if blue component is dominant
            if (b > 200 && b > r && b > g) {
                return true;
            }

            // Alternative: Check for any blue-ish color
            if (b > 150 && b > r + 50 && b > g + 50) {
                return true;
            }
        }
    }

    return false;
}

// ===== IMPROVED SCROLL CONTAINER DETECTION (From deleter script) =====
function getMessageContainer() {
    let scrollContainer = null;

    // Find the main chat scroll container
    const containers = document.querySelectorAll('div');
    for (let container of containers) {
        if (container.scrollHeight > container.clientHeight &&
            container.clientHeight > 300 && // Avoid small scrollable elements
            (container.getAttribute('role') === 'log' || container.querySelector('[role="row"]'))) {
            scrollContainer = container;
            break;
        }
    }

    // Fallback if not found
    if (!scrollContainer) {
        scrollContainer = document.querySelector('[role="grid"]')?.parentElement;
    }
    if (!scrollContainer) {
        scrollContainer = document.getElementById('scrollview');
    }

    return scrollContainer;
}

// ===== IMPROVED SCROLLING (From deleter script) =====
async function scrollToLoadAllMessages(container) {
    let attempts = 0;
    let unchanged = 0;
    const maxAttempts = 100;
    const maxUnchanged = 6;
    const scrollAmount = 600;

    console.log('Starting scroll to load all messages...');

    while (attempts < maxAttempts && !stopExtractionFlag) {
        attempts++;

        const currentScroll = container.scrollTop;

        // Check if we're at the top
        if (currentScroll === 0) {
            console.log('Reached the top of the conversation');
            break;
        }

        const prevHeight = container.scrollHeight;

        // Scroll up
        container.scrollBy({
            top: -scrollAmount,
            behavior: 'smooth'
        });

        await sleep(2000); // Wait for messages to load

        const currHeight = container.scrollHeight;

        reportProgress(10 + (attempts / maxAttempts) * 50,
                      `Loading messages... (${attempts}/${maxAttempts})`,
                      null,
                      Math.min(100, Math.floor((attempts/maxAttempts)*100)));

        // Check if content changed
        if (Math.abs(currHeight - prevHeight) < 20) {
            unchanged++;
            if (unchanged >= maxUnchanged) {
                console.log('No new messages loaded after multiple attempts');
                break;
            }
        } else {
            unchanged = 0;
        }
    }

    // Scroll back to bottom to capture everything
    container.scrollTop = container.scrollHeight;
    await sleep(800);

    console.log(`Scrolling complete after ${attempts} attempts`);
    return attempts;
}

// ===== IMPROVED MESSAGE PARSING (Using role="row" and color detection) =====
function parseMessages(container, conversationTitle) {
    const messages = [];

    // Get all message rows
    const allRows = document.querySelectorAll('[role="row"]');
    console.log(`Found ${allRows.length} message rows`);

    // Patterns to filter out (UI elements, not actual messages)
    const filterPatterns = [
        /^you sent$/i,
        /^enter$/i,
        /^you replied to/i,
        /replied to you$/i,
        /^yesterday at \d/i,
        /^today at \d/i,
        /^\d{1,2}:\d{2} (am|pm)/i,
        /^(mon|tue|wed|thu|fri|sat|sun)/i,
        /^sent$/i,
        /^delivered$/i,
        /^seen$/i,
        /^typing\.\.\.$/i,
        /^active now$/i,
        /^active \d+/i,
        /^liked a message$/i,
        /^reacted/i,
        /^unsent a message$/i
    ];

    const seen = new Set();
    const seenTexts = new Set();

    for (const row of allRows) {
        if (seen.has(row)) continue;
        seen.add(row);

        try {
            // Find the message text - look for the main message content
            const textEl = row.querySelector('[dir="auto"]') || row.querySelector('span');
            if (!textEl) continue;

            const text = (textEl.innerText || textEl.textContent || '').trim();

            // Skip empty or very long messages
            if (!text || text.length === 0 || text.length > 5000) continue;

            // Filter out UI elements and system messages
            let isUIElement = false;
            for (const pattern of filterPatterns) {
                if (pattern.test(text)) {
                    isUIElement = true;
                    console.log(`Filtered out UI element: "${text}"`);
                    break;
                }
            }
            if (isUIElement) continue;

            // Skip very short messages that are likely UI elements (less than 3 chars)
            if (text.length < 3) {
                console.log(`Skipped short text: "${text}"`);
                continue;
            }

            // Skip duplicate texts (same message appearing multiple times)
            if (seenTexts.has(text)) {
                console.log(`Skipped duplicate: "${text}"`);
                continue;
            }
            seenTexts.add(text);

            // Use color detection to determine if it's your message
            const isYourMessage = isMyMessage(row);

            // Try to find sender name for other person's messages
            let senderName = null;
            if (!isYourMessage) {
                const possibleName = row.querySelector('[role="link"]') ||
                                    row.querySelector('strong') ||
                                    row.querySelector('h3') ||
                                    row.querySelector('h2');
                if (possibleName && possibleName.innerText) {
                    const name = possibleName.innerText.trim();
                    // Make sure the name isn't the same as the message text
                    if (name !== text && name.length < 50) {
                        senderName = name;
                    }
                }
            }

            const sender = isYourMessage ? 'You' : (senderName || conversationTitle || 'Other');

            messages.push({
                sender,
                text: escapeHtml(text),
                isYou: isYourMessage
            });

        } catch (err) {
            console.warn('Error parsing message row:', err);
        }
    }

    console.log(`Parsed ${messages.length} messages after filtering`);

    // If no messages found via role="row", try fallback
    if (messages.length === 0) {
        console.log('Trying fallback message detection...');
        const spans = Array.from(container.querySelectorAll('span[dir="auto"]'));
        for (const sp of spans) {
            const t = (sp.innerText || sp.textContent || '').trim();
            if (!t || t.length === 0 || t.length < 3) continue;

            // Apply same filters
            let isUIElement = false;
            for (const pattern of filterPatterns) {
                if (pattern.test(t)) {
                    isUIElement = true;
                    break;
                }
            }
            if (isUIElement || seenTexts.has(t)) continue;
            seenTexts.add(t);

            // Try to detect if it's your message by checking parent's background color
            let isYours = false;
            let parent = sp.closest('div');
            if (parent) {
                const bgColor = window.getComputedStyle(parent).backgroundColor;
                const rgbMatch = bgColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
                if (rgbMatch) {
                    const b = parseInt(rgbMatch[2]);
                    isYours = b > 150;
                }
            }

            messages.push({
                sender: isYours ? 'You' : (conversationTitle || 'Other'),
                text: escapeHtml(t),
                isYou: isYours
            });
        }
    }

    // Remove consecutive duplicates from same sender
    const cleanedMessages = [];
    for (let i = 0; i < messages.length; i++) {
        const current = messages[i];
        const prev = cleanedMessages[cleanedMessages.length - 1];

        // Skip if same sender and same text as previous
        if (prev && prev.sender === current.sender && prev.text === current.text) {
            console.log(`Removed consecutive duplicate: "${current.text}"`);
            continue;
        }

        cleanedMessages.push(current);
    }

    console.log(`Final message count: ${cleanedMessages.length}`);
    return cleanedMessages;
}

async function prepareForCapture(container) {
    const original = {
        html: document.documentElement.style.cssText,
        body: document.body.style.cssText,
        container: container.style.cssText
    };
    const siblings = Array.from(document.body.children).filter(c => c !== container);
    const siblingDisplays = siblings.map(s => s.style ? s.style.display : '');

    siblings.forEach(s => { if (s.style) s.style.display = 'none'; });

    container.style.position = 'fixed';
    container.style.left = '0';
    container.style.top = '0';
    container.style.width = '100vw';
    container.style.height = 'auto';
    container.style.overflow = 'visible';
    container.style.background = '#ffffff';
    container.style.zIndex = '999999';
    document.body.style.overflow = 'visible';
    document.documentElement.style.overflow = 'visible';

    await sleep(400);
    return { original, siblings, siblingDisplays };
}

async function restoreAfterCapture(state, container) {
    try {
        document.documentElement.style.cssText = state.original.html;
        document.body.style.cssText = state.original.body;
        container.style.cssText = state.original.container;
        state.siblings.forEach((s, i) => {
            if (s.style) s.style.display = state.siblingDisplays[i];
        });
    } catch (err) {}
    await sleep(300);
}

function requestBackgroundCapture(timeoutMs = 15000) {
    return new Promise(resolve => {
        let done = false;
        const timer = setTimeout(() => {
            if (!done) {
                done = true;
                resolve({ error: 'Background capture timed out' });
            }
        }, timeoutMs);

        chrome.runtime.sendMessage({ type: 'capture_full_page' }, (response) => {
            if (done) return;
            clearTimeout(timer);
            done = true;
            if (chrome.runtime.lastError) {
                resolve({ error: chrome.runtime.lastError.message });
            } else {
                resolve(response || { error: 'No response from background' });
            }
        });
    });
}

function buildExportHtml(conversationTitle, screenshotDataUrl, messages, partial = false) {
    const title = partial ? `${conversationTitle} (Partial)` : conversationTitle;
    const escTitle = escapeHtml(title);

    let messagesHtml = '';
    messages.forEach(msg => {
        const side = msg.isYou ? 'right' : 'left';
        const initial = escapeHtml((msg.sender && msg.sender[0]) ? msg.sender[0].toUpperCase() : '?');
        messagesHtml += `
            <div class="message-wrapper ${side}">
                <div class="avatar">${initial}</div>
                <div class="bubble">
                    <div class="sender">${escapeHtml(msg.sender)}</div>
                    <div class="text">${msg.text}</div>
                </div>
            </div>
        `;
    });

    const screenshotSection = screenshotDataUrl
        ? `<div class="screenshot-section"><img src="${screenshotDataUrl}" class="screenshot" alt="Conversation Screenshot"></div>`
        : '';

    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escTitle}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f5f5f5; padding: 20px; }
        .container { max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); padding: 20px; }
        .header { text-align: center; border-bottom: 2px solid #e0e0e0; padding-bottom: 20px; margin-bottom: 20px; }
        .header h1 { color: #000; font-size: 24px; margin-bottom: 8px; }
        .header .info { color: #666; font-size: 12px; }
        .screenshot-section { margin: 20px 0; text-align: center; }
        .screenshot { max-width: 100%; height: auto; border-radius: 8px; border: 1px solid #ddd; }
        .messages { display: flex; flex-direction: column; gap: 12px; margin-top: 20px; }
        .message-wrapper { display: flex; gap: 8px; margin-bottom: 8px; }
        .message-wrapper.right { flex-direction: row-reverse; }
        .avatar { width: 32px; height: 32px; border-radius: 50%; background: linear-gradient(135deg, #667eea, #764ba2); color: white; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 12px; flex-shrink: 0; }
        .bubble { max-width: 70%; }
        .message-wrapper.left .bubble { background: #e0e0e0; }
        .message-wrapper.right .bubble { background: #667eea; color: white; }
        .sender { font-size: 12px; font-weight: 600; margin-bottom: 4px; opacity: 0.8; }
        .text { font-size: 14px; line-height: 1.4; padding: 8px 12px; border-radius: 8px; word-wrap: break-word; }
        .message-wrapper.left .text { background: #e0e0e0; color: #000; }
        .message-wrapper.right .text { background: #667eea; color: white; }
        @media print { body { padding: 0; background: white; } .container { box-shadow: none; } }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>${escTitle}</h1>
            <div class="info">Exported from Instagram Direct Messages</div>
            <div class="info" style="margin-top: 4px;">Total Messages: ${messages.length}</div>
        </div>
        ${screenshotSection}
        <div class="messages">${messagesHtml}</div>
        <div style="text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e0e0e0; font-size: 12px; color: #999;">
            To save as PDF: Press Ctrl/Cmd+P → Save as PDF.
        </div>
    </div>
</body>
</html>`;
}

async function handleExtractionRequest() {
    if (extractionInProgress) {
        reportError('Extraction already in progress');
        return;
    }

    extractionInProgress = true;
    stopExtractionFlag = false;

    try {
        reportProgress(5, 'Finding message container...');
        const container = getMessageContainer();
        if (!container) {
            throw new Error('Could not find Instagram message container. Make sure you\'re in a DM conversation.');
        }

        console.log('Message container found:', container);

        const conversationTitle = getConversationTitle();
        reportProgress(8, `Conversation: ${conversationTitle}`);

        reportProgress(10, 'Loading all messages (scrolling to top)...');
        await scrollToLoadAllMessages(container);

        if (stopExtractionFlag) {
            const messages = parseMessages(container, conversationTitle);
            const html = buildExportHtml(conversationTitle, null, messages, true);
            downloadHtml(html, conversationTitle);
            reportProgress(100, 'Stopped.');
            reportComplete(true);
            return;
        }

        reportProgress(65, 'Parsing messages...');
        const messages = parseMessages(container, conversationTitle);
        reportProgress(70, `Found ${messages.length} messages`, messages.length);

        if (messages.length === 0) {
            throw new Error('No messages found. Make sure you\'re viewing a conversation.');
        }

        if (stopExtractionFlag) {
            const html = buildExportHtml(conversationTitle, null, messages, true);
            downloadHtml(html, conversationTitle);
            reportProgress(100, 'Stopped.');
            reportComplete(true);
            return;
        }

        reportProgress(75, 'Preparing for screenshot...');
        const captureState = await prepareForCapture(container);

        reportProgress(80, 'Capturing screenshot...');
        const captureResponse = await requestBackgroundCapture();
        await restoreAfterCapture(captureState, container);

        const screenshotDataUrl = captureResponse.dataUrl || null;
        if (captureResponse.error) {
            console.warn('Screenshot capture failed:', captureResponse.error);
        }

        reportProgress(90, 'Building HTML...');
        const html = buildExportHtml(conversationTitle, screenshotDataUrl, messages, stopExtractionFlag);

        reportProgress(95, 'Downloading file...');
        downloadHtml(html, conversationTitle);

        reportProgress(100, 'Complete!');
        reportComplete(false);

    } catch (err) {
        console.error('Extraction error:', err);
        reportError(err.message || 'Unknown error during extraction');
    } finally {
        extractionInProgress = false;
        stopExtractionFlag = false;
    }
}

function downloadHtml(html, conversationTitle) {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Instagram_DM_${conversationTitle}_${new Date().toISOString().slice(0,10)}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'extractMessages') {
        handleExtractionRequest();
        sendResponse({ status: 'started' });
    } else if (message.action === 'stopExtraction') {
        stopExtractionFlag = true;
        sendResponse({ status: 'stop requested' });
    }
    return true;
});

console.log('Instagram DM Exporter content script loaded (v2 - Color Detection)');