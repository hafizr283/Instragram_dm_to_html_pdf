# Instagram DM Exporter

This is a browser extension that allows you to export your Instagram Direct Messages into a readable HTML format.

## How it Works

This extension uses a combination of content scripts and background scripts to extract and package your Instagram DMs. Here's a breakdown of the process:

- **`manifest.json`**: This is the main configuration file for the extension. It defines the extension's name, version, permissions, and the scripts it uses.
- **`popup.html` and `popup.js`**: These files create the user interface for the extension. When you click on the extension's icon in your browser, this is the interface you see. The JavaScript in `popup.js` handles the button clicks and communicates with the content script.
- **`content.js`**: This script is injected into the Instagram DM page. It's responsible for the core logic of the extension, which includes:
    - Scrolling through your DMs to load the entire conversation history.
    - Parsing the HTML to extract individual messages, including the sender and the message content.
    - Building a clean HTML file with the extracted messages.
- **`background.js`**: This script runs in the background and has access to Chrome APIs that the content script doesn't. It's used to capture a screenshot of the conversation, which is then embedded in the exported HTML file.

## How to Install

1. **Download the extension files**: You can either clone this repository or download the files as a ZIP archive.
2. **Open Chrome Extensions**: Open the Chrome browser and navigate to `chrome://extensions`.
3. **Enable Developer Mode**: In the top-right corner of the Extensions page, toggle the "Developer mode" switch to the "on" position.
4. **Load the extension**: Click the "Load unpacked" button that appears on the left side of the page.
5. **Select the extension directory**: In the file selection dialog, navigate to the directory where you saved the extension files and select the `instagram-dm-exporter` directory.

The extension should now be installed and ready to use.

## How to Use

1. **Navigate to Instagram DMs**: Open a conversation you want to export in your browser.
2. **Click the extension icon**: Click the Instagram DM Exporter icon in your browser's toolbar.
3. **Click "Export Conversation"**: In the extension's popup, click the "Export Conversation" button.
4. **Wait for the export to complete**: The extension will scroll through the conversation to load all the messages and then download an HTML file.
5. **View the exported file**: You can open the downloaded HTML file in any browser to view your conversation.

## Ongoing Project

This is an ongoing project, and there may be bugs or limitations. Future updates will include new features and improvements.
