
import MarkdownIt from 'markdown-it';

const markdownParser = new MarkdownIt();

export type MarkdownTableRange = {
    startLine: number;
    endLine: number;
};

export function getMarkdownTableRange(
    lines: readonly string[],
    lineIndex: number
): MarkdownTableRange | undefined {
    if (lineIndex < 0 || lineIndex >= lines.length) {
        return undefined;
    }

    const tokens = markdownParser.parse(lines.join('\n'), {});

    const tableToken = tokens.find(token =>
        token.type === 'table_open'
        && token.map !== null
        && token.map !== undefined
        && token.map[0] <= lineIndex
        && lineIndex < token.map[1]
    );

    if (!tableToken?.map) {
        return undefined;
    }

    return {
        startLine: tableToken.map[0],
        endLine: tableToken.map[1]
    };
}

export function isMarkdownTableLine(
    lines: readonly string[],
    lineIndex: number
): boolean {
    return getMarkdownTableRange(lines, lineIndex) !== undefined;
}

export type MarkdownTableCellRange = {
    startCharacter: number;
    endCharacter: number;
};

export function getMarkdownTableCellRanges(
    lineText: string
): MarkdownTableCellRange[] {
    const separators: number[] = [];
    let codeFenceLength = 0;

    for (let i = 0; i < lineText.length; i++) {
        const char = lineText[i];

        if (char === '`') {
            let length = 1;
            while (lineText[i + length] === '`') {
                length++;
            }

            if (codeFenceLength === 0) {
                codeFenceLength = length;
            } else if (codeFenceLength === length) {
                codeFenceLength = 0;
            }

            i += length - 1;
            continue;
        }

        if (char !== '|' || codeFenceLength > 0) {
            continue;
        }

        let backslashCount = 0;
        for (let j = i - 1; j >= 0 && lineText[j] === '\\'; j--) {
            backslashCount++;
        }

        if (backslashCount % 2 === 0) {
            separators.push(i);
        }
    }

    if (separators.length === 0) {
        return [];
    }

    const ranges: MarkdownTableCellRange[] = [];

    for (let i = 0; i < separators.length - 1; i++) {
        let startCharacter = separators[i] + 1;
        let endCharacter = separators[i + 1];

        while (startCharacter < endCharacter
            && /\s/.test(lineText[startCharacter])) {
            startCharacter++;
        }

        while (endCharacter > startCharacter
            && /\s/.test(lineText[endCharacter - 1])) {
            endCharacter--;
        }

        ranges.push({ startCharacter, endCharacter });
    }

    if (separators[0] > 0) {
        let startCharacter = 0;
        let endCharacter = separators[0];

        while (startCharacter < endCharacter
            && /\s/.test(lineText[startCharacter])) {
            startCharacter++;
        }

        while (endCharacter > startCharacter
            && /\s/.test(lineText[endCharacter - 1])) {
            endCharacter--;
        }

        ranges.unshift({ startCharacter, endCharacter });
    }

    if (separators[separators.length - 1] < lineText.length - 1) {
        let startCharacter = separators[separators.length - 1] + 1;
        let endCharacter = lineText.length;

        while (startCharacter < endCharacter
            && /\s/.test(lineText[startCharacter])) {
            startCharacter++;
        }

        while (endCharacter > startCharacter
            && /\s/.test(lineText[endCharacter - 1])) {
            endCharacter--;
        }

        ranges.push({ startCharacter, endCharacter });
    }

    return ranges;
}


export function getMarkdownTableCellIndex(
    cellRanges: readonly MarkdownTableCellRange[],
    character: number
): number {
    for (let i = 0; i < cellRanges.length; i++) {
        const range = cellRanges[i];

        if (character >= range.startCharacter
            && character <= range.endCharacter) {
            return i;
        }
    }

    if (character < cellRanges[0]?.startCharacter) {
        return 0;
    }

    if (character > cellRanges[cellRanges.length - 1]?.endCharacter) {
        return cellRanges.length - 1;
    }

    for (let i = 0; i < cellRanges.length - 1; i++) {
        if (character > cellRanges[i].endCharacter
            && character < cellRanges[i + 1].startCharacter) {
            return i + 1;
        }
    }

    return -1;
}

export type MarkdownTableCellPosition = {
    lineIndex: number;
    cellIndex: number;
};

export function getMarkdownTableCellPosition(
    lines: readonly string[],
    tableLines: readonly number[],
    lineIndex: number,
    character: number,
    direction: 1 | -1
): MarkdownTableCellPosition | undefined {
    const currentLineIndex = tableLines.indexOf(lineIndex);
    if (currentLineIndex < 0) {
        return undefined;
    }

    const currentRanges = getMarkdownTableCellRanges(lines[lineIndex]);
    let currentCellIndex = getMarkdownTableCellIndex(
        currentRanges,
        character
    );
    if (direction === 1) {
        for (let i = 0; i < currentRanges.length - 1; i++) {
            if (character > currentRanges[i].endCharacter
                && character < currentRanges[i + 1].startCharacter) {
                currentCellIndex = i;
                break;
            }
        }
    }
    if (currentCellIndex < 0) {
        return undefined;
    }

    let targetLineIndex = currentLineIndex;
    let targetCellIndex = currentCellIndex + direction;

    if (targetCellIndex < 0) {
        targetLineIndex--;
        if (targetLineIndex < 0) {
            return undefined;
        }

        targetCellIndex = getMarkdownTableCellRanges(
            lines[tableLines[targetLineIndex]]
        ).length - 1;
    } else if (targetCellIndex >= currentRanges.length) {
        targetLineIndex++;
        if (targetLineIndex >= tableLines.length) {
            return undefined;
        }

        targetCellIndex = 0;
    }

    return {
        lineIndex: tableLines[targetLineIndex],
        cellIndex: targetCellIndex
    };
}
