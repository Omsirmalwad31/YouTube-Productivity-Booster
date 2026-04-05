/**
 * Popup Script for YouTube Productivity Booster
 * Handles popup UI interactions, timer display updates, and settings management
 */

// ==================== DOM Elements ====================
const timerDisplay = document.getElementById('timerDisplay');
const timerMode = document.getElementById('timerMode');
const startBtn = document.getElementById('startBtn');
const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');
const focusModeToggle = document.getElementById('focusModeToggle');
const keywordInput = document.getElementById('keywordInput');
const addKeywordBtn = document.getElementById('addKeywordBtn');
const keywordList = document.getElementById('keywordList');
const aiSummaryToggle = document.getElementById('aiSummaryToggle');
const analyticsChart = document.getElementById('analyticsChart');
const totalWatchTime = document.getElementById('totalWatchTime');
const exportNotesBtn = document.getElementById('exportNotesBtn');
const clearDataBtn = document.getElementById('clearDataBtn');

// Timer state
let timerUpdateInterval = null;

// ==================== Initialization ====================
document.addEventListener('DOMContentLoaded', async () => {
    await loadSettings();
    await updateTimerDisplay();
    renderKeywordList();
    drawAnalyticsChart();
    updateWatchTimeDisplay();
});

// ==================== Pomodoro Timer Functions ====================

/**
 * Update timer display from service worker state
 */
async function updateTimerDisplay() {
    try {
        const data = await chrome.storage.local.get([
            'pomodoroStatus',
            'timeRemaining',
            'pomodoroMode',
            'sessionCount',
            'pomodoroStartTime'
        ]);
        
        let status = data.pomodoroStatus || 'stopped';
        let timeRemaining = data.timeRemaining || 1500; // 25 minutes in seconds
        const mode = data.pomodoroMode || 'focus';
        const sessionCount = data.sessionCount || 0;
        const startTime = data.pomodoroStartTime;

        // If timer is running, calculate elapsed time since start
        if (status === 'running' && startTime) {
            const elapsed = Math.floor((Date.now() - startTime) / 1000);
            timeRemaining = Math.max(0, (data.timeRemaining || 1500) - elapsed);
        }

        // Format and display time
        const minutes = Math.floor(timeRemaining / 60);
        const seconds = timeRemaining % 60;
        
        timerDisplay.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        timerMode.textContent = mode.charAt(0).toUpperCase() + mode.slice(1);
        
        // Add session info
        const sessionInfo = document.querySelector('.session-info');
        if (sessionInfo) {
            sessionInfo.textContent = `Sessions: ${sessionCount}`;
        }

        // Update button states based on timer status
        startBtn.disabled = status === 'running';
        pauseBtn.disabled = status !== 'running';
        stopBtn.disabled = status === 'stopped';

        // Add visual feedback for timer status
        timerDisplay.classList.remove('running', 'paused', 'stopped');
        timerDisplay.classList.add(status);

    } catch (error) {
        console.error('Error updating timer display:', error);
    }

    // Continue updating every second if timer is running
    if (timerUpdateInterval) clearTimeout(timerUpdateInterval);
    timerUpdateInterval = setTimeout(updateTimerDisplay, 1000);
}

/**
 * Start the Pomodoro timer
 */
startBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ action: 'startPomodoro' });
    await updateTimerDisplay();
});

/**
 * Pause the Pomodoro timer
 */
pauseBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ action: 'pausePomodoro' });
    await updateTimerDisplay();
});

/**
 * Stop the Pomodoro timer and reset
 */
stopBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ action: 'stopPomodoro' });
    await updateTimerDisplay();
});

// ==================== Focus Mode ====================

focusModeToggle.addEventListener('change', async () => {
    const enabled = focusModeToggle.checked;
    await chrome.storage.local.set({ focusModeEnabled: enabled });
    
    // Get current Pomodoro state
    const data = await chrome.storage.local.get(['pomodoroStatus', 'pomodoroMode']);
    const isRunning = data.pomodoroStatus === 'running';
    const isFocusMode = data.pomodoroMode === 'focus';
    
    // Only activate if timer is running AND in focus mode
    const shouldActivate = enabled && isRunning && isFocusMode;
    
    // Notify content scripts
    const tabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://youtu.be/*'] });
    tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, {
            action: shouldActivate ? 'activateFocusMode' : 'deactivateFocusMode'
        }).catch(() => {}); // Ignore errors for inactive tabs
    });
    
    // Show feedback
    const status = enabled ? '✓ Focus Mode will be active during focus sessions' : '✗ Focus Mode disabled';
    console.log('Focus Mode:', status);
});

// ==================== Keyword Blocking ====================

addKeywordBtn.addEventListener('click', async () => {
    const keyword = keywordInput.value.trim();
    if (!keyword) return;

    const data = await chrome.storage.local.get('blockedKeywords');
    const keywords = data.blockedKeywords || [];
    
    if (!keywords.includes(keyword)) {
        keywords.push(keyword);
        await chrome.storage.local.set({ blockedKeywords: keywords });
        keywordInput.value = '';
        renderKeywordList();

        // Notify content scripts
        const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
        tabs.forEach(tab => {
            chrome.tabs.sendMessage(tab.id, {
                action: 'updateBlockedKeywords',
                keywords: keywords
            }).catch(() => {});
        });
    }
});

/**
 * Render the list of blocked keywords
 */
async function renderKeywordList() {
    const data = await chrome.storage.local.get('blockedKeywords');
    const keywords = data.blockedKeywords || [];
    
    keywordList.innerHTML = keywords.map((keyword, index) => `
        <span class="keyword-badge">
            ${keyword}
            <button class="keyword-remove" data-index="${index}">×</button>
        </span>
    `).join('');

    document.querySelectorAll('.keyword-remove').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const index = parseInt(e.target.dataset.index);
            const data = await chrome.storage.local.get('blockedKeywords');
            let keywords = data.blockedKeywords || [];
            keywords.splice(index, 1);
            await chrome.storage.local.set({ blockedKeywords: keywords });
            renderKeywordList();

            // Notify content scripts
            const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
            tabs.forEach(tab => {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'updateBlockedKeywords',
                    keywords: keywords
                }).catch(() => {});
            });
        });
    });
}

// ==================== AI Summary Toggle ====================

/**
 * Generate AI summary from video notes
 */
async function generateAISummary() {
    const data = await chrome.storage.local.get('videoNotes');
    const videoNotes = data.videoNotes || {};
    
    if (Object.keys(videoNotes).length === 0) {
        alert('No notes available to summarize. Start by taking notes while watching videos.');
        return null;
    }

    // Extract all notes
    const allNotes = [];
    for (const [videoId, notes] of Object.entries(videoNotes)) {
        for (const note of notes) {
            allNotes.push({
                videoId,
                text: note.text,
                timestamp: note.timestamp
            });
        }
    }

    if (allNotes.length === 0) {
        alert('No notes found to summarize.');
        return null;
    }

    // Extract key phrases and concepts
    const keyPhrases = extractKeyPhrases(allNotes.map(n => n.text));
    
    // Calculate note frequency and importance
    const importantNotes = allNotes
        .map(note => ({
            ...note,
            importance: calculateImportance(note.text, keyPhrases)
        }))
        .sort((a, b) => b.importance - a.importance)
        .slice(0, Math.ceil(allNotes.length * 0.3)); // Top 30%
    
    // Generate summary text
    const summary = generateSummaryText(importantNotes, allNotes.length);
    
    console.log('🤖 AI Summary generated from', allNotes.length, 'notes');
    return {
        summary,
        noteCount: allNotes.length,
        videoCount: Object.keys(videoNotes).length,
        keyPhrases: keyPhrases.slice(0, 5) // Top 5 phrases
    };
}

/**
 * Extract key phrases from notes
 */
function extractKeyPhrases(texts) {
    const words = texts
        .join(' ')
        .toLowerCase()
        .replace(/[^\w\s]/g, '')
        .split(/\s+/)
        .filter(word => word.length > 4); // Words longer than 4 chars
    
    // Count frequency
    const frequency = {};
    words.forEach(word => {
        frequency[word] = (frequency[word] || 0) + 1;
    });
    
    // Return top phrases
    return Object.entries(frequency)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([word]) => word);
}

/**
 * Calculate note importance score
 */
function calculateImportance(noteText, keyPhrases) {
    let score = 0;
    const lowerText = noteText.toLowerCase();
    
    // Bonus for key phrases
    keyPhrases.forEach(phrase => {
        if (lowerText.includes(phrase)) {
            score += 2;
        }
    });
    
    // Bonus for length (more detailed notes)
    score += noteText.split(/\s+/).length * 0.1;
    
    // Bonus for exclamation marks (emphasis)
    score += (noteText.match(/!/g) || []).length * 1.5;
    
    return score;
}

/**
 * Generate summary text from important notes
 */
function generateSummaryText(importantNotes, totalNotes) {
    const summary = {
        overview: `Generated AI summary from ${totalNotes} notes across ${Object.keys(importantNotes).length} videos.`,
        keyPoints: importantNotes.slice(0, 5).map(note => `• ${note.text}`).join('\n'),
        stats: `Top insights: ${importantNotes.length} important points identified.`
    };
    
    return summary;
}

/**
 * Display AI summary in popup
 */
async function displayAISummary() {
    const summaryResult = await generateAISummary();
    
    if (!summaryResult) return;
    
    // Create summary display modal
    const modal = document.createElement('div');
    modal.id = 'aiSummaryModal';
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0,0,0,0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
    `;
    
    const container = document.createElement('div');
    container.style.cssText = `
        background: white;
        border-radius: 8px;
        padding: 20px;
        max-width: 500px;
        max-height: 80vh;
        overflow-y: auto;
        box-shadow: 0 10px 40px rgba(0,0,0,0.3);
    `;
    
    const title = document.createElement('h2');
    title.textContent = '🤖 AI Summary';
    title.style.cssText = 'margin: 0 0 15px 0; color: #333; font-size: 18px;';
    
    const overview = document.createElement('p');
    overview.textContent = summaryResult.summary.overview;
    overview.style.cssText = 'color: #666; margin: 0 0 15px 0; font-size: 12px;';
    
    const keyPointsTitle = document.createElement('h3');
    keyPointsTitle.textContent = 'Key Points:';
    keyPointsTitle.style.cssText = 'color: #333; margin: 15px 0 10px 0; font-size: 14px;';
    
    const keyPoints = document.createElement('pre');
    keyPoints.textContent = summaryResult.summary.keyPoints;
    keyPoints.style.cssText = `
        background: #f5f5f5;
        padding: 10px;
        border-radius: 4px;
        font-size: 11px;
        white-space: pre-wrap;
        word-wrap: break-word;
        margin: 0 0 15px 0;
        color: #333;
    `;
    
    const keyPhrasesTitle = document.createElement('h3');
    keyPhrasesTitle.textContent = 'Top Phrases:';
    keyPhrasesTitle.style.cssText = 'color: #333; margin: 15px 0 10px 0; font-size: 14px;';
    
    const keyPhrasesContainer = document.createElement('div');
    keyPhrasesContainer.style.cssText = 'margin-bottom: 15px;';
    summaryResult.keyPhrases.forEach(phrase => {
        const badge = document.createElement('span');
        badge.textContent = phrase;
        badge.style.cssText = `
            display: inline-block;
            background: #4CAF50;
            color: white;
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 11px;
            margin-right: 5px;
            margin-bottom: 5px;
        `;
        keyPhrasesContainer.appendChild(badge);
    });
    
    const stats = document.createElement('p');
    stats.textContent = summaryResult.summary.stats;
    stats.style.cssText = 'color: #666; margin: 15px 0 0 0; font-size: 12px; border-top: 1px solid #eee; padding-top: 15px;';
    
    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Close';
    closeBtn.style.cssText = `
        width: 100%;
        padding: 10px;
        margin-top: 15px;
        background: #2196F3;
        color: white;
        border: none;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
    `;
    
    closeBtn.onclick = () => modal.remove();
    
    container.appendChild(title);
    container.appendChild(overview);
    container.appendChild(keyPointsTitle);
    container.appendChild(keyPoints);
    container.appendChild(keyPhrasesTitle);
    container.appendChild(keyPhrasesContainer);
    container.appendChild(stats);
    container.appendChild(closeBtn);
    
    modal.appendChild(container);
    document.body.appendChild(modal);
    
    console.log('📊 AI Summary modal displayed');
}

aiSummaryToggle.addEventListener('change', async () => {
    const enabled = aiSummaryToggle.checked;
    await chrome.storage.local.set({ aiSummaryEnabled: enabled });
    
    if (enabled) {
        // Show notification about AI summary
        chrome.tabs.query({url: 'https://www.youtube.com/*'}, tabs => {
            tabs.forEach(tab => {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'showNotification',
                    message: '🤖 AI Summary enabled! Your notes will be intelligently summarized.',
                    type: 'info'
                }).catch(() => {}); // Ignore if content script not ready
            });
        });
    }
});

// Add AI Summary button handler (if button exists in HTML)
const aiSummaryBtn = document.getElementById('aiSummaryBtn');
if (aiSummaryBtn) {
    aiSummaryBtn.addEventListener('click', displayAISummary);
}

// ==================== Analytics Chart ====================

/**
 * Draw a 7-day bar chart using HTML Canvas
 */
async function drawAnalyticsChart() {
    const ctx = analyticsChart.getContext('2d');
    const data = await chrome.storage.local.get('dailyWatchTime');
    const watchTime = data.dailyWatchTime || {};

    // Get last 7 days
    const today = new Date();
    const chartData = [];
    const labels = [];

    for (let i = 6; i >= 0; i--) {
        const date = new Date(today);
        date.setDate(date.getDate() - i);
        const dateStr = date.toISOString().split('T')[0];
        const minutes = watchTime[dateStr] || 0;
        
        chartData.push(minutes);
        labels.push(date.toLocaleDateString('en-US', { weekday: 'short' }));
    }

    // Canvas dimensions
    const width = analyticsChart.width;
    const height = analyticsChart.height;
    const padding = {top: 30, right: 20, bottom: 50, left: 40};
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    // Clear canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Draw title
    ctx.fillStyle = '#333';
    ctx.font = 'bold 13px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('7-Day Watch Time Analytics', 10, 20);

    // Draw grid lines and Y-axis labels
    const maxValue = Math.max(...chartData, 60);
    const gridLines = 5;
    ctx.strokeStyle = '#e0e0e0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#999';
    ctx.font = '9px Arial';
    ctx.textAlign = 'right';

    for (let i = 0; i <= gridLines; i++) {
        const ratio = i / gridLines;
        const y = padding.top + (chartHeight * (1 - ratio));
        const value = Math.floor(maxValue * ratio);

        // Grid line
        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(padding.left + chartWidth, y);
        ctx.stroke();

        // Y-axis label
        ctx.fillText(value + 'm', padding.left - 8, y + 3);
    }

    // Draw Y-axis
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top);
    ctx.lineTo(padding.left, padding.top + chartHeight);
    ctx.stroke();

    // Draw X-axis
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top + chartHeight);
    ctx.lineTo(padding.left + chartWidth, padding.top + chartHeight);
    ctx.stroke();

    // Draw bars with gradient and value labels
    const barWidth = chartWidth / 7;
    chartData.forEach((minutes, index) => {
        const barHeight = (minutes / maxValue) * chartHeight;
        const x = padding.left + index * barWidth + 5;
        const y = padding.top + chartHeight - barHeight;

        // Draw bar with gradient
        const gradient = ctx.createLinearGradient(x, y, x, padding.top + chartHeight);
        if (minutes > 0) {
            gradient.addColorStop(0, '#66BB6A');
            gradient.addColorStop(1, '#43A047');
        } else {
            gradient.addColorStop(0, '#e8e8e8');
            gradient.addColorStop(1, '#d0d0d0');
        }
        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, barWidth - 10, barHeight);

        // Draw border
        ctx.strokeStyle = minutes > 0 ? '#2E7D32' : '#999';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, barWidth - 10, barHeight);

        // Draw value label on top of bar
        if (minutes > 0) {
            ctx.fillStyle = '#333';
            ctx.font = 'bold 9px Arial';
            ctx.textAlign = 'center';
            ctx.fillText(minutes + 'm', x + (barWidth - 10) / 2, y - 5);
        }

        // Draw day label
        ctx.fillStyle = '#666';
        ctx.font = '10px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(labels[index], x + (barWidth - 10) / 2, padding.top + chartHeight + 15);
    });

    // Draw legend
    ctx.font = '10px Arial';
    ctx.textAlign = 'left';
    const legendX = padding.left + 10;
    const legendY = height - 15;

    // Active bar color
    const gradient = ctx.createLinearGradient(legendX, legendY - 5, legendX, legendY + 5);
    gradient.addColorStop(0, '#66BB6A');
    gradient.addColorStop(1, '#43A047');
    ctx.fillStyle = gradient;
    ctx.fillRect(legendX, legendY - 5, 10, 10);
    ctx.fillStyle = '#333';
    ctx.fillText('Watch Time', legendX + 15, legendY + 3);

    // Calculate and display average
    const totalMinutes = chartData.reduce((a, b) => a + b, 0);
    const avgMinutes = Math.round(totalMinutes / 7);
    ctx.fillStyle = '#666';
    ctx.textAlign = 'right';
    ctx.fillText(`Avg: ${avgMinutes}m/day | Total: ${totalMinutes}m`, width - 10, legendY + 3);

    console.log('📊 Analytics chart rendered with 7-day data');
}

/**
 * Update daily watch time display
 */
async function updateWatchTimeDisplay() {
    const today = new Date().toISOString().split('T')[0];
    const data = await chrome.storage.local.get('dailyWatchTime');
    const watchTime = data.dailyWatchTime || {};
    const todayMinutes = watchTime[today] || 0;
    
    const hours = Math.floor(todayMinutes / 60);
    const minutes = todayMinutes % 60;
    totalWatchTime.textContent = `Total today: ${hours}h ${minutes}m`;
}

// ==================== Settings ====================

/**
 * Load saved settings
 */
async function loadSettings() {
    const data = await chrome.storage.local.get([
        'focusModeEnabled',
        'aiSummaryEnabled'
    ]);
    
    focusModeToggle.checked = data.focusModeEnabled || false;
    aiSummaryToggle.checked = data.aiSummaryEnabled || false;
}

/**
 * Export notes to PDF
 */
exportNotesBtn.addEventListener('click', async () => {
    try {
        // Get all notes from storage
        const data = await chrome.storage.local.get('videoNotes');
        const videoNotes = data.videoNotes || {};
        
        if (Object.keys(videoNotes).length === 0) {
            alert('⚠️ No notes to export! Start taking notes on YouTube videos first.');
            return;
        }
        
        // Create a comprehensive PDF with all notes organized by video
        const pdf = generateComprehensivePDF(videoNotes);
        
        // Generate filename with date
        const today = new Date();
        const dateStr = today.toISOString().split('T')[0];
        const filename = `video-notes-${dateStr}.txt`;
        
        // Download as text file (plain text fallback for better compatibility)
        downloadNotesAsText(videoNotes, filename);
        
        alert('✅ Notes exported! Check your Downloads folder.');
    } catch (error) {
        console.error('Error exporting notes:', error);
        alert('❌ Error exporting notes. Check console for details.');
    }
});

/**
 * Generate comprehensive PDF structure from all notes
 */
function generateComprehensivePDF(videoNotes) {
    let content = '╔════════════════════════════════════════╗\n';
    content += '║   VIDEO NOTES EXPORT                   ║\n';
    content += '║   YouTube Productivity Booster v1.0     ║\n';
    content += '╚════════════════════════════════════════╝\n\n';
    
    content += `Export Date: ${new Date().toLocaleString()}\n`;
    content += `Total Videos: ${Object.keys(videoNotes).length}\n`;
    content += `Total Notes: ${Object.values(videoNotes).reduce((sum, notes) => sum + notes.length, 0)}\n\n`;
    content += '═'.repeat(50) + '\n\n';
    
    // Group notes by video
    Object.entries(videoNotes).forEach(([videoId, notes], index) => {
        content += `VIDEO #${index + 1}: ${videoId}\n`;
        content += '─'.repeat(50) + '\n';
        content += `Total Notes: ${notes.length}\n\n`;
        
        // Sort notes by timestamp
        const sortedNotes = [...notes].sort((a, b) => a.timestamp - b.timestamp);
        
        sortedNotes.forEach((note, noteIndex) => {
            content += `[${formatTimestampForExport(note.timestamp)}] Note ${noteIndex + 1}\n`;
            content += `${note.text}\n`;
            content += `Created: ${new Date(note.createdAt).toLocaleString()}\n`;
            content += '\n';
        });
        
        content += '═'.repeat(50) + '\n\n';
    });
    
    return content;
}

/**
 * Format timestamp for export
 */
function formatTimestampForExport(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Download notes as text file
 */
async function downloadNotesAsText(videoNotes, filename) {
    const content = generateComprehensivePDF(videoNotes);
    
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/**
 * Clear all data
 */
clearDataBtn.addEventListener('click', async () => {
    if (confirm('Are you sure you want to clear all data? This cannot be undone.')) {
        await chrome.storage.local.clear();
        await chrome.storage.sync.clear();
        alert('All data cleared!');
        window.location.reload();
    }
});

// ==================== Updates on Storage Change ====================

chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local') {
        if (changes.pomodoroStatus || changes.timeRemaining) {
            updateTimerDisplay();
        }
        if (changes.dailyWatchTime) {
            drawAnalyticsChart();
            updateWatchTimeDisplay();
        }
    }
});
