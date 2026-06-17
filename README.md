# Konselit Capture

**Konselit Capture** is a lightweight, privacy-friendly Chrome extension that captures complete web pages as high-quality PNG screenshots.

- Full-page screenshot capture
- High-quality PNG output
- Support for standard document scrolling
- Support for nested scroll containers
- Dynamic and lazy-loaded content handling
- Fixed and sticky element management
- Local browser-based processing
- Automatic file naming
- Manifest V3 architecture

---

## Features

- Captures complete pages, not only the visible viewport
- Automatically scrolls through the active page
- Combines captured frames into one PNG
- Supports pages that scroll inside nested containers (for example, chat-style web apps)
- Handles lazy-loaded images, videos, and same-origin iframes
- Reduces repeated fixed and sticky elements across frames
- Crops to the active scroll container when needed
- Restores the original scroll position and inline styles after capture
- Automatically downloads the generated image
- Generates file names using page title and timestamp
- Works entirely inside Chrome
- Does not send user data to external services
- Built with plain JavaScript, HTML, and CSS — no frameworks or external libraries

---

## Screenshots

> Screenshot assets are not included in the repository yet. You can add preview images later under a `docs/` folder.

```md
![Konselit Capture Popup](docs/popup-preview.png)

![Full Page Capture Example](docs/full-page-example.png)
```

Once added, these images will show the popup UI and a sample full-page capture result.

---

## Installation

Konselit Capture is not published on the Chrome Web Store yet. Install it manually in Developer Mode:

1. Clone or download this repository
2. Extract the ZIP file if you downloaded an archive
3. Open **Google Chrome**
4. Navigate to `chrome://extensions`
5. Enable **Developer mode** (top-right toggle)
6. Click **Load unpacked**
7. Select the project folder that contains `manifest.json`
8. Pin the extension from the Chrome extensions menu for quick access

**Example project path (Windows):**

```text
C:\path\to\konselit-capture
```

Replace the path with the actual location of your local copy.

---

## Usage

1. Open a normal web page
2. Click the **Konselit Capture** icon in the Chrome toolbar
3. Click **Capture Full Page**
4. Wait while the extension scrolls, captures, and processes the page
5. The generated PNG will download automatically

The popup may close after you start a capture. The process continues in the background. Reopen the popup to check the latest status.

### Status messages

During capture, the popup may show messages such as:

| Status | Meaning |
|--------|---------|
| **Ready** | The extension is idle and ready to capture |
| **Preparing page…** | Detecting scroll target and preparing the page |
| **Capturing X / Y…** | Scrolling and capturing frames |
| **Stitching image…** | Combining frames into a single PNG |
| **Download complete** | The PNG was saved successfully |
| **Capture failed** | An error occurred; see [Troubleshooting](#troubleshooting) |

### Output file name format

Downloads use this pattern:

```text
page-title_YYYY-MM-DD_HH-mm-ss.png
```

If the page title is empty, the hostname is used instead. Invalid filename characters are removed automatically.

---

## Updating the Extension During Development

After changing the code:

1. Open `chrome://extensions`
2. Find **Konselit Capture**
3. Click the **Reload** icon
4. Refresh the target web page
5. Test the extension again

---

## Project Structure

```text
konselit-capture/
├── manifest.json        # Extension manifest (Manifest V3)
├── popup.html           # Popup markup
├── popup.css            # Popup styles (Konselit brand theme)
├── popup.js             # Popup logic and status handling
├── background.js        # Service worker: capture flow and download
├── content.js           # Page scroll detection, preparation, and restore
├── offscreen.html       # Offscreen document shell
├── offscreen.js         # Canvas stitching logic
├── generate-icons.js    # Optional helper to regenerate PNG icons
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

### File overview

| File | Role |
|------|------|
| `manifest.json` | Declares permissions, icons, popup, and service worker |
| `popup.html` / `popup.css` / `popup.js` | Toolbar popup UI and user interaction |
| `background.js` | Coordinates scrolling, screenshots, stitching, and download |
| `content.js` | Runs in the page: detects scroll targets, scrolls, hides fixed UI, restores state |
| `offscreen.html` / `offscreen.js` | Stitches captured frames into one PNG using Canvas |
| `icons/` | Extension icons for Chrome UI |
| `generate-icons.js` | Development utility to rebuild icon assets |

---

## How It Works

1. The popup sends a capture request to the service worker
2. The service worker injects or connects to the content script
3. The content script detects the correct scroll target
4. The page is prepared (animations reduced, scroll state saved)
5. The page is scrolled in controlled steps
6. Chrome captures each visible frame with `chrome.tabs.captureVisibleTab`
7. The offscreen document combines the frames using Canvas
8. The final PNG is downloaded with `chrome.downloads.download`
9. Page styles, scroll position, and inline element styles are restored

### Standard document scrolling

For normal websites, the extension scrolls the document and measures the full page height using standard DOM dimensions.

### Nested scroll containers

Some modern web apps scroll inside an inner element instead of the window. Konselit Capture handles this by:

1. Checking whether `document.scrollingElement` is actually scrollable
2. Scanning visible elements with `overflow-y: auto`, `scroll`, or `overlay`
3. Selecting the largest meaningful scroll container
4. Scrolling with `element.scrollTop` instead of `window.scrollTo`
5. Cropping each screenshot to the container bounds
6. Stitching frames using real `scrollTop` values to avoid overlap gaps

### Content stability

Before each screenshot, the extension:

- Waits at least 700 ms after scrolling
- Waits for lazy-loaded media when possible (up to 2 seconds)
- Waits for `scrollHeight` to stabilize across consecutive measurements

### Infinite-scroll protection

On feeds such as social timelines, capture height is limited to **1.5× the height at capture start** to prevent endless scrolling.

---

## Permissions

Konselit Capture requests only the permissions defined in `manifest.json`:

| Permission | Why it is needed |
|------------|------------------|
| `activeTab` | Access the current tab only after the user clicks the extension |
| `scripting` | Inject `content.js` into the active page |
| `downloads` | Save the final PNG file locally |
| `offscreen` | Use an offscreen document for Canvas image stitching |
| `storage` | Store capture status in the browser session while the popup is closed |

No broad host permissions are required.

---

## Privacy

Konselit Capture is designed to keep your data on your device:

- No screenshots are uploaded
- No browsing data is collected
- No analytics or tracking
- No remote server communication
- All image processing happens locally in the browser
- The extension only accesses the active tab after direct user interaction

---

## Known Limitations

- Does not work on `chrome://` pages
- Does not work on the Chrome Web Store
- Does not work on restricted internal browser pages (`chrome-extension://`, `edge://`, and similar URLs)
- Extremely long pages may exceed browser canvas limits (approximately 30,000 pixels per side)
- Infinite-scroll websites are captured within a controlled height limit (1.5× initial height)
- Some complex animations, embedded cross-origin iframes, or protected media may not capture perfectly
- Content added after capture begins may not always be included
- Browser UI, address bar, and extension toolbar are not part of the capture
- Fixed and sticky elements appear only in the first frame; later frames hide them to avoid repetition
- Horizontal overflow beyond the captured container is not included

---

## Troubleshooting

### Extension does not load

- Make sure `manifest.json` is in the selected folder
- Check the error section on `chrome://extensions`
- Confirm all referenced files exist, including icons

### Only the visible area is captured

- Refresh the page
- Reload the extension from `chrome://extensions`
- Check whether the page uses a restricted browser URL
- Open DevTools and confirm the correct scroll container was detected (`[Konselit Capture] Scroll target:` log)

### Images are missing

- Wait for the page to finish loading before capture
- Scroll once manually before capture on pages with aggressive lazy loading
- Try again after reloading the page

### Changes are not visible

- Reload the extension from `chrome://extensions`
- Refresh the target web page

### Capture fails

- Open the extension service worker console from `chrome://extensions`
- Check for errors in the service worker and page console
- Try a standard website first to confirm the extension works
- Very long pages may fail with a “too large to capture” message

### Repeated UI elements in output

- Reload the page and capture again
- Some floating widgets outside the main scroll container may still appear if they are not fixed/sticky

---

## Development

### Stack

- JavaScript
- HTML
- CSS
- Chrome Extensions API
- Canvas API
- Manifest V3

### Setup

No build process is required.

- No framework
- No package manager
- No `npm install`
- No bundler

To work on the project:

1. Edit the source files directly
2. Reload the extension in `chrome://extensions`
3. Test on a normal web page

### Optional: regenerate icons

```bash
node generate-icons.js
```

This rebuilds the PNG files in the `icons/` folder.

---

## Roadmap

The following ideas are **not implemented yet** and may be added in future versions:

- JPEG export
- Image quality settings
- Selected area capture
- PDF export
- Screenshot preview before download
- Custom save location
- Mobile and tablet viewport presets
- Visual comparison mode

---

## Contributing

Contributions are welcome.

1. Fork the repository
2. Create a feature branch
3. Commit your changes with clear messages
4. Open a pull request

Please keep changes focused and avoid adding unnecessary dependencies.

---

## License

No license has been added yet. All rights are reserved unless stated otherwise.

---

## Author

Developed by **Konselit**.
