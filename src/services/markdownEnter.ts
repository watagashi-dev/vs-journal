import MarkdownIt from 'markdown-it';
import {
    getMarkdownTableCellIndex,
    getMarkdownTableCellRanges,
    getMarkdownTableRange
} from './markdownTable';

export type MarkdownEnterEdit = {
    line: number;
    startCharacter: number;
    endCharacter: number;
    text: string;
};

export type MarkdownEnterResult = {
    edits: MarkdownEnterEdit[];
    cursorLine: number;
    cursorCharacter: number;
};

export function getOrderedListNormalizeTargetLine(
    lineNumber: number,
    lineCount: number,
    operation: 'indent' | 'outdent'
): number | undefined {
    if (operation === 'outdent') {
        return lineNumber < lineCount ? lineNumber : undefined;
    }

    return lineNumber < lineCount ? lineNumber : undefined;
}

type OpenFence = {
    marker: string;
    length: number;
};

const markdownParser = new MarkdownIt();

function getOrderedListRenumberEdits(
    lines: readonly string[],
    lineIndex: number,
    continuation: string,
    insertedNumber: string
): MarkdownEnterEdit[] {
    const simulatedLines = [...lines];
    simulatedLines[lineIndex] = `${continuation}${simulatedLines[lineIndex]}`;
    const tokens = markdownParser.parse(simulatedLines.join('\n'), {});
    const listToken = tokens
        .filter(token => token.type === 'ordered_list_open'
            && token.map
            && token.map[0] <= lineIndex
            && lineIndex < token.map[1])
        .sort((left, right) => right.level - left.level)[0];

    if (!listToken?.map) {
        return [];
    }

    let nextNumber = BigInt(insertedNumber) + 1n;
    const edits: MarkdownEnterEdit[] = [];
    for (const token of tokens) {
        if (token.type !== 'list_item_open'
            || token.level !== listToken.level + 1
            || !token.map
            || token.map[0] <= lineIndex
            || token.map[0] >= listToken.map[1]) {
            continue;
        }

        const itemLine = token.map[0];
        const markerMatch = lines[itemLine].match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);
        if (!markerMatch) {
            continue;
        }

        const digitStart = markerMatch[1].length;
        edits.push({
            line: itemLine,
            startCharacter: digitStart,
            endCharacter: digitStart + markerMatch[2].length,
            text: nextNumber.toString().padStart(markerMatch[2].length, '0')
        });
        nextNumber++;
    }

    return edits;
}

function getOrderedListRenumberEditsAfterRemoval(
    lines: readonly string[],
    removedLineIndex: number,
    firstNumber: string
): MarkdownEnterEdit[] {
    const tokens = markdownParser.parse(lines.join('\n'), {});
    const listToken = tokens
        .filter(token => token.type === 'ordered_list_open'
            && token.map
            && token.map[0] <= removedLineIndex
            && removedLineIndex < token.map[1])
        .sort((left, right) => right.level - left.level)[0];

    if (!listToken?.map) {
        return [];
    }

    let nextNumber = BigInt(firstNumber);
    const edits: MarkdownEnterEdit[] = [];
    for (const token of tokens) {
        if (token.type !== 'list_item_open'
            || token.level !== listToken.level + 1
            || !token.map
            || token.map[0] <= removedLineIndex
            || token.map[0] >= listToken.map[1]) {
            continue;
        }

        const itemLine = token.map[0];
        const markerMatch = lines[itemLine].match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);
        if (!markerMatch) {
            continue;
        }

        const digitStart = markerMatch[1].length;
        edits.push({
            line: itemLine,
            startCharacter: digitStart,
            endCharacter: digitStart + markerMatch[2].length,
            text: nextNumber.toString().padStart(markerMatch[2].length, '0')
        });
        nextNumber++;
    }

    return edits;
}

export function getOrderedListNormalizeEdits(
    lines: readonly string[],
    targetLine: number,
    preferOuterList = false
): MarkdownEnterEdit[] {
    const tokens = markdownParser.parse(lines.join('\n'), {});
    const listToken = tokens
        .filter(token => token.type === 'ordered_list_open'
            && token.map
            && token.map[0] <= targetLine
            && targetLine < token.map[1])
        .sort((left, right) => preferOuterList
            ? left.level - right.level
            : right.level - left.level)[0];

    if (!listToken?.map) {
        return [];
    }

    const listTokenIndex = tokens.indexOf(listToken);
    const listCloseIndex = tokens.findIndex((token, index) =>
        index > listTokenIndex
        && token.type === 'ordered_list_close'
        && token.level === listToken.level
    );
    const siblingItems = tokens.slice(listTokenIndex + 1, listCloseIndex)
        .filter(token => token.type === 'list_item_open'
            && token.level === listToken.level + 1
            && token.map);
    const firstLine = siblingItems[0]?.map?.[0];
    const firstMarker = firstLine === undefined
        ? undefined
        : lines[firstLine].match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);
    if (!firstMarker) {
        return [];
    }

    let nextNumber = BigInt(firstMarker[2]);
    const edits: MarkdownEnterEdit[] = [];
    for (const token of siblingItems) {
        const itemLine = token.map?.[0];
        if (itemLine === undefined) {
            continue;
        }

        const markerMatch = lines[itemLine].match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);
        if (!markerMatch) {
            continue;
        }

        const nextText = nextNumber.toString().padStart(markerMatch[2].length, '0');
        if (markerMatch[2] !== nextText) {
            const digitStart = markerMatch[1].length;
            edits.push({
                line: itemLine,
                startCharacter: digitStart,
                endCharacter: digitStart + markerMatch[2].length,
                text: nextText
            });
        }
        nextNumber++;
    }

    return edits;
}

export function getOrderedListNormalizeEditsAfterOutdent(
    linesBeforeOutdent: readonly string[],
    targetLine: number
): MarkdownEnterEdit[] {
    const tokens = markdownParser.parse(linesBeforeOutdent.join('\n'), {});
    const listToken = tokens
        .filter(token => token.type === 'ordered_list_open'
            && token.map
            && token.map[0] <= targetLine
            && targetLine < token.map[1])
        .sort((left, right) => right.level - left.level)[0];

    if (!listToken?.map) {
        return [];
    }

    const listTokenIndex = tokens.indexOf(listToken);
    const listCloseIndex = tokens.findIndex((token, index) =>
        index > listTokenIndex
        && token.type === 'ordered_list_close'
        && token.level === listToken.level
    );
    const siblingItems = tokens.slice(listTokenIndex + 1, listCloseIndex)
        .filter(token => token.type === 'list_item_open'
            && token.level === listToken.level + 1
            && token.map);
    const targetIndex = siblingItems.findIndex(token =>
        token.map?.[0] === targetLine
    );
    const targetMarker = linesBeforeOutdent[targetLine]
        ?.match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);

    if (targetIndex < 0 || !targetMarker) {
        return [];
    }

    let nextNumber = BigInt(targetMarker[2]);
    const edits: MarkdownEnterEdit[] = [];
    for (const token of siblingItems.slice(targetIndex + 1)) {
        const itemLine = token.map?.[0];
        if (itemLine === undefined) {
            continue;
        }

        const markerMatch = linesBeforeOutdent[itemLine]
            .match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);
        if (!markerMatch) {
            continue;
        }

        const nextText = nextNumber.toString().padStart(markerMatch[2].length, '0');
        if (markerMatch[2] !== nextText) {
            const digitStart = markerMatch[1].length;
            edits.push({
                line: itemLine,
                startCharacter: digitStart,
                endCharacter: digitStart + markerMatch[2].length,
                text: nextText
            });
        }
        nextNumber++;
    }

    return edits;
}

export function isMarkdownListLine(lines: readonly string[], lineIndex: number): boolean {
    if (lineIndex < 0 || lineIndex >= lines.length || isInsideCodeFence(lines, lineIndex)) {
        return false;
    }

    if (!/^[ \t]*(?:>[ \t]*)*(?:[-+*]|\d+[.)])[ \t]+/.test(lines[lineIndex])) {
        return false;
    }

    return markdownParser.parse(lines.join('\n'), {}).some(token =>
        token.type === 'list_item_open'
        && token.map !== null
        && token.map !== undefined
        && token.map[0] === lineIndex
    );
}

export function getMarkdownListIndentEdit(
    line: string,
    tabSize: number,
    outdent: boolean
): { startCharacter: number; endCharacter: number; text: string } | undefined {
    if (!Number.isInteger(tabSize) || tabSize < 1) {
        return undefined;
    }

    const orderedMarker = line.match(/^([ \t]*(?:>[ \t]*)*)(\d+)([.)])(?=[ \t])/);
    if (!outdent && orderedMarker) {
        const markerEnd = orderedMarker[1].length + orderedMarker[2].length;
        return {
            startCharacter: 0,
            endCharacter: markerEnd,
            text: `${' '.repeat(tabSize)}${orderedMarker[1]}1`
        };
    }

    const leadingSpaces = line.match(/^ */)?.[0].length ?? 0;
    if (outdent) {
        if (leadingSpaces === 0) {
            return undefined;
        }

        const removed = Math.min(tabSize, leadingSpaces);
        return {
            startCharacter: 0,
            endCharacter: removed,
            text: ''
        };
    }

    return {
        startCharacter: 0,
        endCharacter: 0,
        text: ' '.repeat(tabSize)
    };
}

function isInsideCodeFence(lines: readonly string[], lineIndex: number): boolean {
    let openFence: OpenFence | undefined;

    for (let index = 0; index < lineIndex; index++) {
        const fenceMatch = lines[index].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
        if (!fenceMatch) {
            continue;
        }

        if (!openFence) {
            openFence = {
                marker: fenceMatch[1][0],
                length: fenceMatch[1].length
            };
            continue;
        }

        if (
            fenceMatch[1][0] === openFence.marker
            && fenceMatch[1].length >= openFence.length
            && /^\s*$/.test(fenceMatch[2])
        ) {
            openFence = undefined;
        }
    }

    return openFence !== undefined;
}

function createExitResult(
    previousLine: string,
    lineIndex: number,
    currentLine: string
): MarkdownEnterResult {
    const currentIndent = currentLine.match(/^[ \t]*/)?.[0].length ?? 0;

    return {
        edits: [
            {
                line: lineIndex - 1,
                startCharacter: 0,
                endCharacter: previousLine.length,
                text: ''
            },
            {
                line: lineIndex,
                startCharacter: 0,
                endCharacter: currentIndent,
                text: ''
            }
        ],
        cursorLine: lineIndex,
        cursorCharacter: 0
    };
}

export function getMarkdownEnterResult(
    lines: readonly string[],
    lineIndex: number
): MarkdownEnterResult | undefined {
    if (lineIndex <= 0 || lineIndex >= lines.length) {
        return undefined;
    }

    if (isInsideCodeFence(lines, lineIndex)) {
        return undefined;
    }

    const previousLine = lines[lineIndex - 1];
    const currentLine = lines[lineIndex];
    const quotePrefix = previousLine.match(/^[ \t]*(?:>[ \t]*)+/)?.[0] ?? '';
    const listLine = previousLine.slice(quotePrefix.length);
    const listIndent = listLine.match(/^[ \t]*/)?.[0] ?? '';
    const listMatch = listLine.slice(listIndent.length)
        .match(/^([-+*]|\d+[.)])[ \t]+(.*)$/);
    const currentIndent = currentLine.match(/^[ \t]*/)?.[0].length ?? 0;

    if (listMatch) {
        const marker = listMatch[1];
        const checkboxMatch = listMatch[2].match(
            /^\[[ xX]\](?:[ \t]+|$)(.*)$/
        );
        const content = checkboxMatch ? checkboxMatch[1] : listMatch[2];
        const isEmptyItem = content.trim().length === 0
            && currentLine.trim().length === 0;

        if (isEmptyItem) {
            const exitResult = createExitResult(previousLine, lineIndex, currentLine);
            if (/^\d/.test(marker)) {
                exitResult.edits.push(...getOrderedListRenumberEditsAfterRemoval(
                    lines,
                    lineIndex - 1,
                    marker.match(/^\d+/)?.[0] ?? '1'
                ));
            }
            return exitResult;
        }

        const nextMarker = /^\d/.test(marker)
            ? marker.replace(/^\d+/, digits =>
                String(Number(digits) + 1).padStart(digits.length, '0')
            )
            : marker;
        const continuation = `${quotePrefix}${listIndent}${nextMarker} ${checkboxMatch ? '[ ] ' : ''}`;

        const edits: MarkdownEnterEdit[] = [{
            line: lineIndex,
            startCharacter: 0,
            endCharacter: currentIndent,
            text: continuation
        }];
        if (/^\d/.test(marker)) {
            edits.push(...getOrderedListRenumberEdits(
                lines,
                lineIndex,
                continuation,
                nextMarker.match(/^\d+/)?.[0] ?? '1'
            ));
        }

        return {
            edits,
            cursorLine: lineIndex,
            cursorCharacter: continuation.length
        };
    }

    if (quotePrefix) {
        const quoteContent = previousLine.slice(quotePrefix.length);
        const isEmptyQuote = quoteContent.trim().length === 0
            && currentLine.trim().length === 0;

        if (isEmptyQuote) {
            return createExitResult(previousLine, lineIndex, currentLine);
        }

        return {
            edits: [{
                line: lineIndex,
                startCharacter: 0,
                endCharacter: currentIndent,
                text: quotePrefix
            }],
            cursorLine: lineIndex,
            cursorCharacter: quotePrefix.length
        };
    }

    return undefined;
}

export function getMarkdownTableEnterResult(
    lines: readonly string[],
    lineIndex: number,
    character: number,
    eol = '\n'
): MarkdownEnterResult | undefined {
    const tableRange = getMarkdownTableRange(lines, lineIndex);
    if (!tableRange) {
        return undefined;
    }

    const line = lines[lineIndex];
    if (/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/.test(line)) {
        return undefined;
    }

    const ranges = getMarkdownTableCellRanges(line);
    const isHeader = lineIndex === tableRange.startLine;
    const isAtLineEnd = character >= line.trimEnd().length;
    const isLastTableRow = lineIndex === tableRange.endLine - 1;
    if (!isHeader && isLastTableRow && isAtLineEnd) {
        return undefined;
    }

    const cellIndex = isAtLineEnd
        ? 0
        : getMarkdownTableCellIndex(ranges, character);
    if (cellIndex < 0) {
        return undefined;
    }

    const insertionLine = isHeader ? lineIndex + 2 : lineIndex + 1;

    const columnCount = ranges.length;
    const hasOuterPipes = /^\s*\|/.test(line)
        && /\|\s*$/.test(line);
    const emptyRow = hasOuterPipes
        ? `|${Array.from({ length: columnCount }, () => ' ').join('|')}|`
        : Array.from({ length: columnCount }, () => ' ').join(' | ');

    return {
        edits: [{
            line: insertionLine,
            startCharacter: 0,
            endCharacter: 0,
            text: `${emptyRow}${eol}`
        }],
        cursorLine: insertionLine,
        cursorCharacter: hasOuterPipes
            ? 2 + cellIndex * 2
            : (cellIndex === 0 ? 0 : 3 + (cellIndex - 1) * 4)
    };
}

