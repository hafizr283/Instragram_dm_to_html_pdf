// popup.js - controls UI and communicates with content script

const exportBtn = document.getElementById('exportHtmlBtn');
const stopBtn = document.getElementById('stopBtn');
const statusEl = document.getElementById('status');
const statsGrid = document.getElementById('statsGrid');
const progressSection = document.getElementById('progressSection');
const progressBar = document.getElementById('progressBar');
const progressText = document.getElementById('progressText');
const messageCountEl = document.getElementById('messageCount');
const scrollProgressEl = document.getElementById('scrollProgress');

let extractionActive = false;

function showStatus(type, text) {
    statusEl.className = 'status active';
    statusEl.style.background = type === 'error' ? '#f8d7da' : type === 'success' ? '#d4edda' : '#fff3cd';
    statusEl.style.color = type === 'error' ? '#721c24' : type === 'success' ? '#155724' : '#856404';
    statusEl.textContent = text;
}

function resetUI() {
    extractionActive = false;
    statsGrid.classList.remove('active');
    progressSection.style.display = 'none';
    stopBtn.classList.remove('active');
    exportBtn.disabled = false;
    progressBar.style.width = '0%';
    progressText.textContent = '';
    messageCountEl.textContent = '0';
    scrollProgressEl.textContent = '0%';
}

function updateProgress(data) {
    statsGrid.classList.add('active');
    progressSection.style.display = 'block';
    stopBtn.classList.add('active');
    progressBar.style.width = (data.progress || 0) + '%';
    progressText.textContent = data.message || '';
    messageCountEl.textContent = data.messageCount || 'N/A';
    scrollProgressEl.textContent = (data.scrollProgress || 0) + '%';
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || !request.type) return;
    if (request.type === 'extractionProgress') {
        updateProgress(request);
    } else if (request.type === 'extractionComplete') {
        resetUI();
        showStatus('success', '✅ Success! HTML downloaded. Open file and press Ctrl+P to save as PDF.');
    } else if (request.type === 'extractionError') {
        resetUI();
        showStatus('error', `❌ Error: ${request.error}`);
    } else if (request.type === 'extractionStopped') {
        resetUI();
        showStatus('warning', '⚠️ Stopped. Partial HTML downloaded.');
    }
    sendResponse({received:true});
});

async function startExtraction() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || !tab.url || !tab.url.includes('instagram.com')) {
            showStatus('error', '❌ Open an Instagram DM conversation first (instagram.com/direct/...)');
            return;
        }
        exportBtn.disabled = true;
        extractionActive = true;
        statsGrid.classList.add('active');
        progressSection.style.display = 'block';
        stopBtn.classList.add('active');
        updateProgress({ progress: 2, message: 'Initializing...', messageCount: 'N/A', scrollProgress: 0 });
        chrome.tabs.sendMessage(tab.id, { action: 'extractMessages', exportType: 'html' }, (resp) => {
            if (chrome.runtime.lastError) {
                resetUI();
                showStatus('error', `❌ ${chrome.runtime.lastError.message}`);
            }
        });
    } catch (err) {
        resetUI();
        showStatus('error', `❌ ${err.message}`);
    }
}

async function stopExtraction() {
    if (!extractionActive) return;
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        chrome.tabs.sendMessage(tab.id, { action: 'stopExtraction' }, () => {});
    } catch (err) {
        console.warn('Stop request failed', err);
    }
}

exportBtn.addEventListener('click', startExtraction);
stopBtn.addEventListener('click', stopExtraction);

// On popup open, check if active tab is instagram and show hint
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0] || !tabs[0].url || !tabs[0].url.includes('instagram.com')) {
        showStatus('warning', '⚠️ Please navigate to an Instagram Direct Message conversation');
    }
});