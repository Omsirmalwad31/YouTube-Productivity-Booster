/**
 * Content Script for YouTube Productivity Booster
 * Handles DOM manipulation, focus mode, notes panel, keyword blocking, and watch time tracking
 */

// ==================== Global State ====================
let focusModeActive = false;
let blockedKeywords = [];
let currentVideoId = null;
let isVideoPlaying = false;
let videoStartTime = 0;
let tabActive = true;
let focusModeObserver = null; // MutationObserver for focus mode
let hiddenElements = new Map(); // Track hidden elements for restoration

// Education content detection
const educationKeywords = [
    'tutorial', 'education', 'learn', 'course', 'lesson', 'educational',
    'how to', 'explained', 'physics', 'mathematics', 'history', 'science',
    'biology', 'chemistry', 'engineering', 'programming', 'coding',
    'documentary', 'ted talk', 'lecture', 'webinar', 'research',
    'technical', 'guide', 'masterclass', 'certification', 'skill'
];

const educationChannels = [
    'TED-Ed', 'Khan Academy', 'Veritasium', 'Kurzgesagt', 'Vsauce',
    '3Blue1Brown', 'Crash Course', 'Amoeba Sisters', 'PBS Learning',
    'Professor Dave Explains', 'The Organic Chemistry Tutor',
    'PatrickJMT', 'Codecademy', 'freeCodeCamp', 'Traversy Media',
    'Real Engineering', 'Practical Engineering', 'World Science Festival'
];

const entertainmentKeywords = [
    'funny', 'prank', 'reaction', 'challenge', 'meme', 'fail',
    'vlog', 'vlogging', 'mukbang', 'trending', 'viral',
    'workout', 'fitness', 'beauty', 'makeup', 'fashion',
    'gameplay', 'gaming', 'entertainment', 'music video'
];

// ==================== Initialization ====================

/**
 * Initialize content script on page load
 */
async function init() {
    await loadSettings();
    setupEventListeners();
    initializeNotePanel();
    monitorVideoPlayback();
    monitorTabVisibility();
    filterContentByKeywords();
    
    console.log('✅ Content script fully initialized');
}

document.addEventListener('DOMContentLoaded', init);
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// ==================== Settings Management ====================

async function loadSettings() {
    const data = await chrome.storage.local.get('blockedKeywords');
    blockedKeywords = data.blockedKeywords || [];
}

// ==================== Message Handlers ====================

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
        case 'activateFocusMode':
            activateFocusMode();
            sendResponse({ success: true });
            break;
        case 'deactivateFocusMode':
            deactivateFocusMode();
            sendResponse({ success: true });
            break;
        case 'toggleFocusMode':
            if (request.enabled) {
                activateFocusMode();
            } else {
                deactivateFocusMode();
            }
            sendResponse({ success: true });
            break;
        case 'updateBlockedKeywords':
            blockedKeywords = request.keywords || [];
            console.log('🔄 Keywords updated:', blockedKeywords);
            
            // Unblock previously blocked videos
            unblockAllVideos();
            
            // Reapply filtering with new keywords
            if (blockedKeywords.length > 0) {
                filterContentByKeywords();
            } else {
                if (keywordBlockingObserver) {
                    keywordBlockingObserver.disconnect();
                    keywordBlockingObserver = null;
                }
            }
            sendResponse({ success: true });
            break;
        default:
            sendResponse({ success: false, error: 'Unknown action' });
    }
    return true;
});

// ==================== Focus Mode Implementation ====================

/**
 * Display notification for focus mode status
 */
function displayFocusModeNotification(message) {
    // Remove any existing notification
    const existingNotif = document.getElementById('focus-mode-notification');
    if (existingNotif) existingNotif.remove();
    
    const notification = document.createElement('div');
    notification.id = 'focus-mode-notification';
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
        padding: 15px 20px;
        border-radius: 8px;
        font-size: 14px;
        font-weight: bold;
        z-index: 10000;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        animation: slideIn 0.3s ease-out;
    `;
    
    document.body.appendChild(notification);
    
    // Auto-remove after 5 seconds
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease-in';
        setTimeout(() => notification.remove(), 300);
    }, 5000);
}

/**
 * Activate focus mode - hide distractions and show only educational content
 */
function activateFocusMode() {
    if (focusModeActive) return;
    focusModeActive = true;
    
    console.log('🎯 Focus Mode ACTIVATED - Education Content Filter ON');

    // Hide all distractions immediately
    hideAllDistractions();
    
    // Inject CSS for comprehensive hiding
    injectFocusModeStyles();
    
    // Mark the body to identify focus mode state
    document.body.setAttribute('data-focus-mode', 'active');
    
    // Highlight current video as educational
    const videoTitle = document.querySelector('h1 yt-formatted-string')?.textContent || 'Unknown';
    displayFocusModeNotification('🎯 Focus Mode Active - Showing only educational content');
    
    // Monitor for dynamically loaded content and hide it
    startFocusModeMonitoring();
}

/**
 * Deactivate focus mode - restore content
 */
function deactivateFocusMode() {
    if (!focusModeActive) return;
    focusModeActive = false;
    
    console.log('🎯 Focus Mode DEACTIVATED - All content restored');
    
    // Stop monitoring
    stopFocusModeMonitoring();
    
    // Remove CSS
    removeFocusModeStyles();
    
    // Restore all content
    restoreAllContent();
    
    // Restore hidden non-educational videos
    document.querySelectorAll('[data-non-educational="true"]').forEach(el => {
        el.style.display = 'block';
        el.removeAttribute('data-non-educational');
    });
    
    // Remove focus mode marker
    document.body.removeAttribute('data-focus-mode');
    
    displayFocusModeNotification('✅ Focus Mode Off - All content restored');
}

/**
 * Check if a video is educational
 */
function isEducationalVideo(title, channelName = '') {
    const lowerTitle = (title || '').toLowerCase();
    const lowerChannel = (channelName || '').toLowerCase();
    
    // Check against whitelisted education channels
    if (educationChannels.some(ch => lowerChannel.includes(ch.toLowerCase()))) {
        return true;
    }
    
    // Check for education keywords
    const hasEducationKeyword = educationKeywords.some(kw => lowerTitle.includes(kw));
    
    // Check against entertainment keywords (negative indicator)
    const hasEntertainmentKeyword = entertainmentKeywords.some(kw => lowerTitle.includes(kw));
    
    // Educational if: has education keyword AND doesn't have entertainment keyword
    // OR is from a known education channel
    return hasEducationKeyword && !hasEntertainmentKeyword;
}

/**
 * Hide non-educational videos in recommendations
 */
function filterVideosForEducation() {
    // Target all video items in recommendations and search results
    const videoSelectors = [
        'ytd-rich-item-renderer',
        'ytd-video-renderer',
        'ytd-grid-video-renderer',
        'yt-formatted-string.style-scope.ytd-video-renderer'
    ];
    
    document.querySelectorAll('ytd-rich-item-renderer, ytd-video-renderer').forEach(item => {
        // Extract video title
        const titleElement = item.querySelector('a#video-title, a.yt-simple-endpoint');
        const title = titleElement?.textContent?.trim() || titleElement?.title || '';
        
        // Extract channel name
        const channelElement = item.querySelector('ytd-channel-name, yt-formatted-string.ytd-channel-renderer');
        const channelName = channelElement?.textContent?.trim() || '';
        
        // Check if educational
        if (title && !isEducationalVideo(title, channelName)) {
            // Hide non-educational videos
            item.style.display = 'none';
            item.setAttribute('data-non-educational', 'true');
            hiddenElements.set(item, 'block');
            console.log('🚫 Hidden non-educational video:', title);
        }
    });
}

/**
 * Hide all distracting elements on YouTube during focus mode
 */
function hideAllDistractions() {
    // Comprehensive list of YouTube distraction selectors
    const distractionSelectors = [
        // YouTube Shorts
        'div[data-page-type="shorts"]',
        'ytd-rich-item-renderer[is-in-shorts-feed]',
        'yt-formatted-string[role="button"][aria-label*="Shorts"]',
        'a[href*="/shorts/"]',
        
        // Comments section
        '#comments',
        'yt-comments',
        'yt-comment-thread-renderer',
        'ytd-comment-thread-renderer',
        'div[data-no-instant]',
        
        // Secondary column (recommendations/suggested videos)
        '#secondary',
        'ytd-secondary-column-renderer',
        'div#secondary-column',
        
        // Home feed and rich grids
        'ytd-rich-grid-renderer',
        'ytd-expanding-menu-renderer',
        'ytd-menu-renderer',
        
        // Autoplay and related videos
        '.ytp-autoplay-preview',
        'div[role="complementary"]',
        'ytd-endscreen-renderer',
        
        // Notifications and messaging
        'yt-notification-action-renderer',
        'ytd-notification-renderer',
        
        // Top bar non-essential items
        'ytd-topbar-menu-button-renderer',
        '[aria-label*="Search"]'
    ];
    
    distractionSelectors.forEach(selector => {
        const elements = document.querySelectorAll(selector);
        elements.forEach(el => {
            if (el && el.offsetParent !== null) { // Only hide if visible
                // Skip video player and primary content
                if (!el.closest('#movie_player') && !el.closest('#primary')) {
                    const originalDisplay = window.getComputedStyle(el).display;
                    hiddenElements.set(el, originalDisplay);
                    el.setAttribute('data-booster-hidden', 'true');
                    el.style.display = 'none';
                }
            }
        });
    });
    
    // Apply intelligent education content filtering
    filterVideosForEducation();
    
    console.log('📚 Focus mode: Hidden distractions and filtered to educational content');
}

/**
 * Restore all hidden content
 */
function restoreAllContent() {
    hiddenElements.forEach((originalDisplay, element) => {
        if (element && document.contains(element)) {
            element.removeAttribute('data-booster-hidden');
            element.style.display = originalDisplay;
        }
    });
    hiddenElements.clear();
}

/**
 * Monitor for new content and hide distractions in focus mode
 */
function startFocusModeMonitoring() {
    if (focusModeObserver) focusModeObserver.disconnect();
    
    focusModeObserver = new MutationObserver((mutations) => {
        // Only check mutations that add nodes
        const hasAddedNodes = mutations.some(m => m.addedNodes.length > 0);
        
        if (hasAddedNodes) {
            // Debounce the check to avoid excessive re-running
            clearTimeout(window.focusModeTimeout);
            window.focusModeTimeout = setTimeout(() => {
                if (focusModeActive) {
                    hideAllDistractions();
                }
            }, 100);
        }
    });
    
    // Observe the entire document for changes
    focusModeObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: false // Don't observe attribute changes to reduce overhead
    });
}

/**
 * Stop monitoring for new content
 */
function stopFocusModeMonitoring() {
    if (focusModeObserver) {
        focusModeObserver.disconnect();
        focusModeObserver = null;
    }
    clearTimeout(window.focusModeTimeout);
}

function injectFocusModeStyles() {
    if (document.getElementById('focus-mode-style')) return;
    
    const style = document.createElement('style');
    style.id = 'focus-mode-style';
    style.textContent = `
        /* Focus Mode - Hide all distractions */
        body[data-focus-mode="active"] #secondary,
        body[data-focus-mode="active"] ytd-secondary-column-renderer,
        body[data-focus-mode="active"] div#secondary,
        body[data-focus-mode="active"] yt-comments,
        body[data-focus-mode="active"] #comments,
        body[data-focus-mode="active"] yt-comment-thread-renderer,
        body[data-focus-mode="active"] ytd-comment-thread-renderer,
        body[data-focus-mode="active"] div[role="complementary"],
        body[data-focus-mode="active"] ytd-rich-grid-renderer {
            display: none !important;
        }
        
        /* Hide Shorts */
        body[data-focus-mode="active"] div[data-page-type="shorts"],
        body[data-focus-mode="active"] ytd-rich-item-renderer[is-in-shorts-feed],
        body[data-focus-mode="active"] yt-formatted-string[role="button"][aria-label*="Shorts"],
        body[data-focus-mode="active"] a[href*="/shorts/"] {
            display: none !important;
        }
        
        /* Hide autoplay preview and related videos */
        body[data-focus-mode="active"] .ytp-autoplay-preview,
        body[data-focus-mode="active"] ytd-endscreen-renderer,
        body[data-focus-mode="active"] yt-notification-action-renderer {
            display: none !important;
        }
        
        /* Expand primary video area to full width */
        body[data-focus-mode="active"] ytd-watch-flexy {
            --ytd-watch-two-column-margin-height: 0;
        }
        
        body[data-focus-mode="active"] #primary {
            width: 100% !important;
            max-width: 100% !important;
        }
        
        /* Make video player larger */
        body[data-focus-mode="active"] ytd-player {
            width: 100% !important;
        }
        
        /* Hide unnecessary top menu items */
        body[data-focus-mode="active"] #topbar-menu-button,
        body[data-focus-mode="active"] ytd-topbar-menu-button-renderer {
            visibility: hidden !important;
        }
        
        /* Superscript "NEW" badges and notifications */
        body[data-focus-mode="active"] .yt-spec-badge-shape-next,
        body[data-focus-mode="active"] ytd-badge-shape-watcher {
            display: none !important;
        }
        
        /* Ensure video player and main content always visible */
        body[data-focus-mode="active"] #movie_player,
        body[data-focus-mode="active"] #primary,
        body[data-focus-mode="active"] #content {
            display: block !important;
            visibility: visible !important;
        }
        
        /* Animation for notifications */
        @keyframes slideIn {
            from {
                transform: translateX(400px);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        
        @keyframes slideOut {
            from {
                transform: translateX(0);
                opacity: 1;
            }
            to {
                transform: translateX(400px);
                opacity: 0;
            }
        }
    `;
    document.head.appendChild(style);
    console.log('💅 Focus Mode CSS injected - Education content filter enabled');
}

function removeFocusModeStyles() {
    const style = document.getElementById('focus-mode-style');
    if (style) {
        style.remove();
        console.log('💅 Focus Mode CSS removed');
    }
}

// ==================== Keyword Blocking ====================

let keywordBlockingObserver = null;

/**
 * Filter content based on blocked keywords
 */
function filterContentByKeywords() {
    // Disconnect previous observer
    if (keywordBlockingObserver) {
        keywordBlockingObserver.disconnect();
        keywordBlockingObserver = null;
    }
    
    // If no keywords, stop blocking
    if (blockedKeywords.length === 0) {
        console.log('🔐 Keyword blocking disabled (no keywords)');
        unblockAllVideos();
        return;
    }

    // Do initial filter
    hideVideosByKeywords();
    
    // Monitor for new content
    keywordBlockingObserver = new MutationObserver(() => {
        clearTimeout(window.keywordBlockTimeout);
        window.keywordBlockTimeout = setTimeout(() => {
            hideVideosByKeywords();
        }, 300); // Slightly longer delay for performance
    });

    keywordBlockingObserver.observe(document.body, {
        childList: true,
        subtree: true
    });

    console.log('🔐 Keyword blocking ACTIVE - Blocking:', blockedKeywords);
}

/**
 * Hide videos containing blocked keywords
 */
function hideVideosByKeywords() {
    if (blockedKeywords.length === 0) return;

    let blockedCount = 0;
    
    // Target video containers specifically
    const videoContainers = document.querySelectorAll(
        'ytd-rich-item-renderer, ytd-video-renderer, yt-compact-video-item-renderer, ytd-compact-video-item-renderer'
    );
    
    videoContainers.forEach(container => {
        // Find the video title WITHIN this container only
        const titleElement = container.querySelector(
            '#video-title, [id*="video-title"], a.yt-simple-endpoint.style-scope.yt-formatted-string'
        );
        
        if (!titleElement) return; // Skip if no title found
        
        const title = titleElement.textContent.trim();
        if (!title) return;
        
        // Check if title contains any blocked keywords
        const isBlocked = blockedKeywords.some(keyword => {
            // Escape special regex characters
            const escapedKeyword = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(escapedKeyword, 'gi');
            return regex.test(title);
        });
        
        if (isBlocked) {
            // Hide only this specific video container
            if (container.style.display !== 'none') {
                container.setAttribute('data-booster-blocked', 'true');
                container.style.display = 'none';
                blockedCount++;
                console.log(`🚫 Blocked video: "${title.substring(0, 60)}"`);
            }
        } else {
            // Make sure unblocked videos are visible
            if (container.getAttribute('data-booster-blocked') === 'true') {
                container.removeAttribute('data-booster-blocked');
                container.style.display = '';
            }
        }
    });
    
    if (blockedCount > 0) {
        console.log(`🔐 Keyword blocking: ${blockedCount} video(s) hidden`);
    }
}

/**
 * Unblock all videos and reset keyword filtering
 */
function unblockAllVideos() {
    const blockedVideos = document.querySelectorAll('[data-booster-blocked="true"]');
    let unblockCount = 0;
    
    blockedVideos.forEach(video => {
        video.removeAttribute('data-booster-blocked');
        video.style.display = ''; // Reset to default
        unblockCount++;
    });
    
    if (unblockCount > 0) {
        console.log(`♻️ Unblocked ${unblockCount} video(s)`);
    }
}

// ==================== Notes Side Panel ====================

let notesPanel = null;
let currentNotes = [];
let notesPanelObserver = null;
let lastSavedNoteCount = 0;

/**
 * Initialize the notes side panel
 */
function initializeNotePanel() {
    // Only initialize on watch pages
    if (!window.location.pathname.includes('/watch')) return;

    createNotePanel();
    loadCurrentVideoNotes();
    
    console.log('📝 Notes panel initialized');
}

/**
 * Create and inject the notes side panel
 */
function createNotePanel() {
    // Remove existing panel if any
    const existing = document.getElementById('booster-notes-panel');
    if (existing) existing.remove();

    notesPanel = document.createElement('div');
    notesPanel.id = 'booster-notes-panel';
    notesPanel.innerHTML = `
        <div class="notes-header">
            <div class="notes-header-title">
                <span class="notes-icon">📝</span>
                <h3>Video Notes</h3>
            </div>
            <button id="notes-minimize" class="notes-btn" title="Minimize (M)">_</button>
            <button id="notes-close" class="notes-btn notes-close" title="Close (Esc)">×</button>
        </div>
        <div class="notes-input-area">
            <textarea 
                id="notes-input" 
                class="notes-textarea"
                placeholder="💡 Quick tip: Press Ctrl+Enter to save"
                rows="3"
            ></textarea>
            <div class="notes-input-footer">
                <button id="add-note-btn" class="add-note-btn">💾 Save Note</button>
                <span class="notes-hint">⏱️ Current time saved automatically</span>
            </div>
        </div>
        <div class="notes-stats">
            <span id="note-count-display">0 notes</span>
        </div>
        <div id="notes-list" class="notes-list"></div>
    `;

    injectNotePanelStyles();
    document.body.appendChild(notesPanel);

    // Event listeners for notes functionality
    const addNoteBtn = document.getElementById('add-note-btn');
    const closeBtn = document.getElementById('notes-close');
    const minimizeBtn = document.getElementById('notes-minimize');
    const notesInput = document.getElementById('notes-input');

    addNoteBtn?.addEventListener('click', addNote);
    closeBtn?.addEventListener('click', closeNotePanel);
    minimizeBtn?.addEventListener('click', toggleNotePanel);
    
    // Keyboard shortcuts
    notesInput?.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key === 'Enter') {
            e.preventDefault();
            addNote();
        }
    });

    // Focus input on creation
    setTimeout(() => notesInput?.focus(), 300);

    console.log('📝 Notes panel created');
}

/**
 * Inject comprehensive styles for the notes panel
 */
function injectNotePanelStyles() {
    if (document.getElementById('notes-panel-style')) return;

    const style = document.createElement('style');
    style.id = 'notes-panel-style';
    style.textContent = `
        /* ===== Notes Panel Container ===== */
        #booster-notes-panel {
            position: fixed;
            right: 16px;
            bottom: 16px;
            width: 320px;
            max-height: 500px;
            background: #ffffff;
            border: 1px solid #ddd;
            border-radius: 10px;
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.15);
            z-index: 9998;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
            font-size: 13px;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            animation: slideInPanel 0.3s ease-out;
        }

        @keyframes slideInPanel {
            from {
                opacity: 0;
                transform: translateX(20px) translateY(20px);
            }
            to {
                opacity: 1;
                transform: translateX(0) translateY(0);
            }
        }

        #booster-notes-panel.minimized {
            max-height: 40px;
        }

        #booster-notes-panel.minimized .notes-input-area,
        #booster-notes-panel.minimized .notes-stats,
        #booster-notes-panel.minimized .notes-list {
            display: none;
        }

        /* ===== Header ===== */
        .notes-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 12px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            border-radius: 9px 9px 0 0;
            flex-shrink: 0;
        }

        .notes-header-title {
            display: flex;
            align-items: center;
            gap: 8px;
            flex: 1;
        }

        .notes-icon {
            font-size: 16px;
        }

        .notes-header h3 {
            margin: 0;
            font-size: 14px;
            font-weight: 600;
        }

        .notes-btn {
            background: rgba(255, 255, 255, 0.2);
            border: none;
            color: white;
            padding: 4px 8px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 12px;
            font-weight: 600;
            transition: all 0.2s;
            margin-left: 4px;
        }

        .notes-btn:hover {
            background: rgba(255, 255, 255, 0.3);
            transform: scale(1.1);
        }

        .notes-close {
            font-size: 18px;
            padding: 2px 6px;
        }

        /* ===== Input Area ===== */
        .notes-input-area {
            padding: 10px;
            border-bottom: 1px solid #f0f0f0;
            display: flex;
            flex-direction: column;
            gap: 8px;
            flex-shrink: 0;
        }

        .notes-textarea {
            width: 100%;
            padding: 8px;
            border: 1px solid #ddd;
            border-radius: 6px;
            font-family: inherit;
            font-size: 12px;
            resize: vertical;
            min-height: 60px;
            max-height: 100px;
            box-sizing: border-box;
        }

        .notes-textarea:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
        }

        .notes-input-footer {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
        }

        .add-note-btn {
            flex: 1;
            padding: 8px 12px;
            background: #667eea;
            color: white;
            border: none;
            border-radius: 6px;
            cursor: pointer;
            font-weight: 600;
            font-size: 12px;
            transition: all 0.2s;
        }

        .add-note-btn:hover {
            background: #5568d3;
            transform: translateY(-2px);
            box-shadow: 0 2px 8px rgba(102, 126, 234, 0.3);
        }

        .add-note-btn:active {
            transform: translateY(0);
        }

        .notes-hint {
            font-size: 11px;
            color: #999;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        /* ===== Stats ===== */
        .notes-stats {
            padding: 8px 10px;
            background: #f9f9f9;
            border-bottom: 1px solid #f0f0f0;
            font-size: 11px;
            color: #666;
            text-align: center;
            flex-shrink: 0;
        }

        #note-count-display {
            font-weight: 600;
            color: #667eea;
        }

        /* ===== Notes List ===== */
        .notes-list {
            flex: 1;
            overflow-y: auto;
            overflow-x: hidden;
        }

        .notes-list::-webkit-scrollbar {
            width: 6px;
        }

        .notes-list::-webkit-scrollbar-track {
            background: transparent;
        }

        .notes-list::-webkit-scrollbar-thumb {
            background: #ddd;
            border-radius: 3px;
        }

        .notes-list::-webkit-scrollbar-thumb:hover {
            background: #ccc;
        }

        /* ===== Individual Note ===== */
        .note-item {
            padding: 10px;
            border-bottom: 1px solid #f5f5f5;
            cursor: pointer;
            transition: all 0.2s;
            position: relative;
            group: 'note';
        }

        .note-item:hover {
            background: #f0f4ff;
        }

        .note-item:active {
            background: #e8ecff;
        }

        .note-timestamp {
            font-weight: 600;
            color: #667eea;
            font-size: 12px;
            display: flex;
            align-items: center;
            gap: 6px;
            margin-bottom: 4px;
        }

        .note-timestamp::before {
            content: '⏱️';
        }

        .note-text {
            color: #333;
            word-break: break-word;
            font-size: 12px;
            line-height: 1.4;
            padding-right: 20px;
        }

        .note-delete {
            position: absolute;
            top: 10px;
            right: 10px;
            background: none;
            border: none;
            color: #ccc;
            cursor: pointer;
            font-size: 16px;
            font-weight: bold;
            padding: 0;
            width: 20px;
            height: 20px;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: all 0.2s;
            opacity: 0;
        }

        .note-item:hover .note-delete {
            opacity: 1;
        }

        .note-delete:hover {
            color: #ff6b6b;
            transform: scale(1.2);
        }

        /* ===== Empty State ===== */
        .notes-empty {
            padding: 20px;
            text-align: center;
            color: #999;
            font-style: italic;
        }

        /* ===== Responsive ===== */
        @media (max-width: 600px) {
            #booster-notes-panel {
                width: 280px;
                right: 8px;
                bottom: 8px;
                max-height: 60vh;
            }
        }
    `;
    document.head.appendChild(style);
    console.log('💅 Notes panel CSS injected');
}

/**
 * Add a new timestamped note
 */
async function addNote() {
    const input = document.getElementById('notes-input');
    const noteText = input?.value.trim();
    
    if (!noteText) {
        console.warn('Note is empty');
        return;
    }

    const videoId = getVideoId();
    if (!videoId) {
        console.error('Could not identify video');
        alert('⚠️ Could not identify current video');
        return;
    }

    const timestamp = getVideoTimestamp();
    const note = {
        id: Date.now(),
        text: noteText,
        timestamp: timestamp,
        createdAt: new Date().toISOString()
    };

    try {
        // Get existing notes
        const data = await chrome.storage.local.get('videoNotes');
        let videoNotes = data.videoNotes || {};
        
        if (!videoNotes[videoId]) {
            videoNotes[videoId] = [];
        }
        
        videoNotes[videoId].push(note);
        await chrome.storage.local.set({ videoNotes });

        // Clear input and update display
        input.value = '';
        input.focus();
        await loadCurrentVideoNotes();
        
        console.log('✅ Note saved at', formatTimestamp(timestamp));
    } catch (error) {
        console.error('Error saving note:', error);
    }
}

/**
 * Load notes for the current video
 */
async function loadCurrentVideoNotes() {
    const videoId = getVideoId();
    if (!videoId) {
        currentNotes = [];
        return;
    }

    try {
        const data = await chrome.storage.local.get('videoNotes');
        const videoNotes = data.videoNotes || {};
        currentNotes = (videoNotes[videoId] || []).sort((a, b) => a.timestamp - b.timestamp);
        
        renderNotesList();
        updateNoteCount();
    } catch (error) {
        console.error('Error loading notes:', error);
    }
}

/**
 * Render the notes list with better formatting
 */
function renderNotesList() {
    const notesList = document.getElementById('notes-list');
    if (!notesList) return;

    if (currentNotes.length === 0) {
        notesList.innerHTML = '<div class="notes-empty">No notes yet. Add one with Ctrl+Enter! 📝</div>';
        return;
    }

    notesList.innerHTML = currentNotes.map(note => `
        <div class="note-item" data-note-id="${note.id}" data-timestamp="${note.timestamp}" title="${note.text}">
            <div class="note-timestamp">${formatTimestamp(note.timestamp)}</div>
            <div class="note-text">${escapeHtml(note.text)}</div>
            <button class="note-delete" data-id="${note.id}" title="Delete note">×</button>
        </div>
    `).join('');

    // Event listeners for note items
    document.querySelectorAll('.note-item').forEach(item => {
        item.addEventListener('click', (e) => {
            if (!e.target.classList.contains('note-delete')) {
                const timestamp = parseInt(item.dataset.timestamp);
                seekToTimestamp(timestamp);
                
                // Visual feedback
                item.style.animation = 'none';
                setTimeout(() => {
                    item.style.animation = 'highlightNote 0.5s ease';
                }, 10);
            }
        });
    });

    // Delete button listeners
    document.querySelectorAll('.note-delete').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const noteId = parseInt(btn.dataset.id);
            await deleteNote(noteId);
        });
    });
}

/**
 * Update the note count display
 */
function updateNoteCount() {
    const countDisplay = document.getElementById('note-count-display');
    if (countDisplay) {
        const count = currentNotes.length;
        countDisplay.textContent = count === 0 
            ? '0 notes' 
            : count === 1 
                ? '1 note' 
                : `${count} notes`;
    }
}

/**
 * Delete a note by ID
 */
async function deleteNote(noteId) {
    const videoId = getVideoId();
    if (!videoId) return;

    try {
        const data = await chrome.storage.local.get('videoNotes');
        let videoNotes = data.videoNotes || {};
        
        if (videoNotes[videoId]) {
            videoNotes[videoId] = videoNotes[videoId].filter(n => n.id !== noteId);
            await chrome.storage.local.set({ videoNotes });
            await loadCurrentVideoNotes();
            console.log('🗑️ Note deleted');
        }
    } catch (error) {
        console.error('Error deleting note:', error);
    }
}

/**
 * Close the notes panel
 */
function closeNotePanel() {
    if (notesPanel) {
        notesPanel.style.animation = 'slideOutPanel 0.3s ease-out forwards';
        setTimeout(() => {
            notesPanel.remove();
            notesPanel = null;
        }, 300);
    }
}

/**
 * Toggle minimize/expand notes panel
 */
function toggleNotePanel() {
    if (notesPanel) {
        notesPanel.classList.toggle('minimized');
    }
}

/**
 * Escape HTML special characters
 */
function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
}

// ==================== Video Tracking Functions ====================

function getVideoId() {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get('v');
}

function getVideoTimestamp() {
    const video = document.querySelector('video');
    return video ? Math.floor(video.currentTime) : 0;
}

function seekToTimestamp(seconds) {
    const video = document.querySelector('video');
    if (video) {
        video.currentTime = seconds;
        video.play();
    }
}

function formatTimestamp(seconds) {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

// ==================== Watch Time Tracking ====================

let watchTimeSession = {
    videoId: null,
    startTime: null,
    totalPlayed: 0,
    isPlaying: false,
    lastTimestamp: 0
};

/**
 * Monitor video playback and track watch time
 */
function monitorVideoPlayback() {
    // Poll for video element as it may not be loaded immediately
    const checkForVideo = setInterval(() => {
        const video = document.querySelector('video');
        if (video) {
            clearInterval(checkForVideo);
            setupVideoListeners(video);
        }
    }, 1000);
    
    // Give up after 30 seconds
    setTimeout(() => clearInterval(checkForVideo), 30000);
}

/**
 * Setup event listeners on video element
 */
function setupVideoListeners(video) {
    const videoId = getVideoId();
    watchTimeSession.videoId = videoId;
    
    video.addEventListener('play', () => {
        if (!watchTimeSession.isPlaying) {
            watchTimeSession.isPlaying = true;
            watchTimeSession.startTime = Date.now();
            watchTimeSession.lastTimestamp = video.currentTime;
            console.log('▶️ Video playing');
        }
    });

    video.addEventListener('pause', () => {
        if (watchTimeSession.isPlaying) {
            watchTimeSession.isPlaying = false;
            recordWatchTime(video);
            console.log('⏸️ Video paused');
        }
    });
    
    video.addEventListener('ended', () => {
        if (watchTimeSession.isPlaying) {
            watchTimeSession.isPlaying = false;
            recordWatchTime(video, true);
            console.log('✅ Video ended');
        }
    });
    
    video.addEventListener('seeking', () => {
        if (watchTimeSession.isPlaying) {
            // Record time before seek
            recordWatchTime(video);
            // Reset for new position
            watchTimeSession.startTime = Date.now();
            watchTimeSession.lastTimestamp = video.currentTime;
        }
    });
    
    // Monitor for scrubbing (user dragging progress bar)
    const progressBar = document.querySelector('.ytp-progress-bar');
    if (progressBar) {
        progressBar.addEventListener('mousedown', () => {
            if (watchTimeSession.isPlaying) {
                recordWatchTime(video);
            }
        });
        
        progressBar.addEventListener('mouseup', () => {
            if (video.paused === false) {
                watchTimeSession.startTime = Date.now();
                watchTimeSession.lastTimestamp = video.currentTime;
            }
        });
    }
    
    console.log('📹 Video listeners set up for watch time tracking');
}

/**
 * Record watch time when video is paused or session ends
 */
async function recordWatchTime(video, isVideoEnded = false) {
    if (!tabActive || !watchTimeSession.startTime) return;
    
    try {
        const elapsedSeconds = Math.floor((Date.now() - watchTimeSession.startTime) / 1000);
        
        // Only record if at least 5 seconds elapsed
        if (elapsedSeconds < 5 && !isVideoEnded) return;
        
        // Get today's date in YYYY-MM-DD format
        const today = new Date().toISOString().split('T')[0];
        
        // Get existing watch time
        const data = await chrome.storage.local.get('dailyWatchTime');
        let dailyWatchTime = data.dailyWatchTime || {};
        
        // Add to today's total (convert seconds to minutes)
        const minutesWatched = Math.floor(elapsedSeconds / 60);
        if (minutesWatched > 0) {
            dailyWatchTime[today] = (dailyWatchTime[today] || 0) + minutesWatched;
            await chrome.storage.local.set({ dailyWatchTime });
            
            console.log(`⏱️ Recorded ${minutesWatched} minute(s) for ${today}`);
        }
    } catch (error) {
        console.error('Error recording watch time:', error);
    }
}

/**
 * Handle tab visibility changes
 */
function monitorTabVisibility() {
    document.addEventListener('visibilitychange', () => {
        tabActive = !document.hidden;
        
        if (document.hidden && watchTimeSession.isPlaying) {
            const video = document.querySelector('video');
            if (video) {
                recordWatchTime(video);
            }
            console.log('👁️ Tab hidden, watch time recorded');
        } else if (!document.hidden) {
            watchTimeSession.startTime = Date.now();
            console.log('👁️ Tab visible again');
        }
    });
    
    // Track when window loses focus
    window.addEventListener('blur', () => {
        if (watchTimeSession.isPlaying) {
            const video = document.querySelector('video');
            if (video) {
                recordWatchTime(video);
                console.log('❌ Window lost focus, watch time recorded');
            }
        }
    });
    
    window.addEventListener('focus', () => {
        watchTimeSession.startTime = Date.now();
    });
}

// ==================== Setup ====================

function setupEventListeners() {
    // Monitor for page changes (YouTube SPA navigation)
    window.addEventListener('yt-navigate-finish', () => {
        console.log('📹 Video changed, reloading notes...');
        
        // Reinitialize notes for new video if on watch page
        if (window.location.pathname.includes('/watch')) {
            loadCurrentVideoNotes();
        } else {
            closeNotePanel();
        }
    });

    // Handle popstate (back/forward buttons)
    window.addEventListener('popstate', () => {
        if (window.location.pathname.includes('/watch')) {
            loadCurrentVideoNotes();
        }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        // Alt+N to focus notes input
        if (e.altKey && e.key === 'n' && notesPanel) {
            const input = document.getElementById('notes-input');
            input?.focus();
            e.preventDefault();
        }
        
        // Escape to close notes panel
        if (e.key === 'Escape' && notesPanel) {
            closeNotePanel();
        }
    });

    console.log('✅ Event listeners set up');
}
