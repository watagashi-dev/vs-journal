import * as vscode from 'vscode';

export function parseMarkdownTableColumnCount(value: string): number | undefined {
    const normalized = value.trim();
    if (!normalized) {
        return 3;
    }

    if (!/^\d+$/.test(normalized)) {
        return undefined;
    }

    const count = Number(normalized);
    return count >= 1 && count <= 20 ? count : undefined;
}

export function createMarkdownTableTemplate(columnCount: number): string {
    const emptyRow = `|${' |'.repeat(columnCount)}`;
    const delimiterRow = `|${' - |'.repeat(columnCount)}`;
    return `${emptyRow}\n${delimiterRow}\n${emptyRow}`;
}

export function createMarkdownTableInsertion(
    lineText: string,
    character: number,
    template: string,
    eol: string
): { text: string; cursorOffset: number } {
    const before = lineText.slice(0, character);
    const after = lineText.slice(character);
    const prefix = before.trim().length > 0 ? eol : '';
    const suffix = after.trim().length > 0 ? eol : '';
    const normalizedTemplate = template.replace(/\r?\n/g, eol);
    const text = `${prefix}${normalizedTemplate}${suffix}`;
    const cursorOffset = prefix.length + 2;
    return { text, cursorOffset };
}

