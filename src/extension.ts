import * as vscode from 'vscode';
import * as puppeteer from 'puppeteer-core';
import * as fs from 'fs';
import * as path from 'path';

// 尋找作業系統預設安裝的 Chrome 路徑
// 以保持擴充套件體積輕量 (不將 Chromium 包進擴充套件中)
function getChromePath() {
    const customPath = vscode.workspace.getConfiguration('markdownToPdf').get<string>('chromePath');
    if (customPath) {
        return customPath;
    }

    switch (process.platform) {
        case 'darwin': return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
        case 'win32': return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
        case 'linux': return '/usr/bin/google-chrome';
        default: return '';
    }
}

let statusBarItem: vscode.StatusBarItem;

export function activate(context: vscode.ExtensionContext) {
    console.log('Extension "markdown-to-pdf-poc" is now active!');

    // 建立狀態列按鈕
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'markdown-to-pdf.export';
    statusBarItem.text = '$(file-pdf) Export PDF';
    statusBarItem.tooltip = 'Export current Markdown to PDF';
    context.subscriptions.push(statusBarItem);

    // 監聽活動編輯器改變事件，以顯示/隱藏狀態列按鈕
    context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateStatusBarItem));
    updateStatusBarItem(); // 初始檢查

    let exportCommand = vscode.commands.registerCommand('markdown-to-pdf.export', async (uri?: vscode.Uri) => {
        // 如果是透過右鍵選單觸發，會傳入 uri；否則使用當前活動編輯器
        let targetUri = uri;
        let mdContent = '';
        let targetDocument: vscode.TextDocument | undefined = undefined;

        if (targetUri) {
            targetDocument = await vscode.workspace.openTextDocument(targetUri);
            mdContent = targetDocument.getText();
        } else {
            const editor = vscode.window.activeTextEditor;
            if (!editor || editor.document.languageId !== 'markdown') {
                vscode.window.showErrorMessage('Please open a Markdown file first.');
                return;
            }
            targetDocument = editor.document;
            targetUri = targetDocument.uri;
            mdContent = targetDocument.getText();
        }

        const config = vscode.workspace.getConfiguration('markdownToPdf');
        const format = config.get<import('puppeteer-core').PaperFormat>('format') || 'A4';
        const marginStr = config.get<string>('margin') || '20mm';
        const customCssPath = config.get<string>('customCss');

        let customCssContent = '';
        if (customCssPath && fs.existsSync(customCssPath)) {
            try {
                customCssContent = `<style>${fs.readFileSync(customCssPath, 'utf-8')}</style>`;
            } catch (e) {
                vscode.window.showWarningMessage(`Could not read custom CSS file at: ${customCssPath}`);
            }
        }

        vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Exporting PDF...',
            cancellable: false
        }, async (progress) => {
            try {
                // 1. 取得原生 Markdown 引擎渲染出的 HTML
                progress.report({ message: 'Parsing markdown securely...' });
                
                const bodyHtml = await vscode.commands.executeCommand<string>('markdown.api.render', mdContent);
                
                if (!bodyHtml) {
                    throw new Error('Failed to render Markdown via native API.');
                }

                // 2. 組裝 HTML Shell，帶入必要的 CSS (GitHub markdown + KaTeX)
                const htmlShell = `
                    <!DOCTYPE html>
                    <html>
                    <head>
                        <meta charset="UTF-8">
                        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/github-markdown-css/5.2.0/github-markdown.min.css">
                        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.css">
                        <style>
                            body {
                                box-sizing: border-box;
                                min-width: 200px;
                                max-width: 980px;
                                margin: 0 auto;
                                padding: 45px;
                            }
                            @media print {
                                body { padding: 0; }
                            }
                        </style>
                        ${customCssContent}
                    </head>
                    <body class="markdown-body">
                        ${bodyHtml}
                    </body>
                    </html>
                `;

                // 3. 呼叫 Puppeteer-core
                progress.report({ message: 'Starting headless browser...' });
                const executablePath = getChromePath();
                if (!executablePath || !fs.existsSync(executablePath)) {
                    const action = await vscode.window.showErrorMessage(`Chrome not found at ${executablePath || 'auto-detected location'}. Please configure the browser path in settings.`, 'Open Settings');
                    if (action === 'Open Settings') {
                        vscode.commands.executeCommand('workbench.action.openSettings', 'markdownToPdf.chromePath');
                    }
                    return;
                }

                const browser = await puppeteer.launch({
                    executablePath,
                    // @ts-ignore : puppeteer typing issue with headless options
                    headless: true,
                    args: ['--no-sandbox']
                });

                const page = await browser.newPage();
                
                progress.report({ message: 'Generating layout...' });
                // 使用 load 狀態，因為 content 設值後網路不一定有 idle API 在新版 types 可能受限
                await page.setContent(htmlShell, { waitUntil: 'load' });
                // 為了確保字體、外部 CSS 載入，我們強制再多等待 1 秒
                await new Promise(r => setTimeout(r, 1000));

                // 4. 生成並寫入 PDF
                progress.report({ message: 'Writing PDF file...' });
                let pdfPath = targetUri!.fsPath.replace(/\.md$/, '.pdf');
                if (pdfPath === targetUri!.fsPath) {
                    pdfPath += '.pdf';
                }

                await page.pdf({ 
                    path: pdfPath, 
                    format: format,
                    printBackground: true,
                    margin: { top: marginStr, right: marginStr, bottom: marginStr, left: marginStr }
                });

                await browser.close();

                vscode.window.showInformationMessage(`PDF exported successfully to ${path.basename(pdfPath)}`);

            } catch (error: any) {
                vscode.window.showErrorMessage(`Export failed: ${error.message}`);
                console.error(error);
            }
        });
    });

    context.subscriptions.push(exportCommand);
}

function updateStatusBarItem() {
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.languageId === 'markdown') {
        statusBarItem.show();
    } else {
        statusBarItem.hide();
    }
}

export function deactivate() {
    if (statusBarItem) {
        statusBarItem.dispose();
    }
}
