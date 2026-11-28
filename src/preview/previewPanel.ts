import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import open from 'open';
import {
    FileMeta,
    VirtualTagFile,
    VirtualTagSession
} from '../models/FileMeta';
import { createMarkdownIt, getHljsThemeUrl } from './previewRenderer';
import {
    getCursorLine,
    getLastActiveFilePath,
    virtualTagIndexMap
} from '../state';
import { filePathToKey } from '../extension';

let currentPanel: vscode.WebviewPanel | undefined;
let currentDocument: vscode.TextDocument | undefined;
let extensionContext: vscode.ExtensionContext;

export type PreviewContext = {
    kind: 'file' | 'tag';
    tagType?: 'system' | 'user' | 'virtual';
    tagName?: string;
    displayName?: string;
};

type PreviewBuildResult = {
    html: string;
    virtualTagSession?: VirtualTagSession;
};

type ScrollTarget = {
    filePath: string;
    line: number;
};

type PreviewSyncState = {
    renderId: number;
    ready: boolean;
    pendingScroll?: ScrollTarget;
};

type PreviewPanelState = {
    files: FileMeta[];
    context?: PreviewContext;
    highlight?: {
        keyword: string;
        className: string;
    };
    virtualTagSession?: VirtualTagSession;
    limitExceeded?: boolean;
    message?: string;
};

// =========================================
// Virtual Tag Session (new unified state)
// =========================================
export type VirtualTagMatch = {
    filePath: string;
    line: number;
    start: number;
    end: number;
};

const previewStateMap = new Map<vscode.WebviewPanel, PreviewPanelState>();
const previewSyncStateMap = new WeakMap<vscode.WebviewPanel, PreviewSyncState>();
type ScheduledPreviewUpdate = {
    timer: NodeJS.Timeout;
    resolve: () => void;
};
const previewUpdateTimers = new WeakMap<
    vscode.WebviewPanel,
    Map<string, ScheduledPreviewUpdate>
>();
const previewUpdateDelayMs = 150;

function getPreviewSyncState(panel: vscode.WebviewPanel): PreviewSyncState {
    let state = previewSyncStateMap.get(panel);

    if (!state) {
        state = { renderId: 0, ready: false };
        previewSyncStateMap.set(panel, state);
    }

    return state;
}

export function setPreviewState(
    panel: vscode.WebviewPanel,
    state: PreviewPanelState
) {
    previewStateMap.set(panel, state);
}

export function getPreviewState(
    panel: vscode.WebviewPanel
): PreviewPanelState | undefined {
    return previewStateMap.get(panel);
}

function getPreviewUpdateTimerMap(
    panel: vscode.WebviewPanel
): Map<string, ScheduledPreviewUpdate> {
    let timers = previewUpdateTimers.get(panel);

    if (!timers) {
        timers = new Map<string, ScheduledPreviewUpdate>();
        previewUpdateTimers.set(panel, timers);
    }

    return timers;
}

export function cancelScheduledPreviewRefresh(
    panel: vscode.WebviewPanel,
    filePath: string
) {
    const timers = previewUpdateTimers.get(panel);
    const key = filePathToKey(filePath);
    const timer = timers?.get(key);

    if (timer) {
        clearTimeout(timer.timer);
        timers?.delete(key);
        timer.resolve();
    }
}

export function schedulePreviewRefresh(
    panel: vscode.WebviewPanel,
    filePath: string
): Promise<void> {
    if (!panel.visible) {
        return Promise.resolve();
    }

    const key = filePathToKey(filePath);
    const state = getPreviewState(panel);

    if (
        !state ||
        !state.files.some(file => filePathToKey(file.filePath) === key)
    ) {
        return Promise.resolve();
    }

    const timers = getPreviewUpdateTimerMap(panel);
    const previousTimer = timers.get(key);

    if (previousTimer) {
        clearTimeout(previousTimer.timer);
        previousTimer.resolve();
    }

    return new Promise(resolve => {
        const timer = setTimeout(async () => {
            timers.delete(key);

            if (!panel.visible) {
                resolve();
                return;
            }

            const latestState = getPreviewState(panel);
            if (
                !latestState ||
                !latestState.files.some(file => filePathToKey(file.filePath) === key)
            ) {
                resolve();
                return;
            }

            await updatePreviewPanel(panel, latestState.files, {
                limitExceeded: latestState.limitExceeded,
                message: latestState.message
            });
            resolve();
        }, previewUpdateDelayMs);

        timers.set(key, { timer, resolve });
    });
}

export function getCurrentPanel(): vscode.WebviewPanel | undefined {
    return currentPanel;
}

export function setExtensionContext(ctx: vscode.ExtensionContext) {
    extensionContext = ctx;
}

export function setCurrentDocument(doc: vscode.TextDocument) {
    currentDocument = doc;
}

export function getTextDocumentContent(filePath: string): string | undefined {
    const document = vscode.workspace.textDocuments.find(
        doc => filePathToKey(doc.uri.fsPath) === filePathToKey(filePath)
    );

    return document?.getText();
}

export function notifyThemeChanged() {
    if (!currentPanel) {
        return;
    }

    currentPanel.webview.postMessage({
        type: 'themeChanged',
        themeUrl: getHljsThemeUrl(
            currentPanel.webview,
            vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Dark,
            vscode.Uri.file(extensionContext.extensionPath)
        )
    });
}

export function disposePreviewPanel() {
    if (currentPanel) {
        currentPanel.dispose();
        currentPanel = undefined;
    }
}

function getLocalResourceRoots(): vscode.Uri[] {
    const config = vscode.workspace.getConfiguration('vsJournal');
    const journalDir = config.get<string>('journalDir');

    const roots: vscode.Uri[] = [];

    if (journalDir) {
        roots.push(vscode.Uri.file(journalDir));
    }

    // Webview resources (always required)
    roots.push(
        vscode.Uri.file(
            path.join(extensionContext.extensionPath, 'dist')
        )
    );

    return roots;
}

function flushPendingScroll(panel: vscode.WebviewPanel) {
    const syncState = getPreviewSyncState(panel);
    const target = syncState.pendingScroll;

    if (!syncState.ready || !target) {
        return;
    }

    syncState.pendingScroll = undefined;
    panel.webview.postMessage({
        type: 'scrollToLine',
        filePath: target.filePath,
        line: target.line
    });
}

function syncScrollToCursor(panel: vscode.WebviewPanel) {
    const syncState = getPreviewSyncState(panel);
    syncState.pendingScroll = undefined;

    const state = getPreviewState(panel);
    if (!state) {
        return;
    }

    const filePath = getLastActiveFilePath();
    if (!filePath) { return; }
    if (!state.files.some(f => f.filePath === filePath)) { return; }

    const line = getCursorLine(filePath);

    if (line === undefined) {
        return;
    }

    syncState.pendingScroll = { filePath, line };
    flushPendingScroll(panel);
}

let syncScheduled = false;
export function requestSyncScroll(panel: vscode.WebviewPanel) {
    if (syncScheduled) { return; }

    syncScheduled = true;

    setTimeout(() => {
        syncScheduled = false;
        syncScrollToCursor(panel);
    }, 0);
}

export function ensurePreviewPanel(
    column: vscode.ViewColumn,
    preserveFocus: boolean = false
): vscode.WebviewPanel {
    if (currentPanel) {
        currentPanel.reveal(column, preserveFocus);
        return currentPanel;
    }

    const roots = getLocalResourceRoots();

    currentPanel = vscode.window.createWebviewPanel(
        'vsJournalPreview',
        'VS Journal Preview',
        column,
        {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: roots
        }
    );

    currentPanel.onDidDispose(() => {
        previewStateMap.delete(currentPanel!);
        const timers = previewUpdateTimers.get(currentPanel!);
        timers?.forEach(({ timer, resolve }) => {
            clearTimeout(timer);
            resolve();
        });
        timers?.clear();
        currentPanel = undefined;
        currentDocument = undefined;
    });

    currentPanel.onDidChangeViewState(e => {
        if (!e.webviewPanel.visible) {
            return;
        }

        if (e.webviewPanel.active) {
            const state = getPreviewState(e.webviewPanel);
            if (state) {
                void updatePreviewPanel(e.webviewPanel, state.files, {
                    limitExceeded: state.limitExceeded,
                    message: state.message
                });
            }
        }

        requestSyncScroll(e.webviewPanel);
    });

    currentPanel.webview.onDidReceiveMessage(
        message => handleWebviewMessage(currentPanel!, message)
    );

    return currentPanel;
}

async function handleWebviewMessage(
    panel: vscode.WebviewPanel,
    message: any
) {
    if (!message) { return; }

    if (message.type === 'webviewReady' && Number.isInteger(message.renderId)) {
        const syncState = getPreviewSyncState(panel);
        if (message.renderId === syncState.renderId) {
            syncState.ready = true;
            panel.webview.postMessage({
                type: 'setPreviewCount',
                count: getPreviewState(panel)?.files.length ?? 0
            });
            flushPendingScroll(panel);
        }
        return;
    }

    if (message.type === 'openExternal') {
        await vscode.env.openExternal(vscode.Uri.parse(message.url));
        return;
    }

    if (message.type === 'openLocalLink' && message.path) {
        let targetPath = decodeURIComponent(message.path);

        const isUNC = /^\\\\/.test(targetPath);

        // Relative path resolution
        if (!isUNC && !path.isAbsolute(targetPath)) {
            if (!currentDocument) {
                vscode.window.showWarningMessage(
                    vscode.l10n.t('Unable to resolve relative path.')
                );
                return;
            }

            targetPath = path.resolve(
                path.dirname(currentDocument.uri.fsPath),
                targetPath
            );
        }

        const uri = vscode.Uri.file(targetPath);

        const config = vscode.workspace.getConfiguration('vsJournal');

        const normalizedExts = new Set(
            (config.get<string[]>('internalOpenExtensions', []))
                .map(ext => {
                    ext = ext.trim().toLowerCase();
                    return ext.startsWith('.') ? ext : '.' + ext;
                })
        );

        const ext = path.extname(targetPath).toLowerCase();

        const shouldOpenInternally =
            normalizedExts.has(ext);

        //
        // Existence check
        //
        try {
            if (!isUNC) {
                if (!fs.existsSync(targetPath)) {
                    vscode.window.showWarningMessage(
                        vscode.l10n.t('File or directory not found.')
                    );
                    return;
                }
            }
            else if (shouldOpenInternally) {
                await vscode.workspace.fs.stat(uri);
            }
        }
        catch {
            vscode.window.showWarningMessage(
                vscode.l10n.t(
                    'Failed to access network path. The server may be unavailable, authentication may be required, or the host may not be allowed by VS Code.'
                )
            );
            return;
        }

        try {
            if (shouldOpenInternally) {
                await vscode.commands.executeCommand(
                    'vscode.open',
                    uri
                );
            }
            else {
                await open(targetPath);
            }
        }
        catch {
            vscode.window.showWarningMessage(
                vscode.l10n.t(
                    'Failed to open file or directory.'
                )
            );
        }

        return;
    }

    if (message.type === 'jumpToLine' && message.filePath) {
        const uri = vscode.Uri.file(message.filePath);
        const doc = await vscode.workspace.openTextDocument(uri);

        const safeLine = Math.max(
            0,
            Math.min(message.line ?? 0, doc.lineCount - 1)
        );
        const safeCharacter = Math.max(
            0,
            Math.min(message.character ?? 0, doc.lineAt(safeLine).text.length)
        );
        const pos = new vscode.Position(safeLine, safeCharacter);

        await vscode.window.showTextDocument(doc, {
            selection: new vscode.Selection(pos, pos)
        });
        return;
    }

    if (
        message.type === 'setTaskListItem' &&
        typeof message.filePath === 'string' &&
        Number.isInteger(message.line) &&
        typeof message.checked === 'boolean'
    ) {
        const uri = vscode.Uri.file(message.filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        if (message.line < 0 || message.line >= doc.lineCount) {
            return;
        }

        const lineText = doc.lineAt(message.line).text;
        const marker = /^(\s*(?:[-*+]|\d+[.)])\s+\[)[ xX](\])/;
        const match = marker.exec(lineText);
        if (!match) {
            return;
        }

        const markerOffset = match[1].length;
        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            uri,
            new vscode.Range(
                new vscode.Position(message.line, markerOffset),
                new vscode.Position(message.line, markerOffset + 1)
            ),
            message.checked ? 'x' : ' '
        );
        await vscode.workspace.applyEdit(edit);
        return;
    }

    if (message.type === 'jumpToFile' && message.filePath) {
        const uri = vscode.Uri.file(message.filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
        return;
    }

    if (message.type === 'edit' && currentDocument) {
        const uri = currentDocument.uri;

        const isOpenedInTab = vscode.window.tabGroups.all.some(group =>
            group.tabs.some(tab => {
                const input = tab.input as vscode.TabInputText;
                return input?.uri?.fsPath === uri.fsPath;
            })
        );

        let selection: vscode.Range | undefined;

        if (!isOpenedInTab) {
            const pos = new vscode.Position(0, 0);
            selection = new vscode.Range(pos, pos);
        }

        const doc = await vscode.workspace.openTextDocument(uri);

        await vscode.window.showTextDocument(doc, {
            selection,
            preserveFocus: false,
            preview: false
        });

        return;
    }
    if (message.type === 'closePreview' && currentPanel) {
        currentPanel.dispose();
        return;
    }
}

function getHintText(count: number): string {
    if (count > 1) {
        return vscode.l10n.t("Click to edit, or press Enter to close preview");
    }

    return vscode.l10n.t("Click or press Enter to edit");
}

async function buildHtml(
    panel: vscode.WebviewPanel,
    filesToPreview: FileMeta[],
    renderId: number,
    options?: {
        limitExceeded?: boolean;
        message?: string;
        context?: PreviewContext;
        highlight?: { keyword: string, className: string };
    }
): Promise<PreviewBuildResult> {
    const webview = panel.webview;

    // =========================================
    // Resolve highlight (single source of truth)
    // =========================================
    const highlight = options?.highlight;

    const caseSensitive = vscode.workspace
        .getConfiguration('vsJournal')
        .get<boolean>('virtualTags.caseSensitive', true);


    // =========================================
    // Create Virtual Tag Session (no behavior change yet)
    // =========================================
    let virtualTagSession: VirtualTagSession | undefined = undefined;

    if (highlight?.keyword) {
        virtualTagSession = {
            keyword: highlight.keyword,
            caseSensitive,
            matches: [],
        };
    }

    let htmlContent = '';
    let warningHtml = '';

    if (options?.limitExceeded && options.message) {
        warningHtml = `<div class="vjs-limit-warning">${options.message}</div>`;
    }

    let index = 0;
    for (const fileMeta of filesToPreview) {
        const baseUri = vscode.Uri.file(fileMeta.filePath);

        if (index > 0) {
            htmlContent += `<div class="file-separator"></div>\n`;
        }
        index++;

        const documentText = getTextDocumentContent(fileMeta.filePath);
        const text = documentText ?? Buffer.from(
            await vscode.workspace.fs.readFile(
                vscode.Uri.file(fileMeta.filePath)
            )
        ).toString('utf8');
        const sourceLineLengths = JSON.stringify(
            text.split(/\r?\n/).map(line => line.length)
        );
        htmlContent += `<div class="file-block" data-file="${fileMeta.filePath}" data-source-line-lengths='${sourceLineLengths}'>\n`;

        let virtualTagFile: VirtualTagFile | undefined;
        if (highlight?.keyword) {
            const fileKey = filePathToKey(fileMeta.filePath);

            const indexedFile = virtualTagIndexMap
                .get(highlight.keyword)
                ?.get(fileKey);

            virtualTagFile = indexedFile ?? {
                meta: fileMeta,
                matchedLines: []
            };

            virtualTagSession?.matches.push(virtualTagFile);
        }

        const md = createMarkdownIt(
            webview,
            baseUri,
            {
                caseSensitive,
                highlightKeyword: highlight?.keyword,
                virtualTagFile
            });

        htmlContent += md.render(text, {
            filePath: fileMeta.filePath,
            context: options?.context,
            rules: highlight
                ? [{
                    keyword: highlight.keyword,
                    className: highlight.className,
                    caseSensitive
                }]
                : []
        });

        htmlContent += '</div>\n';
    }

    const templatePath = vscode.Uri.file(
        path.join(extensionContext.extensionPath, 'dist/webview/template.html')
    );
    const templateBuffer = await vscode.workspace.fs.readFile(templatePath);
    let template = Buffer.from(templateBuffer).toString('utf8');

    const cssPath = vscode.Uri.file(
        path.join(extensionContext.extensionPath, 'dist/webview/webview.css')
    );
    const cssUri = panel.webview.asWebviewUri(cssPath);
    const katexCssPath = vscode.Uri.file(
        path.join(
            extensionContext.extensionPath,
            'dist/webview/katex/katex.min.css'
        )
    );
    const katexCssUri = panel.webview.asWebviewUri(katexCssPath);
    const scriptPath = vscode.Uri.file(
        path.join(extensionContext.extensionPath, 'dist/webview/webview.js')
    );
    const scriptUri = panel.webview.asWebviewUri(scriptPath);

    const hintText = getHintText(filesToPreview.length);
    const isDark = vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Dark;
    const themeUrl = getHljsThemeUrl(
        webview,
        isDark,
        vscode.Uri.file(extensionContext.extensionPath)
    );
    const virtualTagMatches = virtualTagSession
        ? virtualTagSession.matches.flatMap((file) =>
            file.matchedLines.map((line) => ({
                filePath: file.meta.filePath,
                line
            }))
        )
        : [];

    const html = template
        .replace(/{{renderId}}/g, String(renderId))
        .replace(/{{cspSource}}/g, webview.cspSource)
        .replace(/{{cssUri}}/g, cssUri.toString())
        .replace(/{{katexCssUri}}/g, katexCssUri.toString())
        .replace(/{{themeUrl}}/g, themeUrl)
        .replace(/{{hintText}}/g, hintText)
        .replace(/{{virtualTagMatches}}/g,
            JSON.stringify(virtualTagMatches).replace(/</g, '\\u003c'))
        .replace(/{{content}}/g, htmlContent)
        .replace(/{{warning}}/g, warningHtml)
        .replace(/{{highlightRules}}/g, (() => {
            if (!highlight) {
                return '';
            }

            const rules = [
                {
                    keyword: highlight.keyword,
                    className: highlight.className,
                    caseSensitive
                }
            ];

            return encodeURIComponent(JSON.stringify(rules));
        })())
        .replace(/{{scriptUri}}/g, scriptUri.toString());

    return {
        html,
        virtualTagSession
    };
}

export async function updatePreviewPanel(
    panel: vscode.WebviewPanel,
    filesToPreview: FileMeta[] = [],
    options?: {
        limitExceeded?: boolean;
        message?: string;
    }
) {
    let syncState: PreviewSyncState | undefined;
    let previousRenderId: number | undefined;
    let previousReady = false;
    let renderId: number | undefined;

    try {
        syncState = getPreviewSyncState(panel);
        previousRenderId = syncState.renderId;
        previousReady = syncState.ready;
        renderId = syncState.renderId + 1;
        syncState.renderId = renderId;
        syncState.ready = false;

        const state = getPreviewState(panel);

        const result = await buildHtml(panel, filesToPreview, renderId, {
            ...options,
            limitExceeded: options?.limitExceeded ?? state?.limitExceeded,
            message: options?.message ?? state?.message,
            context: state?.context,
            highlight: state?.highlight
        });

        if (syncState.renderId !== renderId) {
            return;
        }

        panel.webview.html = result.html;

        // Update preview tab title.
        if (state?.context?.kind === 'tag') {
            const context = state.context;
            const tagName = context.displayName
                ?? context.tagName
                ?? 'VS Journal Preview';

            panel.title = context.tagType === 'user'
                ? `${tagName} (${filesToPreview.length})`
                : tagName;
        }
        else {
            const firstFile = filesToPreview[0];
            panel.title = firstFile?.title
                || firstFile?.fileName
                || 'VS Journal Preview';
        }

        if (state) {
            setPreviewState(panel, {
                ...state,
                limitExceeded: options?.limitExceeded ?? state.limitExceeded,
                message: options?.message ?? state.message,
                virtualTagSession: result.virtualTagSession
            });
        }
    } catch (e) {
        if (
            syncState &&
            renderId !== undefined &&
            previousRenderId !== undefined &&
            syncState.renderId === renderId
        ) {
            syncState.renderId = previousRenderId;
            syncState.ready = previousReady;
            flushPendingScroll(panel);
        }
        // Preview update skipped
    }
}
