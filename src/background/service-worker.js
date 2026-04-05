/**
 * Service Worker for YouTube Productivity Booster
 * Manages Pomodoro timer, notifications, and background state
 */

// ==================== Timer Constants ====================
const FOCUS_TIME = 25 * 60; // 25 minutes in seconds
const BREAK_TIME = 5 * 60;  // 5 minutes in seconds

// ==================== State Management ====================
let pomodoroState = {
    status: 'stopped',      // 'running', 'paused', 'stopped'
    mode: 'focus',          // 'focus', 'break'
    timeRemaining: FOCUS_TIME,
    timerInterval: null,
    sessionCount: 0,
    pausedTime: 0           // Track pause time for resume calculation
};

/**
 * Initialize state from storage on service worker startup
 */
async function initializeState() {
    const data = await chrome.storage.local.get([
        'pomodoroStatus',
        'pomodoroMode',
        'timeRemaining',
        'sessionCount',
        'pomodoroStartTime'
    ]);

    pomodoroState.status = data.pomodoroStatus || 'stopped';
    pomodoroState.mode = data.pomodoroMode || 'focus';
    pomodoroState.timeRemaining = data.timeRemaining || FOCUS_TIME;
    pomodoroState.sessionCount = data.sessionCount || 0;

    // Calculate elapsed time if timer was running
    if (pomodoroState.status === 'running' && data.pomodoroStartTime) {
        const elapsed = Math.floor((Date.now() - data.pomodoroStartTime) / 1000);
        pomodoroState.timeRemaining = Math.max(0, pomodoroState.timeRemaining - elapsed);
        
        if (pomodoroState.timeRemaining <= 0) {
            await handleTimerComplete();
        } else {
            startTimer();
        }
    }
}

// Initialize on startup
initializeState();

// ==================== Message Handlers ====================

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    (async () => {
        try {
            switch (request.action) {
                case 'startPomodoro':
                    await handleStartPomodoro();
                    break;
                case 'pausePomodoro':
                    await handlePausePomodoro();
                    break;
                case 'stopPomodoro':
                    await handleStopPomodoro();
                    break;
                case 'getTimerStatus':
                    sendResponse({
                        status: pomodoroState.status,
                        timeRemaining: pomodoroState.timeRemaining,
                        mode: pomodoroState.mode
                    });
                    return;
                default:
                    console.warn('Unknown action:', request.action);
            }
            sendResponse({ success: true });
        } catch (error) {
            console.error('Error handling message:', error);
            sendResponse({ success: false, error: error.message });
        }
    })();

    return true; // Indicate we're handling this asynchronously
});

// ==================== Pomodoro Timer Functions ====================

/**
 * Start the Pomodoro timer
 */
async function handleStartPomodoro() {
    if (pomodoroState.status === 'running') return;

    pomodoroState.status = 'running';
    const startTime = Date.now();
    
    await chrome.storage.local.set({
        pomodoroStatus: 'running',
        pomodoroMode: pomodoroState.mode,
        timeRemaining: pomodoroState.timeRemaining,
        pomodoroStartTime: startTime
    });

    startTimer();

    // Show notification that session started
    chrome.notifications.create('pomodoro-start', {
        type: 'basic',
        iconUrl: 'assets/icon-128.png',
        title: '⏱️ ' + (pomodoroState.mode === 'focus' ? 'Focus Session Started' : 'Break Time!'),
        message: pomodoroState.mode === 'focus' 
            ? 'Stay focused for 25 minutes. Distractions are hidden.'
            : 'Take a 5-minute break. Enjoy!',
        priority: 2
    });

    // Notify popup
    notifyPopup();

    // Notify content scripts to activate focus mode if enabled
    const data = await chrome.storage.local.get('focusModeEnabled');
    if (data.focusModeEnabled && pomodoroState.mode === 'focus') {
        broadcastToContentScripts({
            action: 'activateFocusMode'
        });
    }
}

/**
 * Pause the Pomodoro timer
 */
async function handlePausePomodoro() {
    if (pomodoroState.status !== 'running') return;

    pomodoroState.status = 'paused';
    pomodoroState.pausedTime = pomodoroState.timeRemaining;
    clearInterval(pomodoroState.timerInterval);

    await chrome.storage.local.set({
        pomodoroStatus: 'paused',
        timeRemaining: pomodoroState.timeRemaining
    });

    // Show pause notification
    chrome.notifications.create('pomodoro-pause', {
        type: 'basic',
        iconUrl: 'assets/icon-128.png',
        title: '⏸️ Timer Paused',
        message: `${Math.floor(pomodoroState.timeRemaining / 60)}:${(pomodoroState.timeRemaining % 60).toString().padStart(2, '0')} remaining`,
        priority: 1
    });

    notifyPopup();
}

/**
 * Stop the Pomodoro timer and reset
 */
async function handleStopPomodoro() {
    clearInterval(pomodoroState.timerInterval);
    
    pomodoroState.status = 'stopped';
    pomodoroState.timeRemaining = pomodoroState.mode === 'focus' ? FOCUS_TIME : BREAK_TIME;

    await chrome.storage.local.set({
        pomodoroStatus: 'stopped',
        timeRemaining: pomodoroState.timeRemaining,
        pomodoroStartTime: null
    });

    // Show stop notification
    chrome.notifications.create('pomodoro-stop', {
        type: 'basic',
        iconUrl: 'assets/icon-128.png',
        title: '⏹️ Timer Stopped',
        message: `${pomodoroState.mode.charAt(0).toUpperCase() + pomodoroState.mode.slice(1)} session cancelled`,
        priority: 1
    });

    // Deactivate focus mode
    broadcastToContentScripts({
        action: 'deactivateFocusMode'
    });

    notifyPopup();
}

/**
 * Start the internal timer interval
 */
function startTimer() {
    if (pomodoroState.timerInterval) clearInterval(pomodoroState.timerInterval);

    pomodoroState.timerInterval = setInterval(async () => {
        pomodoroState.timeRemaining--;

        await chrome.storage.local.set({
            timeRemaining: pomodoroState.timeRemaining
        });

        // Check if timer reached zero
        if (pomodoroState.timeRemaining <= 0) {
            await handleTimerComplete();
        }

        notifyPopup();
    }, 1000);
}

/**
 * Handle timer completion (switch modes or stop)
 */
async function handleTimerComplete() {
    clearInterval(pomodoroState.timerInterval);

    // Play notification sound using Web Audio API
    if (pomodoroState.mode === 'focus') {
        // Focus session complete
        chrome.notifications.create('pomodoro-complete', {
            type: 'basic',
            iconUrl: 'assets/icon-128.png',
            title: '✅ Focus Session Complete!',
            message: 'Great work! Ready for a 5-minute break?',
            priority: 2,
            buttons: [
                { title: 'Take Break' },
                { title: 'Skip Break' }
            ]
        });

        pomodoroState.mode = 'break';
        pomodoroState.timeRemaining = BREAK_TIME;
        pomodoroState.sessionCount++;

        // Deactivate focus mode (user is now on break)
        broadcastToContentScripts({
            action: 'deactivateFocusMode'
        });
    } else {
        // Break complete
        chrome.notifications.create('pomodoro-break-complete', {
            type: 'basic',
            iconUrl: 'assets/icon-128.png',
            title: '⏱️ Break Over!',
            message: `Sessions completed: ${pomodoroState.sessionCount}. Ready for another focus session?`,
            priority: 2,
            buttons: [
                { title: 'Start Focus' },
                { title: 'Rest More' }
            ]
        });

        pomodoroState.mode = 'focus';
        pomodoroState.timeRemaining = FOCUS_TIME;
    }

    pomodoroState.status = 'paused'; // Pause for user to confirm next action
    
    await chrome.storage.local.set({
        pomodoroMode: pomodoroState.mode,
        timeRemaining: pomodoroState.timeRemaining,
        sessionCount: pomodoroState.sessionCount,
        pomodoroStatus: 'paused'
    });

    notifyPopup();
}

// ==================== Utility Functions ====================

/**
 * Notify popup of state changes
 */
function notifyPopup() {
    chrome.runtime.sendMessage({
        action: 'timerUpdate',
        status: pomodoroState.status,
        timeRemaining: pomodoroState.timeRemaining,
        mode: pomodoroState.mode
    }).catch(() => {
        // Popup might not be open, ignore error
    });
}

/**
 * Broadcast message to all content scripts on YouTube
 */
async function broadcastToContentScripts(message) {
    const tabs = await chrome.tabs.query({
        url: ['https://www.youtube.com/*', 'https://youtu.be/*']
    });

    tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, message).catch(() => {
            // Tab might not have content script loaded yet
        });
    });
}

// ==================== Cleanup ====================

/**
 * Handle notification clicks
 */
chrome.notifications.onButtonClicked.addListener((notificationId, buttonIndex) => {
    (async () => {
        if (notificationId === 'pomodoro-complete') {
            if (buttonIndex === 0) {
                // Take break
                pomodoroState.status = 'running';
                await chrome.storage.local.set({ pomodoroStatus: 'running' });
                startTimer();
                chrome.notifications.clear('pomodoro-complete');
            } else {
                // Skip break - go straight to focus
                pomodoroState.mode = 'focus';
                pomodoroState.timeRemaining = FOCUS_TIME;
                pomodoroState.status = 'running';
                await chrome.storage.local.set({
                    pomodoroMode: 'focus',
                    timeRemaining: FOCUS_TIME,
                    pomodoroStatus: 'running'
                });
                startTimer();
                chrome.notifications.clear('pomodoro-complete');
                const data = await chrome.storage.local.get('focusModeEnabled');
                if (data.focusModeEnabled) {
                    broadcastToContentScripts({ action: 'activateFocusMode' });
                }
            }
        } else if (notificationId === 'pomodoro-break-complete') {
            if (buttonIndex === 0) {
                // Start focus
                pomodoroState.status = 'running';
                await chrome.storage.local.set({ pomodoroStatus: 'running' });
                startTimer();
                chrome.notifications.clear('pomodoro-break-complete');
                const data = await chrome.storage.local.get('focusModeEnabled');
                if (data.focusModeEnabled) {
                    broadcastToContentScripts({ action: 'activateFocusMode' });
                }
            } else {
                // Rest more
                chrome.notifications.clear('pomodoro-break-complete');
            }
        }
        notifyPopup();
    })();
});

/**
 * Save state before service worker goes to sleep
 */
self.addEventListener('beforeunload', async () => {
    clearInterval(pomodoroState.timerInterval);
    await chrome.storage.local.set({
        pomodoroStatus: pomodoroState.status,
        pomodoroMode: pomodoroState.mode,
        timeRemaining: pomodoroState.timeRemaining,
        sessionCount: pomodoroState.sessionCount
    });
});
