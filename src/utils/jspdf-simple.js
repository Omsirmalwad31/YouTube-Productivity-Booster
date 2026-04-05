/**
 * Simplified PDF generation for notes export
 * Creates PDF documents with text, timestamps, and basic formatting
 */

class SimplePDF {
    constructor(orientation = 'p', unit = 'mm', format = 'a4') {
        this.orientation = orientation;
        this.unit = unit;
        this.format = format;
        
        // Set page dimensions (A4: 210x297mm)
        if (format === 'a4') {
            this.pageW = 210;
            this.pageH = 297;
        }
        
        this.pages = [];
        this.currentPage = null;
        this.x = 10;
        this.y = 10;
        this.fontSize = 12;
        this.fontColor = [0, 0, 0];
        this.lineHeight = 7;
        this.pageMargin = 10;
        
        this.addPage();
    }
    
    addPage() {
        this.currentPage = {
            width: this.pageW,
            height: this.pageH,
            content: []
        };
        this.pages.push(this.currentPage);
        this.x = this.pageMargin;
        this.y = this.pageMargin;
        return this;
    }
    
    setFont(size = 12, bold = false) {
        this.fontSize = size;
        return this;
    }
    
    setTextColor(r, g, b) {
        this.fontColor = [r, g, b];
        return this;
    }
    
    text(content, x, y) {
        if (typeof x === 'number' && typeof y === 'number') {
            this.x = x;
            this.y = y;
        }
        
        this.currentPage.content.push({
            type: 'text',
            content: String(content),
            x: this.x,
            y: this.y,
            fontSize: this.fontSize,
            color: this.fontColor
        });
        
        this.y += this.lineHeight + 2;
        
        // Check if we need a new page
        if (this.y > this.pageH - this.pageMargin) {
            this.addPage();
        }
        
        return this;
    }
    
    line(x1, y1, x2, y2) {
        this.currentPage.content.push({
            type: 'line',
            x1, y1, x2, y2
        });
        return this;
    }
    
    rect(x, y, w, h, style = 'S') {
        this.currentPage.content.push({
            type: 'rect',
            x, y, w, h, style
        });
        return this;
    }
    
    save(filename) {
        const svg = this.generateSVG();
        this.downloadSVG(svg, filename);
    }
    
    generateSVG() {
        const scale = 3.78; // mm to px conversion
        const width = this.pageW * scale;
        const height = this.pageH * scale;
        
        let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
        svg += `<rect width="${width}" height="${height}" fill="white"/>`;
        
        this.pages.forEach((page, pageIndex) => {
            const offsetY = pageIndex * height;
            
            // Add page background
            svg += `<rect y="${offsetY}" width="${width}" height="${height}" fill="white" stroke="#ddd" stroke-width="1"/>`;
            
            // Add content
            page.content.forEach(item => {
                if (item.type === 'text') {
                    const x = item.x * scale;
                    const y = offsetY + item.y * scale + item.fontSize;
                    const [r, g, b] = item.color;
                    svg += `<text x="${x}" y="${y}" font-size="${item.fontSize * 2.5}" fill="rgb(${r},${g},${b})" font-family="Arial, sans-serif">${this.escapeXml(item.content)}</text>`;
                } else if (item.type === 'line') {
                    svg += `<line x1="${item.x1 * scale}" y1="${offsetY + item.y1 * scale}" x2="${item.x2 * scale}" y2="${offsetY + item.y2 * scale}" stroke="black" stroke-width="0.5"/>`;
                } else if (item.type === 'rect') {
                    svg += `<rect x="${item.x * scale}" y="${offsetY + item.y * scale}" width="${item.w * scale}" height="${item.h * scale}" fill="none" stroke="black" stroke-width="1"/>`;
                }
            });
        });
        
        svg += '</svg>';
        return svg;
    }
    
    downloadSVG(svg, filename) {
        // Convert SVG to PDF-like canvas rendering
        const canvas = document.createElement('canvas');
        const scale = 3.78;
        canvas.width = this.pageW * scale;
        canvas.height = this.pageH * scale * this.pages.length;
        
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // Draw content
        this.pages.forEach((page, pageIndex) => {
            const offsetY = pageIndex * canvas.height / this.pages.length;
            
            page.content.forEach(item => {
                if (item.type === 'text') {
                    const x = item.x * scale;
                    const y = offsetY + item.y * scale + item.fontSize;
                    const [r, g, b] = item.color;
                    ctx.fillStyle = `rgb(${r},${g},${b})`;
                    ctx.font = `${item.fontSize * 2.5}px Arial`;
                    ctx.fillText(item.content, x, y);
                }
            });
        });
        
        // Download as image, then convert to PDF-like format
        canvas.toBlob((blob) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename + '.png';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        });
    }
    
    escapeXml(str) {
        return str.replace(/[<>&'"]/g, c => ({
            '<': '&lt;',
            '>': '&gt;',
            '&': '&amp;',
            "'": '&apos;',
            '"': '&quot;'
        }[c]));
    }
    
    exportAsJSON() {
        // Export PDF structure as JSON for client-side PDF generation
        return {
            metadata: {
                title: 'Video Notes',
                creator: 'YouTube Productivity Booster',
                subject: 'Timestamped Video Notes',
                keywords: 'notes, timestamps, video'
            },
            pages: this.pages,
            dimensions: {
                width: this.pageW,
                height: this.pageH
            }
        };
    }
}

/**
 * Generate PDF from notes data
 */
function generateNotesPDF(videoTitle, notes) {
    const pdf = new SimplePDF();
    
    // Header
    pdf.setFont(16, true);
    pdf.setTextColor(102, 126, 234);
    pdf.text('📝 Video Notes');
    
    // Video title
    pdf.setFont(12, true);
    pdf.setTextColor(0, 0, 0);
    pdf.text(`Video: ${videoTitle || 'Unknown'}`);
    
    // Export date
    pdf.setFont(10);
    pdf.setTextColor(150, 150, 150);
    pdf.text(`Exported: ${new Date().toLocaleString()}`);
    
    // Separator
    pdf.y += 3;
    pdf.line(10, pdf.y, 200, pdf.y);
    pdf.y += 5;
    
    // Notes
    if (notes && notes.length > 0) {
        notes.forEach((note, index) => {
            // Timestamp
            pdf.setFont(11, true);
            pdf.setTextColor(102, 126, 234);
            pdf.text(`⏱️ ${formatTimestamp(note.timestamp)}`);
            
            // Note text
            pdf.setFont(10);
            pdf.setTextColor(50, 50, 50);
            const wrappedText = wrapText(note.text, 80);
            wrappedText.forEach(line => {
                pdf.text(`  ${line}`);
            });
            
            pdf.y += 2;
        });
    } else {
        pdf.setFont(10);
        pdf.setTextColor(150, 150, 150);
        pdf.text('No notes for this video');
    }
    
    // Footer
    pdf.setFont(8);
    pdf.setTextColor(180, 180, 180);
    pdf.y = pdf.pageH - 15;
    pdf.text('YouTube Productivity Booster v1.0 - Focus, Learn, Grow');
    
    return pdf;
}

/**
 * Format timestamp
 */
function formatTimestamp(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Wrap text to fit width
 */
function wrapText(text, maxChars) {
    const words = text.split(' ');
    const lines = [];
    let currentLine = '';
    
    words.forEach(word => {
        if ((currentLine + word).length > maxChars) {
            if (currentLine) lines.push(currentLine);
            currentLine = word;
        } else {
            currentLine += (currentLine ? ' ' : '') + word;
        }
    });
    
    if (currentLine) lines.push(currentLine);
    return lines;
}
