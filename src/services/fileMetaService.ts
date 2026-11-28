import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { FileMeta, HeadingMeta } from '../models/FileMeta';
import { CodeBlockTracker, extractTags, parseHeading } from './tagLogic';

export function createFileMeta(
    filePath: string,
    content?: string,
    stats?: fs.Stats
): FileMeta {
    let ctime = 0;
    let mtime = 0;
    let size = 0;

    // --- Ensure content ---
    if (!content) {
        content = fs.readFileSync(filePath, 'utf-8');
    }

    // --- Ensure stats ---
    if (!stats) {
        try {
            stats = fs.statSync(filePath);
        } catch {
            // Fallback for test environment (no real file)
            stats = {
                ctimeMs: 0,
                mtimeMs: 0,
                size: content.length
            } as fs.Stats;
        }
    }

    if (stats) {
        ctime = stats.birthtimeMs;
        mtime = stats.mtimeMs;
        size = stats.size;
    }

    // --- 1. File name ---
    const fileName = path.basename(filePath);

    // --- 2. Split lines ---
    const lines = content.split(/\r?\n/);

    // --- 3. Extract title ---
    let title = fileName;

    for (const line of lines) {
        const trimmed = line.trim();

        if (trimmed.length === 0) {
            continue;
        }

        if (trimmed.startsWith('# ')) {
            title = trimmed.substring(2).trim();
        }

        break;
    }

    // --- 4. Extract tags ---
    const tags: string[] = [];
    const tracker = new CodeBlockTracker();

    for (const line of lines) {
        if (!tracker.processLine(line)) {
            continue;
        }

        const extracted = extractTags(line.trim());

        if (extracted.length > 0) {
            tags.push(...extracted);
        }
    }
    const uniqueTags = [...new Set(tags)];
    const headings: HeadingMeta[] = [];
    const headingTracker = new CodeBlockTracker();

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!headingTracker.processLine(line)) {
            continue;
        }

        const heading = parseHeading(line, i);
        if (heading) {
            headings.push(heading);
        }
    }

    // --- 5. Return ---
    return {
        filePath,
        fileName,
        title,
        tags: uniqueTags,
        headings,
        ctime,
        mtime,
        size
    };
}

export type DeleteNoteOperations = {
    moveToTrash: () => Thenable<void>;
    confirmPermanentDelete: () => Thenable<boolean>;
    deletePermanently: () => Thenable<void>;
};

export async function deleteNote(
    uri: vscode.Uri,
    operations?: DeleteNoteOperations
): Promise<boolean> {
    const moveToTrash = operations?.moveToTrash
        ?? (() => vscode.workspace.fs.delete(uri, { useTrash: true }));
    const confirmPermanentDelete = operations?.confirmPermanentDelete
        ?? (async () => {
            const deleteLabel = vscode.l10n.t('Delete Permanently');
            const result = await vscode.window.showWarningMessage(
                vscode.l10n.t('Failed to move file to trash. Delete permanently?'),
                { modal: true },
                deleteLabel
            );

            return result === deleteLabel;
        });
    const deletePermanently = operations?.deletePermanently
        ?? (() => vscode.workspace.fs.delete(uri, { useTrash: false }));

    try {
        await moveToTrash();
        return true;
    } catch (err) {
        if (!(await confirmPermanentDelete())) {
            return false;
        }

        await deletePermanently();
        return true;
    }
}
