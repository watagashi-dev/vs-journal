// src/extension.ts
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { execFileSync } from 'child_process';
import { FileMeta } from './models/FileMeta';
import { measure } from './perf';
import { TagHierarchyBuilder, TagHierarchyNode } from './services/TagHierarchyBuilder';
import { createFileMeta, deleteNote } from './services/fileMetaService';
import { TagTreeProvider } from './sidebar/TagTreeProvider';
import {
    FileNameStyle,
    formatFileNameDate, formatDateString, formatTimeString
} from './utils/date';
import { getWorkspaceRoot } from './utils/workspace';
import {
    PreviewContext,
    setPreviewState, getPreviewState,
    ensurePreviewPanel, updatePreviewPanel,
    setExtensionContext, setCurrentDocument,
    getCurrentPanel,
    notifyThemeChanged, disposePreviewPanel,
    requestSyncScroll, schedulePreviewRefresh,
    cancelScheduledPreviewRefresh
} from './preview/previewPanel';
import { shouldShowCompletionMultiLine, getCurrentTagAtCursor } from './services/tagLogic';
import {
    CODE_FENCE_OPTION_DEFINITIONS,
    getCodeFenceCompletionContext
} from './services/codeFenceOptions';
import { getHighlightLanguageCompletionItems } from './services/highlightLanguageCompletion';
import {
    getMarkdownEnterResult,
    getMarkdownTableEnterResult,
    getMarkdownListIndentEdit,
    getOrderedListNormalizeEditsAfterOutdent,
    getOrderedListNormalizeTargetLine,
    getOrderedListNormalizeEdits,
    isMarkdownListLine
} from './services/markdownEnter';
import {
    isMarkdownTableLine,
    getMarkdownTableRange,
    getMarkdownTableCellRanges,
    getMarkdownTableCellIndex,
    getMarkdownTableCellPosition
} from './services/markdownTable';
import {
    createMarkdownTableInsertion,
    createMarkdownTableTemplate,
    parseMarkdownTableColumnCount
} from './services/markdownTableInsertion';
import {
    clearCursorLine,
    setCursorLine,
    systemTagIndexMap, userTagIndexMap, virtualTagIndexMap,
    virtualTagSet, resetVirtualTags
} from './state';
import {
    indexVirtualTags,
    indexVirtualTag,
    removeVirtualTag,
    removeVirtualTagsForFile,
    rebuildVirtualTagIndex,
} from './services/virtualTagService';
import { StateService } from './services/StateService';
import { SortKey, SortOrder } from './services/fileSort';

let tagProvider: TagTreeProvider;
const tagDiagnosticsChannel = vscode.window.createOutputChannel(
    'VS Journal Diagnostics'
);

// State management
const fileMetaMap = new Map<string, FileMeta>();
const sessionTagUsage = new Map<string, number>();

async function createNewEntry(tagPath?: string): Promise<void> {
    let doc: vscode.TextDocument;
    let position: vscode.Position;

    const now = new Date();
    const config = getConfig();
    const fullPath = generateFullPath(now, config);

    fs.mkdirSync(path.dirname(fullPath), { recursive: true });

    if (!fs.existsSync(fullPath)) {
        const journalConfig = vscode.workspace.getConfiguration('vsJournal');
        const enableDateTime = journalConfig.get<boolean>('enableDateTime') ?? true;

        let content = '# \n';

        if (enableDateTime) {
            content += `\n_${formatDateString(now)}_ _${formatTimeString(now)}_\n\n`;
        }

        if (tagPath) {
            content += `#${tagPath}\n`;
        }

        fs.writeFileSync(fullPath, content);

        doc = await vscode.workspace.openTextDocument(fullPath);
        position = new vscode.Position(0, 2);
    }
    else {
        doc = await vscode.workspace.openTextDocument(fullPath);

        const lastLine = doc.lineCount - 1;
        const char = doc.lineAt(lastLine).text.length;

        position = new vscode.Position(lastLine, char);
    }

    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(position, position);
}

function formatTagDiagnosticNodes(
    nodes: TagHierarchyNode[]
): Map<string, Set<string>> {
    const result = new Map<string, Set<string>>();

    const visit = (node: TagHierarchyNode) => {
        result.set(
            node.path,
            new Set(node.files.map(file => file.filePath))
        );

        for (const child of node.children.values()) {
            visit(child);
        }
    };

    for (const node of nodes) {
        visit(node);
    }

    return result;
}

export type FolderStructure =
    | 'flat'
    | 'yyyy'
    | 'yyyy-mm'
    | 'yyyy-mm-dd';

export type VSJournalConfig = {
    fileNameStyle: FileNameStyle;
    folderStructure: FolderStructure;
};

export function getJournalDir(): string {
    const config = vscode.workspace.getConfiguration('vsJournal');
    const setting = config.inspect<string>('journalDir');
    if (!setting || (setting.globalValue === undefined && setting.workspaceValue === undefined && setting.workspaceFolderValue === undefined)) {
        return path.join(os.homedir(), 'vsJournal');
    }
    return config.get<string>('journalDir') ?? path.join(os.homedir(), 'vsJournal');
}

export function getAbsoluteJournalDir(
    journalDir: string,
    workspaceRoot?: string
): string | undefined {
    if (path.isAbsolute(journalDir)) {
        return journalDir;
    }
    const root = workspaceRoot ?? getWorkspaceRoot();
    return root ? path.join(root, journalDir) : undefined;
}

export function getJournalRelativePath(filePath: string): string {
    const journalDir = getAbsoluteJournalDir(getJournalDir());
    if (!journalDir) {
        return filePath;
    }
    return path.relative(journalDir, filePath).replace(/\\/g, '/');
}

function getConfig(): VSJournalConfig {
    const config = vscode.workspace.getConfiguration('vsJournal');

    return {
        fileNameStyle: config.get('fileNameStyle') ?? 'datetime-minute',
        folderStructure: config.get('folderStructure') ?? 'flat'
    };
}

export function generateFolderPath(
    date: Date,
    config: VSJournalConfig,
    baseDir: string
): string {
    const pad = (n: number) => n.toString().padStart(2, '0');

    const YYYY = String(date.getFullYear());
    const MM = pad(date.getMonth() + 1);
    const DD = pad(date.getDate());

    switch (config.folderStructure) {
        case 'flat':
            return baseDir;

        case 'yyyy':
            return path.join(baseDir, YYYY);

        case 'yyyy-mm':
            return path.join(baseDir, YYYY, MM);

        case 'yyyy-mm-dd':
            return path.join(baseDir, YYYY, MM, DD);
    }
}

function generateFileName(
    date: Date,
    style: FileNameStyle
): string {
    return formatFileNameDate(date, style);
}

export function generateFullPath(date: Date, config: VSJournalConfig): string {
    const baseDir = getAbsoluteJournalDir(getJournalDir());
    if (!baseDir) {
        throw new Error('Journal directory not found');
    }

    const folder = generateFolderPath(date, config, baseDir);
    const fileName = generateFileName(date, config.fileNameStyle);

    return path.join(folder, fileName + '.md');
}

function getImageWindows(): Buffer | null {
    try {
        const script = `
Add-Type -AssemblyName System.Drawing;
$img = Get-Clipboard -Format Image;
if ($img -eq $null) { exit 1 }
$ms = New-Object System.IO.MemoryStream;
$img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png);
[Console]::OpenStandardOutput().Write($ms.ToArray(), 0, $ms.Length);
`;

        const buffer = execFileSync(
            'powershell',
            ['-NoProfile', '-Command', script],
            { encoding: 'buffer' }
        );

        return buffer.length > 0 ? buffer : null;
    } catch {
        return null;
    }
}

function getImageMac(): Buffer | null {
    try {
        // pngpaste is required (usually already installed or available via Homebrew)
        const buffer = execFileSync('pngpaste', ['-'], {
            encoding: 'buffer'
        });

        return buffer.length > 0 ? buffer : null;
    } catch {
        return null;
    }
}

function getImageLinux(): Buffer | null {
    // Try Wayland first
    try {
        const buffer = execFileSync('wl-paste', ['--type', 'image/png'], {
            encoding: 'buffer'
        });

        if (buffer.length > 0) {
            return buffer;
        }
    } catch { }

    // fallback: X11
    try {
        const buffer = execFileSync('xclip', [
            '-selection',
            'clipboard',
            '-t',
            'image/png',
            '-o'
        ], {
            encoding: 'buffer'
        });

        if (buffer.length > 0) {
            return buffer;
        }
    } catch { }

    return null;
}

export function getImageFromClipboard(): Buffer | null {
    try {
        if (process.platform === 'win32') {
            return getImageWindows();
        }

        if (process.platform === 'darwin') {
            return getImageMac();
        }

        if (process.platform === 'linux') {
            return getImageLinux();
        }

        return null;
    } catch {
        return null;
    }
}

type PasteImageTarget = {
    directory: string;
    fileName: string;
    filePath: string;
    relativePath: string;
};

export function createPasteImageTarget(
    editor: vscode.TextEditor
): PasteImageTarget {

    const directory = resolveSaveDirectory(editor);
    const fileName = getNextImageFileName(directory);
    const filePath = path.join(directory, fileName);

    const docDir = path.dirname(editor.document.uri.fsPath);

    const relativePath = path
        .relative(docDir, filePath)
        .replace(/\\/g, '/');

    return {
        directory,
        fileName,
        filePath,
        relativePath,
    };
}

export function resolveSaveDirectory(
    editor: vscode.TextEditor
): string {

    const config = vscode.workspace.getConfiguration('vsJournal');

    const mode = config.get<'flat' | 'structured'>(
        'paste.saveLocation',
        'structured'
    );

    const docPath = editor.document.uri.fsPath;

    const dir = path.dirname(docPath);

    if (mode === 'flat') {
        return dir;
    }

    const baseName = path.basename(
        docPath,
        path.extname(docPath)
    );

    const assetsDir = path.join(
        dir,
        `${baseName}_assets`
    );

    if (!fs.existsSync(assetsDir)) {
        fs.mkdirSync(assetsDir, { recursive: true });
    }

    return assetsDir;
}

export function getNextImageFileName(
    directory: string
): string {

    const files = fs.readdirSync(directory);

    let max = 0;

    for (const file of files) {

        const match = file.match(/^img_(\d+)\.png$/);

        if (!match) {
            continue;
        }

        const num = parseInt(match[1], 10);

        if (num > max) {
            max = num;
        }
    }

    const next = max + 1;

    return `img_${next.toString().padStart(2, '0')}.png`;
}

export async function insertLinkMarkdown(
    editor: vscode.TextEditor,
    pathName: string,
    fileName: string,
    isImage = false
): Promise<boolean> {
    const selectedText =
        editor.document.getText(editor.selection);

    const linkText = selectedText || fileName;

    const markdown = isImage
        ? `![${linkText}](<${pathName}>)`
        : `[${linkText}](<${pathName}>)`;

    return editor.edit(editBuilder => {
        editBuilder.replace(
            editor.selection,
            markdown
        );
    });
}

// --- centralized key normalization ---
export function filePathToKey(filePath: string): string {
    // VSCode standard identity
    return vscode.Uri.file(filePath).toString();
}

type SystemTagDefinition = {
    id: string;
    build: (meta: FileMeta) => boolean;
};

const systemTagDefinitions: SystemTagDefinition[] = [
    {
        id: 'Today',
        build: (_meta) => {
            const now = new Date();
            const mtime = new Date(_meta.mtime);

            const today = new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate()
            );

            const tomorrow = new Date(today);
            tomorrow.setDate(tomorrow.getDate() + 1);

            return mtime >= today && mtime < tomorrow;
        }
    },
    {
        id: 'Yesterday',
        build: (_meta) => {
            const now = new Date();
            const mtime = new Date(_meta.mtime);

            const today = new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate()
            );

            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);
            return mtime >= yesterday && mtime < today;
        }
    },
    {
        id: 'Last Week',
        build: (_meta) => {
            const now = new Date();
            const mtime = new Date(_meta.mtime);

            const today = new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate()
            );

            const start = new Date(today);
            start.setDate(start.getDate() - 7);

            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);

            return mtime >= start && mtime < yesterday;
        }
    },
    {
        id: 'Untagged',
        build: (meta) => meta.tags.length === 0
    }
];

function rebuildSystemTags() {
    systemTagIndexMap.clear();

    // Initialize: create empty arrays for all system tags
    for (const def of systemTagDefinitions) {
        systemTagIndexMap.set(def.id, []);
    }

    // Iterate through all files once
    for (const meta of fileMetaMap.values()) {
        for (const def of systemTagDefinitions) {
            if (def.build(meta)) {
                systemTagIndexMap.get(def.id)!.push(meta);
            }
        }
    }
}

function rebuildTree(): {
    system: TagHierarchyNode[];
    user: TagHierarchyNode[];
} {
    const config = vscode.workspace.getConfiguration('vsJournal');
    const visibility = config.get<Record<string, boolean>>(
        'systemTags.visibility',
        {}
    );
    const filteredSystemMap = new Map<string, FileMeta[]>();

    for (const [key, value] of systemTagIndexMap.entries()) {
        if (visibility[key] !== false) {
            filteredSystemMap.set(key, value);
        }
    }

    // --- Ensure virtual tags exist even with 0 entries ---
    const normalizedVirtualMap = new Map<string, FileMeta[]>();

    for (const tag of virtualTagSet) {
        normalizedVirtualMap.set(
            tag,
            Array.from(virtualTagIndexMap.get(tag)?.values() ?? [])
                .map(entry => entry.meta)
        );
    }

    const hierarchyBuilder = new TagHierarchyBuilder();
    const result = hierarchyBuilder.build(
        filteredSystemMap,
        userTagIndexMap,
        normalizedVirtualMap
    );
    tagProvider.refresh(result.system, result.user, result.virtual);

    return {
        system: result.system,
        user: result.user
    };
}

export function readFileEntry(filePath: string): { content: string; stats: fs.Stats } {
    const content = fs.readFileSync(filePath, 'utf-8');
    const stats = fs.statSync(filePath);

    return { content, stats };
}

function getAllMarkdownFiles(dir: string): string[] {
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    return entries.flatMap(entry => {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
            return getAllMarkdownFiles(fullPath);
        }

        if (entry.isFile() && isMarkdownFilePath(entry.name)) {
            return [fullPath];
        }

        return [];
    });
}

export function isMarkdownFilePath(filePath: string): boolean {
    return path.extname(filePath).toLowerCase() === '.md';
}

async function refreshAllData() {
    const journalDir = getJournalDir();
    const fullDir = getAbsoluteJournalDir(journalDir);
    const config = vscode.workspace.getConfiguration('vsJournal');
    const caseSensitive = config.get<boolean>('virtualTags.caseSensitive', true);

    fileMetaMap.clear();
    userTagIndexMap.clear();
    systemTagIndexMap.clear();
    virtualTagIndexMap.clear();

    if (!fullDir || !fs.existsSync(fullDir)) {
        return;
    }

    const files = getAllMarkdownFiles(fullDir);

    const fileCache = new Map<string, { content: string; stats: fs.Stats }>();

    for (const file of files) {

        const entry = readFileEntry(file);
        const key = filePathToKey(file);
        fileCache.set(key, entry);

        const meta = createFileMeta(file, entry.content, entry.stats);
        fileMetaMap.set(key, meta);

        addUserTagsFromMeta(meta);
    }

    rebuildSystemTags();

    const readFileContent = (filePath: string): string => {
        return fileCache.get(filePathToKey(filePath))?.content ?? '';
    };

    rebuildVirtualTagIndex(fileMetaMap, readFileContent, caseSensitive);
}

export function getUserTagsFromMeta(meta: FileMeta): Set<string> {
    const tags = new Set<string>(meta.tags);

    for (const heading of meta.headings) {
        for (const tag of heading.tags) {
            tags.add(tag);
        }
    }

    return tags;
}

function removeUserTagsFromMeta(oldMeta: FileMeta | undefined) {
    if (!oldMeta) {
        return;
    }

    for (const tag of getUserTagsFromMeta(oldMeta)) {
        const files = userTagIndexMap.get(tag);

        if (files) {
            const filtered = files.filter(
                f => f.filePath !== oldMeta.filePath
            );

            if (filtered.length === 0) {
                userTagIndexMap.delete(tag);
            } else {
                userTagIndexMap.set(tag, filtered);
            }
        }
    }
}

export function addUserTagsToIndex(
    index: Map<string, FileMeta[]>,
    meta: FileMeta
) {
    for (const tag of getUserTagsFromMeta(meta)) {
        const files = index.get(tag);

        if (files) {
            files.push(meta);
        } else {
            index.set(tag, [meta]);
        }
    }
}

function addUserTagsFromMeta(meta: FileMeta) {
    addUserTagsToIndex(userTagIndexMap, meta);
}

function updateSingleFile(filePath: string) {
    const config = vscode.workspace.getConfiguration('vsJournal');
    const caseSensitive = config.get<boolean>('virtualTags.caseSensitive', true);

    const key = filePathToKey(filePath);
    const oldMeta = fileMetaMap.get(key);

    // --- Remove from old user tags ---
    removeUserTagsFromMeta(oldMeta);

    // --- Read file ---
    const { content, stats } = readFileEntry(filePath);

    // --- Create new FileMeta ---
    const newMeta = createFileMeta(filePath, content, stats);
    const newKey = filePathToKey(filePath);
    fileMetaMap.set(newKey, newMeta);

    // --- Add to user tags ---
    addUserTagsFromMeta(newMeta);

    // --- Virtual tags ---
    removeVirtualTagsForFile(filePath);
    indexVirtualTags(newMeta, content, caseSensitive);

    rebuildSystemTags();
}

function checkPreviewLimits(files: FileMeta[]): {
    limitedFiles: FileMeta[];
    limitExceeded: boolean;
    message?: string;
} {
    const MAX_TOTAL_SIZE = 2 * 1024 * 1024; // 2MB
    const MAX_FILES = 80;
    //    const MAX_TOTAL_SIZE = 3 * 1024;
    //    const MAX_FILES = 4;

    let totalSize = 0;
    const result: FileMeta[] = [];

    for (const file of files) {
        if (result.length >= MAX_FILES) {
            return {
                limitedFiles: result,
                limitExceeded: true,
                message: vscode.l10n.t('Preview truncated: too many files')
            };
        }

        if (totalSize + file.size > MAX_TOTAL_SIZE) {
            return {
                limitedFiles: result,
                limitExceeded: true,
                message: vscode.l10n.t('Preview truncated: size limit exceeded')
            };
        }

        totalSize += file.size;
        result.push(file);
    }

    return {
        limitedFiles: result,
        limitExceeded: false
    };
}

async function insertFromUri(
    editor: vscode.TextEditor,
    uri: vscode.Uri
) {
    const baseName = path.basename(uri.fsPath);
    const journalDir = getJournalDir();
    const targetPath = uri.fsPath;

    let linkPath: string;
    const relativeToJournal = path.relative(journalDir, targetPath);

    const isInsideJournal =
        !relativeToJournal.startsWith('..') &&
        !path.isAbsolute(relativeToJournal);

    if (isInsideJournal) {
        const currentDir = path.dirname(editor.document.uri.fsPath);
        linkPath = path.relative(currentDir, targetPath);
        if (!linkPath.startsWith('.')) {
            linkPath = './' + linkPath.replace(/\\/g, '/');
        }
    }
    else {
        linkPath = targetPath.replace(/\\/g, '\\\\');
    }

    await insertLinkMarkdown(editor, linkPath, baseName);
}

async function pickUri(options: vscode.OpenDialogOptions) {
    const result = await vscode.window.showOpenDialog(options);

    if (!result || result.length === 0) {
        return undefined;
    }

    return result[0];
}

async function handleInsertFileOrDir(canSelectFolders: boolean) {
    const editor = vscode.window.activeTextEditor;

    if (!editor || !isJournalFile(editor.document)) {
        return;
    }

    const uri = await pickUri({
        canSelectFiles: true,
        canSelectFolders,
        canSelectMany: false,
        openLabel: vscode.l10n.t('Insert')
    });

    if (!uri) {
        return;
    }

    await insertFromUri(editor, uri);
}

export async function activate(context: vscode.ExtensionContext) {
    const journalDocumentSnapshots = new Map<string, string>();
    for (const document of vscode.workspace.textDocuments) {
        if (isJournalFile(document)) {
            journalDocumentSnapshots.set(document.uri.toString(), document.getText());
        }
    }

    const updateJournalFileContext = (): void => {
        const editor = vscode.window.activeTextEditor;
        void vscode.commands.executeCommand(
            'setContext',
            'vsJournal.journalFile',
            Boolean(editor && isJournalFile(editor.document))
        );
    };

    const updateMarkdownListContext = (
        editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor
    ): void => {
        const enabled = vscode.workspace
            .getConfiguration('vsJournal')
            .get<boolean>('markdownEditing.enabled', true);

        const lines = editor?.document.getText().split(/\r?\n/) ?? [];
        const canUpdate = Boolean(
            editor
            && enabled
            && isJournalFile(editor.document)
            && editor.selections.length === 1
        );
        const lineIndex = editor?.selection.active.line ?? -1;

        const isListItem = canUpdate
            && isMarkdownListLine(lines, lineIndex);
        const isTable = canUpdate
            && isMarkdownTableLine(lines, lineIndex);

        void vscode.commands.executeCommand(
            'setContext',
            'vsJournal.markdownListItem',
            isListItem
        );
        void vscode.commands.executeCommand(
            'setContext',
            'vsJournal.markdownTable',
            isTable
        );
    };

    const insertMarkdownTable = async (): Promise<void> => {
        const editor = vscode.window.activeTextEditor;
        if (!editor
            || editor.document.languageId !== 'markdown'
            || !isJournalFile(editor.document)
            || !vscode.workspace.getConfiguration('vsJournal')
                .get<boolean>('markdownEditing.enabled', true)
            || editor.selections.length !== 1) {
            return;
        }

        const position = editor.selection.active;
        const lines = editor.document.getText().split(/\r?\n/);
        if (isMarkdownTableLine(lines, position.line)) {
            void vscode.window.showInformationMessage(
                vscode.l10n.t('Cannot insert a table inside an existing table.')
            );
            return;
        }

        const input = await vscode.window.showInputBox({
            prompt: vscode.l10n.t('Enter the number of table columns (1–20).'),
            value: '3',
            validateInput: value => parseMarkdownTableColumnCount(value) === undefined
                ? vscode.l10n.t('Enter a whole number from 1 to 20.')
                : undefined
        });
        if (input === undefined) {
            return;
        }

        const columnCount = parseMarkdownTableColumnCount(input);
        if (columnCount === undefined) {
            return;
        }

        const template = createMarkdownTableTemplate(columnCount);
        const eol = editor.document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
        const insertion = createMarkdownTableInsertion(
            lines[position.line],
            position.character,
            template,
            eol
        );
        const cursorOffset = editor.document.offsetAt(position)
            + insertion.cursorOffset;
        const inserted = await editor.edit(editBuilder => {
            editBuilder.insert(position, insertion.text);
        });
        if (!inserted) {
            return;
        }

        const cursor = editor.document.positionAt(cursorOffset);
        editor.selection = new vscode.Selection(cursor, cursor);
        updateMarkdownListContext(editor);
    };

    setExtensionContext(context);
    const stateService = new StateService(context.globalState);
    await stateService.initialize();
    if (context.extensionMode === vscode.ExtensionMode.Development) {
        stateService.logStateForDevelopment();
    }
    const updateTagSortState = async (
        item: vscode.TreeItem & {
            type?: string;
            stateKey?: string;
            isPersistable?: boolean;
        },
        update: Partial<{
            key: SortKey;
            order: SortOrder;
        }>
    ) => {
        if (
            !item ||
            item.type !== 'tag' ||
            !item.stateKey
        ) {
            return;
        }

        const current = stateService.getSortState(
            item.stateKey,
            item.isPersistable !== false
        );

        await stateService.updateSortState(
            item.stateKey,
            {
                ...current,
                ...update
            },
            item.isPersistable !== false
        );

        tagProvider.refreshView();
    };

    // Restore tag usage history
    const savedTagUsage = stateService.getTagUsage();

    sessionTagUsage.clear();

    for (const [tag, count] of Object.entries(savedTagUsage)) {
        sessionTagUsage.set(tag, count);
    }

    // --- Status Bar ---
    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    context.subscriptions.push(statusBar);

    const updateStatusBar = () => {
        const dir = getAbsoluteJournalDir(getJournalDir());
        if (dir) {
            const shortDir = dir.length > 40 ? '…' + dir.slice(-37) : dir;
            statusBar.text = `VS Journal: ${shortDir}`;
            statusBar.tooltip = dir;
            statusBar.command = 'vsJournal.selectJournalDir';
            statusBar.show();
        } else {
            statusBar.hide();
        }
    };

    // --- File Watcher ---
    let fileWatcher: vscode.FileSystemWatcher | undefined;

    const setupWatcher = (context: vscode.ExtensionContext) => {
        if (fileWatcher) {
            fileWatcher.dispose();
            fileWatcher = undefined;
        }

        const absDir = getAbsoluteJournalDir(getJournalDir());
        if (!absDir) { return; }

        const pattern = new vscode.RelativePattern(absDir, '**');
        fileWatcher = vscode.workspace.createFileSystemWatcher(pattern);

        const onCreate = fileWatcher.onDidCreate(uri => {
            if (!isMarkdownFilePath(uri.fsPath)) {
                return;
            }
            updateSingleFile(uri.fsPath);
            rebuildTree();
        });

        const onChange = fileWatcher.onDidChange(uri => {
            if (!isMarkdownFilePath(uri.fsPath)) {
                return;
            }
            if (isDocumentOpen(uri.fsPath)) { return; }

            updateSingleFile(uri.fsPath);
            rebuildTree();
        });

        const onDelete = fileWatcher.onDidDelete(() => {
            refreshAllData();
            rebuildTree();
        });

        context.subscriptions.push(
            fileWatcher,
            onCreate,
            onChange,
            onDelete
        );
    };

    // --- Tag Tree ---
    tagProvider = new TagTreeProvider(stateService);
    const tagTreeView = vscode.window.createTreeView(
        'VSJournal.TagTree', {
        treeDataProvider: tagProvider,
        showCollapseAll: true,
    });

    tagTreeView.onDidExpandElement(async e => {
        const item = e.element;

        if (!item.stateKey || !item.isPersistable) {
            return;
        }

        // default closed -> opened means save
        if (!item.defaultExpanded) {
            await stateService.addExpandedItem(
                item.stateKey
            );
        } else {
            // default closed -> expanded state removed
            await stateService.removeExpandedItem(
                item.stateKey
            );
        }

        if (item.type === 'section') {
            tagProvider.refreshView();
        }
    });

    tagTreeView.onDidCollapseElement(async e => {
        const item = e.element;

        if (!item.stateKey || !item.isPersistable) {
            return;
        }
        // default opened -> closed means save
        if (item.defaultExpanded) {
            await stateService.addExpandedItem(
                item.stateKey
            );
        } else {
            // default closed -> expanded state removed
            await stateService.removeExpandedItem(
                item.stateKey
            );
        }
        if (item.type === 'section') {
            tagProvider.refreshView();
        }
    });

    const moveMarkdownTableCell = async (
        editor: vscode.TextEditor,
        direction: 1 | -1
    ): Promise<void> => {
        if (!isJournalFile(editor.document)
            || !vscode.workspace.getConfiguration('vsJournal')
                .get<boolean>('markdownEditing.enabled', true)
            || editor.selections.length !== 1) {
            return;
        }

        const document = editor.document;
        const position = editor.selection.active;
        const lines = document.getText().split(/\r?\n/);

        const tableRange = getMarkdownTableRange(
            lines,
            position.line
        );

        if (!tableRange) {
            return;
        }

        const tableLines: number[] = [];

        const isTableDelimiterRow = (lineText: string): boolean => {
            return /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/.test(lineText);
        };
        for (let line = tableRange.startLine;
            line < tableRange.endLine;
            line++) {
            const lineText = lines[line];

            if (!getMarkdownTableCellRanges(lineText).length) {
                continue;
            }

            if (isTableDelimiterRow(lineText)) {
                continue;
            }

            tableLines.push(line);
        }

        const currentLineText = lines[position.line];

        if (isTableDelimiterRow(currentLineText)) {
            const delimiterRanges = getMarkdownTableCellRanges(currentLineText);
            const delimiterCellIndex = getMarkdownTableCellIndex(
                delimiterRanges,
                position.character
            );

            if (direction === 1
                && delimiterCellIndex >= 0
                && delimiterCellIndex === delimiterRanges.length - 1) {
                const newLine = '|'
                    + delimiterRanges.map(() => ' ').join('|')
                    + '|';

                const insertPosition = document.lineAt(position.line).range.end;
                const eol = document.eol === vscode.EndOfLine.CRLF
                    ? '\r\n'
                    : '\n';

                const inserted = await editor.edit(editBuilder => {
                    editBuilder.insert(insertPosition, eol + newLine);
                });

                if (!inserted) {
                    return;
                }

                const newPosition = new vscode.Position(position.line + 1, 1);
                editor.selection = new vscode.Selection(newPosition, newPosition);
            }

            return;
        }
        const target = getMarkdownTableCellPosition(
            lines,
            tableLines,
            position.line,
            position.character,
            direction
        );

        if (!target) {
            if (direction !== 1) {
                return;
            }

            const currentRanges = getMarkdownTableCellRanges(
                lines[position.line]
            );
            const currentCellIndex = getMarkdownTableCellIndex(
                currentRanges,
                position.character
            );
            if (currentCellIndex < 0
                || currentCellIndex !== currentRanges.length - 1) {
                return;
            }

            const newLine = '|'
                + currentRanges.map(() => ' ').join('|')
                + '|';
            const insertPosition = document.lineAt(tableRange.endLine - 1).range.end;
            const eol = document.eol === vscode.EndOfLine.CRLF
                ? '\r\n'
                : '\n';
            const inserted = await editor.edit(editBuilder => {
                editBuilder.insert(insertPosition, eol + newLine);
            });
            if (!inserted) {
                return;
            }

            const newPosition = new vscode.Position(tableRange.endLine, 2);
            editor.selection = new vscode.Selection(newPosition, newPosition);
            return;
        }

        const targetLine = target.lineIndex;
        const targetRanges = getMarkdownTableCellRanges(
            lines[targetLine]
        );

        const targetCell = targetRanges[target.cellIndex];

        if (!targetCell) {
            return;
        }

        const targetPosition = new vscode.Position(
            targetLine,
            targetCell.startCharacter
        );

        editor.selection = new vscode.Selection(
            targetPosition,
            targetPosition
        );
    };

    async function normalizeOrderedListAfterIndent(
        editor: vscode.TextEditor,
        targetLine: number
    ): Promise<void> {
        const lines = editor.document.getText().split(/\r?\n/);
        const renumberEdits = getOrderedListNormalizeEdits(
            lines,
            targetLine
        );

        if (renumberEdits.length === 0) {
            return;
        }

        await editor.edit(editBuilder => {
            for (const edit of renumberEdits) {
                editBuilder.replace(
                    new vscode.Range(
                        edit.line,
                        edit.startCharacter,
                        edit.line,
                        edit.endCharacter
                    ),
                    edit.text
                );
            }
        });
    }

    // --- Command Registration ---
    context.subscriptions.push(
        tagDiagnosticsChannel,
        vscode.commands.registerTextEditorCommand(
            'vsJournal._indentMarkdownListItem',
            async editor => {
                if (!isJournalFile(editor.document)
                    || !vscode.workspace.getConfiguration('vsJournal')
                        .get<boolean>('markdownEditing.enabled', true)) {
                    return;
                }

                console.log('call indent markdown list item.');
                const lineNumber = editor.selection.active.line;
                const lines = editor.document.getText().split(/\r?\n/);
                if (!isMarkdownListLine(lines, lineNumber)) {
                    return;
                }

                const indent = getMarkdownListIndentEdit(
                    editor.document.lineAt(lineNumber).text,
                    typeof editor.options.tabSize === 'number'
                        ? editor.options.tabSize
                        : 4,
                    false
                );
                if (indent) {
                    const wasOrderedListItem = /^[ \t]*(?:>[ \t]*)*\d+[.)][ \t]+/.test(
                        editor.document.lineAt(lineNumber).text
                    );
                    const applied = await editor.edit(editBuilder => {
                        editBuilder.replace(
                            new vscode.Range(
                                lineNumber,
                                indent.startCharacter,
                                lineNumber,
                                indent.endCharacter
                            ),
                            indent.text
                        );
                    });

                    const normalizeTargetLine = getOrderedListNormalizeTargetLine(
                        lineNumber,
                        editor.document.lineCount,
                        'indent'
                    );
                    if (applied && wasOrderedListItem
                        && normalizeTargetLine !== undefined) {
                        await normalizeOrderedListAfterIndent(editor, normalizeTargetLine);
                        const parentTargetLine = lineNumber + 1;
                        if (parentTargetLine < editor.document.lineCount) {
                            const parentEdits = getOrderedListNormalizeEdits(
                                editor.document.getText().split(/\r?\n/),
                                parentTargetLine,
                                true
                            );
                            if (parentEdits.length > 0) {
                                await editor.edit(editBuilder => {
                                    for (const edit of parentEdits) {
                                        editBuilder.replace(new vscode.Range(
                                            edit.line,
                                            edit.startCharacter,
                                            edit.line,
                                            edit.endCharacter
                                        ), edit.text);
                                    }
                                });
                            }
                        }
                    }
                }
            }
        ),
        vscode.commands.registerTextEditorCommand(
            'vsJournal._outdentMarkdownListItem',
            async editor => {
                if (!isJournalFile(editor.document)
                    || !vscode.workspace.getConfiguration('vsJournal')
                        .get<boolean>('markdownEditing.enabled', true)) {
                    return;
                }

                const lineNumber = editor.selection.active.line;
                const lines = editor.document.getText().split(/\r?\n/);
                if (!isMarkdownListLine(lines, lineNumber)) {
                    return;
                }

                const indent = getMarkdownListIndentEdit(
                    editor.document.lineAt(lineNumber).text,
                    typeof editor.options.tabSize === 'number'
                        ? editor.options.tabSize
                        : 4,
                    true
                );
                if (indent) {
                    const linesBeforeOutdent = [...lines];
                    const wasOrderedListItem = /^[ \t]*(?:>[ \t]*)*\d+[.)][ \t]+/.test(
                        editor.document.lineAt(lineNumber).text
                    );
                    const applied = await editor.edit(editBuilder => {
                        editBuilder.replace(
                            new vscode.Range(
                                lineNumber,
                                indent.startCharacter,
                                lineNumber,
                                indent.endCharacter
                            ),
                            indent.text
                        );
                    });

                    const normalizeTargetLine = getOrderedListNormalizeTargetLine(
                        lineNumber,
                        editor.document.lineCount,
                        'outdent'
                    );
                    if (applied && wasOrderedListItem
                        && normalizeTargetLine !== undefined) {
                        const parentEdits = getOrderedListNormalizeEdits(
                            editor.document.getText().split(/\r?\n/),
                            normalizeTargetLine,
                            true
                        );
                        const childEdits = getOrderedListNormalizeEditsAfterOutdent(
                            linesBeforeOutdent,
                            normalizeTargetLine
                        );
                        const renumberEdits = [...parentEdits, ...childEdits];
                        if (renumberEdits.length > 0) {
                            await editor.edit(editBuilder => {
                                for (const edit of renumberEdits) {
                                    editBuilder.replace(
                                        new vscode.Range(
                                            edit.line,
                                            edit.startCharacter,
                                            edit.line,
                                            edit.endCharacter
                                        ),
                                        edit.text
                                    );
                                }
                            });
                        }
                    }
                }
            }
        ),
        vscode.commands.registerTextEditorCommand(
            'vsJournal._nextMarkdownTableCell',
            async editor => {
                await moveMarkdownTableCell(editor, 1);
            }
        ),
        vscode.commands.registerTextEditorCommand(
            'vsJournal._previousMarkdownTableCell',
            async editor => {
                await moveMarkdownTableCell(editor, -1);
            }
        ),
        vscode.commands.registerCommand(
            'vsJournal.insertMarkdownTable',
            insertMarkdownTable
        ),
        vscode.commands.registerCommand(
            'vsJournal.dumpTagDiagnostics',
            () => {
                const lines: string[] = [];
                const write = (line: string) => {
                    lines.push(line);
                };

                const journalDir = getJournalDir();

                const getRelativePath = (filePath: string) => {
                    return path.relative(journalDir, filePath);
                };

                const getExpectedTags = (meta: FileMeta) => {
                    return new Set([
                        ...meta.tags,
                        ...meta.headings.flatMap(heading => heading.tags)
                    ]);
                };

                const fileMetaEntries = [...fileMetaMap.entries()]
                    .sort(([, a], [, b]) =>
                        a.fileName.localeCompare(b.fileName)
                    );

                write('=== VS Journal Diagnostics ===');
                write(`Time: ${new Date().toISOString()}`);
                write(`Journal directory: ${journalDir}`);
                write(`fileMetaMap size: ${fileMetaMap.size}`);
                write(`userTagIndexMap size: ${userTagIndexMap.size}`);
                write('');

                // Dump file metadata.
                write('=== File metadata ===');

                for (const [key, meta] of fileMetaEntries) {
                    write(
                        `${meta.fileName} | ` +
                        `key=${key} | ` +
                        `path=${getRelativePath(meta.filePath)} | ` +
                        `tags=${JSON.stringify([...getExpectedTags(meta)])}`
                    );
                }

                // Dump user tag index and check consistency.
                write('');
                write('=== User tag index ===');

                let duplicateCount = 0;
                let missingFileMetaCount = 0;
                let missingIndexCount = 0;

                const indexedTagsByFile = new Map<string, Set<string>>();

                for (const [tag, indexedFiles] of userTagIndexMap) {
                    write(
                        `TAG ${JSON.stringify(tag)}: ` +
                        `count=${indexedFiles.length}`
                    );

                    const seenFiles = new Set<string>();

                    for (const meta of indexedFiles) {
                        const fileKey = filePathToKey(meta.filePath);

                        if (seenFiles.has(fileKey)) {
                            duplicateCount++;
                            write(
                                `  DUPLICATE: ${getRelativePath(meta.filePath)}`
                            );
                        }

                        seenFiles.add(fileKey);

                        if (!fileMetaMap.has(fileKey)) {
                            missingFileMetaCount++;
                            write(
                                `  MISSING FileMeta: ${getRelativePath(meta.filePath)}`
                            );
                        }

                        const tags = indexedTagsByFile.get(fileKey) ?? new Set<string>();
                        tags.add(tag);
                        indexedTagsByFile.set(fileKey, tags);

                        write(`  ${getRelativePath(meta.filePath)}`);
                    }
                }

                for (const [, meta] of fileMetaEntries) {
                    const fileKey = filePathToKey(meta.filePath);
                    const expectedTags = getExpectedTags(meta);
                    const indexedTags = indexedTagsByFile.get(fileKey) ?? new Set<string>();

                    for (const tag of expectedTags) {
                        if (!indexedTags.has(tag)) {
                            missingIndexCount++;
                            write(
                                `MISSING INDEX: ${getRelativePath(meta.filePath)} | ` +
                                `${JSON.stringify(tag)}`
                            );
                        }
                    }

                    for (const tag of indexedTags) {
                        if (!expectedTags.has(tag)) {
                            write(
                                `UNEXPECTED INDEX: ${getRelativePath(meta.filePath)} | ` +
                                `${JSON.stringify(tag)}`
                            );
                        }
                    }
                }

                write('');
                write('=== Consistency summary ===');
                write(`Duplicate entries: ${duplicateCount}`);
                write(`Missing FileMeta: ${missingFileMetaCount}`);
                write(`Missing index entries: ${missingIndexCount}`);

                // Build a fresh tree from the current index.
                write('');
                write('=== TagHierarchyBuilder comparison ===');

                const builder = new TagHierarchyBuilder();
                const freshResult = builder.build(
                    new Map<string, FileMeta[]>(),
                    userTagIndexMap,
                    new Map<string, FileMeta[]>()
                );

                const freshNodes = formatTagDiagnosticNodes(freshResult.user);
                const providerNodes = formatTagDiagnosticNodes(
                    tagProvider.getUserNodes()
                );

                const allTagPaths = new Set([
                    ...freshNodes.keys(),
                    ...providerNodes.keys()
                ]);

                let treeDifferenceCount = 0;

                for (const tagPath of [...allTagPaths].sort()) {
                    const freshFiles = freshNodes.get(tagPath) ?? new Set<string>();
                    const providerFiles = providerNodes.get(tagPath) ?? new Set<string>();

                    const missingInProvider = [...freshFiles].filter(
                        filePath => !providerFiles.has(filePath)
                    );

                    const extraInProvider = [...providerFiles].filter(
                        filePath => !freshFiles.has(filePath)
                    );

                    if (
                        missingInProvider.length === 0 &&
                        extraInProvider.length === 0
                    ) {
                        continue;
                    }

                    treeDifferenceCount++;

                    write(`TAG ${JSON.stringify(tagPath)}`);

                    for (const filePath of missingInProvider) {
                        write(
                            `  MISSING IN PROVIDER: ${getRelativePath(filePath)}`
                        );
                    }

                    for (const filePath of extraInProvider) {
                        write(
                            `  EXTRA IN PROVIDER: ${getRelativePath(filePath)}`
                        );
                    }
                }

                write('');
                write(`Tree differences: ${treeDifferenceCount}`);

                tagDiagnosticsChannel.clear();
                tagDiagnosticsChannel.appendLine(lines.join('\n'));
                tagDiagnosticsChannel.show(true);
            }
        ),
        vscode.commands.registerCommand('vsJournal.newEntry', async () => {
            await createNewEntry();
        }),
        /*
                vscode.commands.registerCommand('vsJournal.newEntry', async () => {
                    let doc: vscode.TextDocument;
                    let position: vscode.Position;
                    const config = getConfig();
        
                    const fullPath = generateFullPath(new Date(), config);
        
                    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        
                    if (!fs.existsSync(fullPath)) {
                        const config = vscode.workspace.getConfiguration('vsJournal');
                        const enableDateTime = config.get<boolean>('enableDateTime') ?? true;
        
                        let content = '# \n';
                        if (enableDateTime) {
                            const now = new Date();
                            content += `\n_${formatDateString(now)}_ _${formatTimeString(now)}_\n\n`;
                        }
                        fs.writeFileSync(fullPath, content);
                        doc = await vscode.workspace.openTextDocument(fullPath);
                        position = new vscode.Position(0, 2);
                    }
                    else {
                        doc = await vscode.workspace.openTextDocument(fullPath);
                        const lastLine = doc.lineCount - 1;
                        const char = doc.lineAt(lastLine).text.length;
                        position = new vscode.Position(lastLine, char);
                    }
        
                    const editor = await vscode.window.showTextDocument(doc);
                    editor.selection = new vscode.Selection(position, position);
                }),
        */
        vscode.commands.registerCommand(
            'vsJournal.newEntryFromUserTag',
            async (item: {
                type?: string;
                sectionKey?: string;
                node?: TagHierarchyNode | null;
            }) => {
                if (
                    !item ||
                    item.type !== 'tag' ||
                    item.sectionKey !== 'user' ||
                    !item.node
                ) {
                    return;
                }

                await createNewEntry(item.node.path);
            }
        ),

        vscode.commands.registerCommand('vsJournal.previewEntry', async (arg?: unknown) => {
            let filePath: string | undefined;
            let context: PreviewContext | undefined;
            let scrollLine: number | undefined;

            if (typeof arg === 'string') {
                filePath = arg;
                context = { kind: 'file' };
            }
            else if (arg && typeof arg === 'object') {
                filePath = (arg as any).filePath ?? (arg as any).fsPath;
                context = (arg as any).context ?? { kind: 'file' };
                scrollLine = (arg as any).scrollLine;
            }

            const highlight = (arg as any)?.highlight;
            let document: vscode.TextDocument | undefined;

            if (!filePath) {
                const editor = vscode.window.activeTextEditor;
                if (editor) {
                    if (isJournalFile(editor.document)) {
                        filePath = editor.document.uri.fsPath;
                        const lineCount = editor.selection.active.line;
                        setCursorLine(filePath, lineCount);
                    }
                    else {
                        vscode.window.showWarningMessage(
                            vscode.l10n.t('This file is not in the VS Journal directory. Preview is unavailable.')
                        );
                    }
                }
            }
            else {
                // setCursorLine(filePath, 0);
                setCursorLine(filePath, scrollLine ?? 0);
            }

            if (!filePath) {
                return;
            }

            document = await vscode.workspace.openTextDocument(filePath);

            setCurrentDocument(document);
            const column = vscode.ViewColumn.Active;

            const panel = ensurePreviewPanel(column);

            await measure("preview generation", async () => {
                const meta = createFileMeta(filePath);
                const check = checkPreviewLimits([meta]);
                setPreviewState(panel, {
                    files: check.limitedFiles,
                    context,
                    highlight,
                    limitExceeded: check.limitExceeded,
                    message: check.message
                });
                await updatePreviewPanel(panel, check.limitedFiles, {
                    limitExceeded: check.limitExceeded,
                    message: check.message
                });
                requestSyncScroll(panel);
            });
        }),

        vscode.commands.registerCommand('vsJournal.selectJournalDir', async () => {
            const root = getWorkspaceRoot();
            const folderUri = await vscode.window.showOpenDialog({
                canSelectFolders: true,
                defaultUri: root ? vscode.Uri.file(root) : undefined
            });
            if (folderUri?.[0]) {
                await vscode.workspace.getConfiguration('vsJournal')
                    .update('journalDir', folderUri[0].fsPath, vscode.ConfigurationTarget.Global);
            }
        }),

        vscode.commands.registerCommand('vsJournal.previewMultiEntry', async (arg: any) => {

            const node: TagHierarchyNode = arg.node;
            const context: PreviewContext = arg.context;
            const highlight = arg.highlight;
            const filesToPreview = node.files; // Ignore child tags

            if (filesToPreview.length === 0) {
                vscode.window.showInformationMessage(vscode.l10n.t('There are no files for this tag'));
                return;
            }

            const panel = ensurePreviewPanel(vscode.ViewColumn.Active);
            await measure("preview multi entry generation", async () => {
                const check = checkPreviewLimits(filesToPreview);

                setCursorLine(filesToPreview[0].filePath, 0);
                setPreviewState(panel, {
                    files: check.limitedFiles,
                    context,
                    highlight,
                    limitExceeded: check.limitExceeded,
                    message: check.message
                });
                await updatePreviewPanel(panel, check.limitedFiles, {
                    limitExceeded: check.limitExceeded,
                    message: check.message
                });
                requestSyncScroll(panel);
            });
        }),

        vscode.commands.registerCommand('vsJournal.addVirtualTag', async () => {
            const config = vscode.workspace.getConfiguration('vsJournal');
            const caseSensitive = config.get<boolean>('virtualTags.caseSensitive', true);

            const tag = await vscode.window.showInputBox({
                prompt: vscode.l10n.t('Enter virtual tag name')
            });

            if (!tag) {
                return;
            }

            const trimmed = tag.trim();

            if (trimmed.length === 0) {
                return;
            }

            if (virtualTagSet.has(trimmed)) {
                return;
            }

            await measure("index virtual tag", async () => {
                virtualTagSet.add(trimmed);
                const readFileContent = (filePath: string): string => {
                    return readFileEntry(filePath).content;
                };
                for (const meta of fileMetaMap.values()) {
                    indexVirtualTag(
                        meta,
                        readFileContent(meta.filePath),
                        trimmed,
                        caseSensitive
                    );
                }
            });

            // --- Refresh tree ---
            rebuildTree();
        }),

        vscode.commands.registerCommand(
            'vsJournal.sortByTitle',
            async (item) => {
                await updateTagSortState(item, {
                    key: 'title'
                });
            }
        ),

        vscode.commands.registerCommand(
            'vsJournal.sortByCreatedDate',
            async (item) => {
                await updateTagSortState(item, {
                    key: 'ctime'
                });
            }
        ),

        vscode.commands.registerCommand(
            'vsJournal.sortByModifiedDate',
            async (item) => {
                await updateTagSortState(item, {
                    key: 'mtime'
                });
            }
        ),

        vscode.commands.registerCommand(
            'vsJournal.sortAscending',
            async (item) => {
                await updateTagSortState(item, {
                    order: 'asc'
                });
            }
        ),

        vscode.commands.registerCommand(
            'vsJournal.sortDescending',
            async (item) => {
                await updateTagSortState(item, {
                    order: 'desc'
                });
            }
        ),

        vscode.commands.registerCommand('vsJournal.deleteVirtualTag',
            async (
                item: vscode.TreeItem & {
                    node?: TagHierarchyNode;
                }
            ) => {
                if (!item || !item.contextValue?.startsWith('tag:virtual')) {
                    return;
                }
                const node = item.node;
                if (!node) {
                    return;
                }
                if (!virtualTagSet.has(node.name)) {
                    return;
                }

                const config = vscode.workspace.getConfiguration('vsJournal');
                const confirm = config.get<boolean>('confirmDeleteVirtualTag', true);

                if (confirm) {
                    const deleteLabel = vscode.l10n.t('Delete');
                    const result = await vscode.window.showWarningMessage(
                        vscode.l10n.t('Delete this virtual tag?'),
                        { modal: true },
                        deleteLabel
                    );

                    if (result !== deleteLabel) {
                        return;
                    }
                }

                removeVirtualTag(node.name);

                // 3. rebuild UI
                rebuildTree();
            }
        ),

        vscode.commands.registerCommand('vsJournal.deleteFile', async (item) => {
            if (!item || item.type !== 'file' || !item.path) { return; }

            const config = vscode.workspace.getConfiguration('vsJournal');
            const confirm = config.get<boolean>('confirmDeleteFile', true);

            if (confirm) {
                const deleteLabel = vscode.l10n.t('Delete');
                const result = await vscode.window.showWarningMessage(
                    vscode.l10n.t('Delete this file?'),
                    { modal: true },
                    deleteLabel
                );

                if (result !== deleteLabel) { return; }
            }
            const uri = vscode.Uri.file(item.path);
            await deleteNote(uri);
        }),

        vscode.commands.registerCommand(
            'vsJournal.paste',
            async () => {
                const editor = vscode.window.activeTextEditor;

                if (!editor || !isJournalFile(editor.document)) {
                    return;
                }

                const buf = getImageFromClipboard();
                if (!buf) {
                    return;
                }

                const target =
                    createPasteImageTarget(editor);

                fs.writeFileSync(target.filePath, buf);

                await insertLinkMarkdown(
                    editor,
                    target.relativePath,
                    target.fileName,
                    true
                );
            }
        ),

        vscode.commands.registerCommand(
            'vsJournal.insertFile',
            () => handleInsertFileOrDir(false)
        ),

        vscode.commands.registerCommand(
            'vsJournal.insertFolder',
            () => handleInsertFileOrDir(true)
        ),

        // Command to increment tag usage count
        /*
                vscode.commands.registerCommand('vsJournal.incrementTagUsage', (tag: string) => {
                    sessionTagUsage.set(tag, (sessionTagUsage.get(tag) ?? 0) + 1);
                }),
        */
        vscode.commands.registerCommand('vsJournal.incrementTagUsage', async (tag: string) => {
            const count = (sessionTagUsage.get(tag) ?? 0) + 1;

            sessionTagUsage.set(tag, count);

            const savedTagUsage = stateService.getTagUsage();

            savedTagUsage[tag] = count;

            await stateService.updateTagUsage(savedTagUsage);
        }),

        vscode.languages.registerCompletionItemProvider(
            { scheme: 'file', language: 'markdown' },
            {
                provideCompletionItems(document, position) {
                    if (!isJournalFile(document)) { return; }

                    const lines = document.getText().split(/\r?\n/);
                    const lineIndex = position.line;

                    if (!shouldShowCompletionMultiLine(lines, lineIndex)) {
                        return undefined;
                    }

                    const line = lines[lineIndex];
                    const textBefore = line.substring(0, position.character);
                    const current = getCurrentTagAtCursor(textBefore)?.toLowerCase() || "";

                    const items = Array.from(userTagIndexMap.keys()).map(tag => {
                        const item = new vscode.CompletionItem(tag, vscode.CompletionItemKind.Keyword);
                        const lowerTag = tag.toLowerCase();
                        const usage = sessionTagUsage.get(tag) ?? 0;
                        const isPrefix = current && lowerTag.startsWith(current);

                        item.sortText = (isPrefix ? "0" : "1") + String(9999 - usage).padStart(4, "0") + tag.toLowerCase();

                        // Trigger command on selection
                        item.command = {
                            command: 'vsJournal.incrementTagUsage',  // The command name registered above
                            title: 'Increment Tag Usage',           // Optional description
                            arguments: [tag]                        // Arguments passed to the command
                        };

                        return item;
                    });

                    return items;
                }
            },
            '#'
        ),

        vscode.languages.registerCompletionItemProvider(
            { scheme: 'file', language: 'markdown' },
            {
                provideCompletionItems(document, position) {
                    if (!isJournalFile(document)) { return; }

                    const config = vscode.workspace.getConfiguration('vsJournal');
                    if (!config.get<boolean>('markdownEditing.enabled', true)) {
                        return;
                    }

                    const context = getCodeFenceCompletionContext(
                        document.getText().split(/\r?\n/),
                        position.line,
                        position.character
                    );

                    if (!context) {
                        return;
                    }

                    const range = new vscode.Range(
                        position.line,
                        position.character - context.prefix.length,
                        position.line,
                        position.character + (
                            context.kind === 'language'
                                ? context.suffixLength
                                : 0
                        )
                    );

                    if (context.kind === 'language') {
                        return getHighlightLanguageCompletionItems(context.prefix)
                            .map(language => {
                                const item = new vscode.CompletionItem(
                                    language.id,
                                    vscode.CompletionItemKind.Module
                                );
                                item.detail = language.id === language.language
                                    ? vscode.l10n.t('Highlight.js language')
                                    : vscode.l10n.t(
                                        'Alias for {0}',
                                        language.language
                                    );
                                item.filterText = language.id;
                                item.range = range;
                                item.insertText = language.id;
                                return item;
                            });
                    }

                    return CODE_FENCE_OPTION_DEFINITIONS
                        .filter(option => !context.usedOptions.has(option.name))
                        .map(option => {
                            const item = new vscode.CompletionItem(
                                option.name,
                                vscode.CompletionItemKind.EnumMember
                            );
                            item.detail = vscode.l10n.t(
                                'VS Journal code fence option'
                            );
                            item.documentation = new vscode.MarkdownString(
                                vscode.l10n.t(option.description)
                            );
                            item.filterText = option.name;
                            item.range = range;
                            item.insertText = option.name;
                            return item;
                        });
                }
            },
            ' ', '-'
        )
    );

    // Keep legacy command IDs available for existing user keybindings and integrations.
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'vs-journal.newEntry',
            (...args: unknown[]) => vscode.commands.executeCommand(
                'vsJournal.newEntry',
                ...args
            )
        ),
        vscode.commands.registerCommand(
            'vs-journal.newEntryFromUserTag',
            (...args: unknown[]) => vscode.commands.executeCommand(
                'vsJournal.newEntryFromUserTag',
                ...args
            )
        ),
        vscode.commands.registerCommand(
            'vs-journal.previewEntry',
            (...args: unknown[]) => vscode.commands.executeCommand(
                'vsJournal.previewEntry',
                ...args
            )
        ),
        vscode.commands.registerCommand(
            'vs-journal.selectJournalDir',
            (...args: unknown[]) => vscode.commands.executeCommand(
                'vsJournal.selectJournalDir',
                ...args
            )
        ),
        vscode.commands.registerCommand(
            'vs-journal.addVirtualTag',
            (...args: unknown[]) => vscode.commands.executeCommand(
                'vsJournal.addVirtualTag',
                ...args
            )
        )
    );

    // --- Configuration Changes ---
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(async event => {
            if (event.affectsConfiguration('vsJournal.journalDir')) {
                updateJournalFileContext();
                resetVirtualTags();
                sessionTagUsage.clear();

                await stateService.clearTagUsage();
                await stateService.clearSortStates();
                await stateService.clearExpandedItems();

                await performScan();
                setupWatcher(context);
                disposePreviewPanel();
            }
            if (event.affectsConfiguration('vsJournal.autoSave')) {
                autoSaveTimers.forEach(timer => clearTimeout(timer));
                autoSaveTimers.clear();
            }
            if (event.affectsConfiguration('vsJournal.systemTags.visibility')) {
                rebuildTree(); // No re-scan required
            }
            if (event.affectsConfiguration('vsJournal.virtualTags.caseSensitive')) {
                const config = vscode.workspace.getConfiguration('vsJournal');
                const caseSensitive = config.get<boolean>('virtualTags.caseSensitive', true);

                const readFileContent = (filePath: string): string => {
                    return readFileEntry(filePath).content;
                };
                rebuildVirtualTagIndex(fileMetaMap, readFileContent, caseSensitive);
                rebuildTree();
            }
        }),

        vscode.workspace.onDidSaveTextDocument(async document => {
            if (!isJournalFile(document)) {
                return;
            }
            clearAutoSaveTimer(document.uri.fsPath);

            const panel = getCurrentPanel();
            if (panel) {
                cancelScheduledPreviewRefresh(panel, document.uri.fsPath);
            }

            updateSingleFile(document.uri.fsPath);
            rebuildTree();

            if (!panel) { return; }

            const state = getPreviewState(panel);
            if (!state) { return; }

            const meta = createFileMeta(document.uri.fsPath);
            const updatedFiles = state.files.map(f =>
                f.filePath === meta.filePath ? meta : f
            );

            const check = checkPreviewLimits(updatedFiles);

            setPreviewState(panel, {
                files: check.limitedFiles,
                context: state.context,
                highlight: state.highlight,
                limitExceeded: check.limitExceeded,
                message: check.message
            });
            await updatePreviewPanel(panel, check.limitedFiles, {
                limitExceeded: check.limitExceeded,
                message: check.message
            });
        }),

        vscode.workspace.onDidChangeTextDocument(event => {
            if (!isJournalFile(event.document)) { return; }
            scheduleAutoSave(event.document);

            const snapshotKey = event.document.uri.toString();
            const previousText = journalDocumentSnapshots.get(snapshotKey);
            const currentText = event.document.getText();
            const editor = vscode.window.visibleTextEditors.find(
                candidate => candidate.document === event.document
            );
            if (editor && editor === vscode.window.activeTextEditor) {
                updateMarkdownListContext(editor);
            }
            const insertedCharacter = event.contentChanges.length === 1
                ? event.contentChanges[0]
                : undefined;
            if (previousText !== undefined && editor) {
                const previousLines = previousText.split(/\r?\n/);
                const removedOrderedListItem = event.contentChanges.some(change => {
                    if (change.rangeLength <= change.text.length) {
                        return false;
                    }

                    const removedText = previousText.slice(
                        change.rangeOffset,
                        change.rangeOffset + change.rangeLength
                    );
                    if (!/[\r\n]/.test(removedText)) {
                        return false;
                    }

                    const startLine = previousText
                        .slice(0, change.rangeOffset)
                        .split(/\r?\n/).length - 1;
                    const endLine = previousText
                        .slice(0, change.rangeOffset + change.rangeLength)
                        .split(/\r?\n/).length - 1;
                    for (let line = startLine; line <= endLine; line++) {
                        if (isMarkdownListLine(previousLines, line)
                            && /^[ \t]*(?:>[ \t]*)*\d+[.)][ \t]+/.test(previousLines[line])) {
                            return true;
                        }
                    }
                    return false;
                });

                if (removedOrderedListItem
                    && vscode.workspace.getConfiguration('vsJournal')
                        .get<boolean>('markdownEditing.enabled', true)) {
                    const firstChange = event.contentChanges.find(change =>
                        /[\r\n]/.test(previousText.slice(
                            change.rangeOffset,
                            change.rangeOffset + change.rangeLength
                        ))
                    );
                    if (firstChange) {
                        const targetLine = event.document.positionAt(
                            Math.min(firstChange.rangeOffset, currentText.length)
                        ).line;
                        const renumberEdits = getOrderedListNormalizeEdits(
                            currentText.split(/\r?\n/),
                            targetLine
                        );
                        if (renumberEdits.length > 0) {
                            void editor.edit(editBuilder => {
                                for (const edit of renumberEdits) {
                                    editBuilder.replace(
                                        new vscode.Range(
                                            edit.line,
                                            edit.startCharacter,
                                            edit.line,
                                            edit.endCharacter
                                        ),
                                        edit.text
                                    );
                                }
                            });
                        }
                    }
                }
            }

            if (
                editor
                && editor.selections.length === 1
                && insertedCharacter
                && /^\r?\n[ \t]*$/.test(insertedCharacter.text)
            ) {
                const config = vscode.workspace.getConfiguration('vsJournal');
                if (config.get<boolean>('markdownEditing.enabled', true)) {
                    const position = event.document.positionAt(
                        insertedCharacter.rangeOffset + insertedCharacter.text.length
                    );
                    const previousLine = position.line > 0
                        ? event.document.lineAt(position.line - 1).text
                        : '';
                    const isListOrQuoteLine =
                        /^[ \t]*(?:>[ \t]*)*(?:[-+*]|\d+[.)])[ \t]+/.test(previousLine)
                        || /^[ \t]*(?:>[ \t]*)+/.test(previousLine);
                    const lines = event.document.getText().split(/\r?\n/);
                    const changeOffset = insertedCharacter.rangeOffset;
                    const originalPosition = previousText === undefined
                        ? undefined
                        : event.document.validatePosition(
                            event.document.positionAt(changeOffset)
                        );
                    const originalLine = previousText === undefined
                        ? position.line - 1
                        : previousText.slice(0, changeOffset)
                            .split(/\r?\n/).length - 1;
                    const tableEnterLines = previousText === undefined
                        ? lines
                        : previousText.split(/\r?\n/);
                    const enterResult = getMarkdownTableEnterResult(
                        tableEnterLines,
                        originalLine,
                        originalPosition?.character ?? Math.max(0, position.character - 1),
                        event.document.eol === vscode.EndOfLine.CRLF
                            ? '\r\n'
                            : '\n'
                    ) ?? (isListOrQuoteLine
                        ? getMarkdownEnterResult(lines, position.line)
                        : undefined);

                    if (enterResult) {
                        const tableResult = getMarkdownTableEnterResult(
                            tableEnterLines,
                            originalLine,
                            originalPosition?.character
                                ?? Math.max(0, position.character - 1),
                            event.document.eol === vscode.EndOfLine.CRLF
                                ? '\r\n'
                                : '\n'
                        );
                        const editPromise = editor.edit(editBuilder => {
                            if (tableResult && previousText !== undefined) {
                                const originalLineText = tableEnterLines[originalLine];
                                const nextLine = event.document.lineAt(position.line);
                                const emptyRow = tableResult.edits[0].text
                                    .replace(/\r?\n$/, '');
                                const eol = event.document.eol === vscode.EndOfLine.CRLF
                                    ? '\r\n'
                                    : '\n';
                                const isHeader = originalLine === getMarkdownTableRange(
                                    tableEnterLines,
                                    originalLine
                                )?.startLine;
                                const replacementText = isHeader
                                    ? `${originalLineText}${eol}${tableEnterLines[originalLine + 1]}${eol}${emptyRow}`
                                    : `${originalLineText}${eol}${emptyRow}`;
                                editBuilder.replace(
                                    new vscode.Range(
                                        originalLine,
                                        0,
                                        position.line,
                                        nextLine.text.length
                                    ),
                                    replacementText
                                );
                            } else {
                                for (const edit of enterResult.edits) {
                                    editBuilder.replace(
                                        new vscode.Range(
                                            edit.line,
                                            edit.startCharacter,
                                            edit.line,
                                            edit.endCharacter
                                        ),
                                        edit.text
                                    );
                                }
                            }
                        });
                        void editPromise.then(applied => {
                            if (applied && editor.document === event.document) {
                                const cursor = tableResult && previousText !== undefined
                                    ? new vscode.Position(
                                        tableResult.cursorLine,
                                        tableResult.cursorCharacter
                                    )
                                    : new vscode.Position(
                                        enterResult.cursorLine,
                                        enterResult.cursorCharacter
                                    );
                                editor.selection = new vscode.Selection(cursor, cursor);
                            }
                        });
                    }
                }
            }

            if (
                editor
                && editor.selections.length === 1
                && insertedCharacter
                && /^[a-z0-9]$/i.test(insertedCharacter.text)
            ) {
                const position = event.document.positionAt(
                    insertedCharacter.rangeOffset + insertedCharacter.text.length
                );
                const currentLine = event.document.lineAt(position.line).text;

                if (/^ {0,3}(`{3,}|~{3,})/.test(currentLine)) {
                    const config = vscode.workspace.getConfiguration('vsJournal');
                    if (config.get<boolean>('markdownEditing.enabled', true)) {
                        const completionContext = getCodeFenceCompletionContext(
                            event.document.getText().split(/\r?\n/),
                            position.line,
                            position.character
                        );

                        if (
                            completionContext?.kind === 'language'
                            && completionContext.prefix.length === 1
                        ) {
                            void vscode.commands.executeCommand(
                                'editor.action.triggerSuggest'
                            );
                        }
                    }
                }
            }

            journalDocumentSnapshots.set(snapshotKey, currentText);
            const panel = getCurrentPanel();
            if (panel?.visible) {
                schedulePreviewRefresh(panel, event.document.uri.fsPath);
            }
        }),

        vscode.workspace.onDidOpenTextDocument(document => {
            updateJournalFileContext();
            if (isJournalFile(document)) {
                journalDocumentSnapshots.set(document.uri.toString(), document.getText());
            }
        }),

        vscode.workspace.onDidCloseTextDocument(document => {
            updateJournalFileContext();
            journalDocumentSnapshots.delete(document.uri.toString());
            clearCursorLine(document.uri.fsPath);
            clearAutoSaveTimer(document.uri.fsPath);

            const panel = getCurrentPanel();
            if (panel) {
                schedulePreviewRefresh(panel, document.uri.fsPath);
            }
        })
    );

    context.subscriptions.push(
        vscode.window.onDidChangeActiveColorTheme((theme) => {
            notifyThemeChanged();
        }),

        vscode.window.onDidChangeTextEditorSelection((e) => {
            updateMarkdownListContext(e.textEditor);
            const filePath = e.textEditor.document.uri.fsPath;
            const line = e.selections?.[0]?.active.line ?? 0;

            if (!isJournalFile(e.textEditor.document)) {
                return;
            }

            setCursorLine(filePath, line);
        }),
        vscode.window.onDidChangeActiveTextEditor(editor => {
            updateJournalFileContext();
            updateMarkdownListContext(editor);
        }),
        vscode.workspace.onDidRenameFiles(() => {
            updateJournalFileContext();
        }),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('vsJournal.markdownEditing.enabled')) {
                updateMarkdownListContext();
            }
        })
    );
    updateJournalFileContext();
    updateMarkdownListContext();

    // --- Initial Scan ---
    const performScan = async () => {
        tagProvider.setScanning(true);
        await new Promise(resolve => setTimeout(resolve, 0)); // Crucial to allow UI to update
        updateStatusBar();

        await refreshAllData();
        // await new Promise(r => setTimeout(r, 10000)); // Intentional delay

        const result = rebuildTree();
        const existingTagStateKeys = new Set<string>();

        const collectTagStateKeys = (
            nodes: TagHierarchyNode[],
            sectionKey: string
        ): void => {
            for (const node of nodes) {
                existingTagStateKeys.add(
                    `tag:${sectionKey}:${node.path}`
                );

                collectTagStateKeys(
                    Array.from(node.children.values()),
                    sectionKey
                );
            }
        };

        collectTagStateKeys(result.system, 'system');
        collectTagStateKeys(result.user, 'user');

        await stateService.cleanupExpandedTagItems(existingTagStateKeys);
        await stateService.cleanupSortStates(existingTagStateKeys);

        tagProvider.setScanning(false);
        updateStatusBar();
    };

    await performScan();
    setupWatcher(context);
}

export function isJournalFile(document: vscode.TextDocument, absJournalDir?: string): boolean {
    const journalDir = absJournalDir ?? getAbsoluteJournalDir(getJournalDir());
    if (!journalDir) {
        return false;
    }
    const rel = path.relative(journalDir, document.uri.fsPath);
    return !rel.startsWith('..') && !path.isAbsolute(rel) && document.uri.fsPath.toLowerCase().endsWith('.md');
}

export function isDocumentOpen(filePath: string): boolean {
    const fileKey = filePathToKey(filePath);

    return vscode.workspace.textDocuments.some(
        document => filePathToKey(document.uri.fsPath) === fileKey
    );
}

const autoSaveTimers = new Map<string, NodeJS.Timeout>();

function clearAutoSaveTimer(filePath: string) {
    const timer = autoSaveTimers.get(filePath);
    if (!timer) {
        return;
    }

    clearTimeout(timer);
    autoSaveTimers.delete(filePath);
}

function scheduleAutoSave(document: vscode.TextDocument) {
    const delay = vscode.workspace.getConfiguration('vsJournal').get<number>('autoSave') ?? 800;
    if (delay === 0) {
        return; // Auto-save is disabled
    }

    const filePath = document.uri.fsPath;
    if (autoSaveTimers.has(filePath)) {
        clearTimeout(autoSaveTimers.get(filePath)!);
    }

    const timer = setTimeout(async () => {
        autoSaveTimers.delete(filePath);
        await saveDocument(document);
    }, delay);

    autoSaveTimers.set(filePath, timer);
}

async function saveDocument(document: vscode.TextDocument) {
    try {
        await document.save();
    } catch (e) {
        console.error('Auto-save failed:', e);
    }
}

export function deactivate() { }
