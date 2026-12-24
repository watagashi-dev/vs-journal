
import * as assert from 'assert';
import {
    getMarkdownTableCellRanges,
    getMarkdownTableCellIndex,
    getMarkdownTableCellPosition,
    isMarkdownTableLine
} from '../services/markdownTable';

suite('Markdown Table Helpers', () => {
    test('recognizes header, delimiter, and data rows', () => {
        const lines = [
            '| Name | Age |',
            '| --- | ---: |',
            '| Alice | 30 |'
        ];

        assert.strictEqual(isMarkdownTableLine(lines, 0), true);
        assert.strictEqual(isMarkdownTableLine(lines, 1), true);
        assert.strictEqual(isMarkdownTableLine(lines, 2), true);
    });

    test('recognizes a table without outer pipes', () => {
        const lines = [
            'Name | Age',
            '--- | ---',
            'Alice | 30'
        ];

        assert.strictEqual(isMarkdownTableLine(lines, 0), true);
        assert.strictEqual(isMarkdownTableLine(lines, 2), true);
    });

    test('recognizes a table with only header and delimiter rows', () => {
        const lines = [
            '| Name | Age |',
            '| --- | --- |'
        ];

        assert.strictEqual(isMarkdownTableLine(lines, 0), true);
        assert.strictEqual(isMarkdownTableLine(lines, 1), true);
    });

    test('does not recognize lines outside a table', () => {
        const lines = [
            'Normal text',
            '| Name | Age |',
            '| --- | --- |',
            '| Alice | 30 |',
            '',
            'More text'
        ];

        assert.strictEqual(isMarkdownTableLine(lines, 0), false);
        assert.strictEqual(isMarkdownTableLine(lines, 4), false);
        assert.strictEqual(isMarkdownTableLine(lines, 5), false);
    });

    test('does not recognize pipes inside fenced code blocks', () => {
        const lines = [
            '```markdown',
            '| Name | Age |',
            '| --- | --- |',
            '| Alice | 30 |',
            '```'
        ];

        assert.strictEqual(isMarkdownTableLine(lines, 1), false);
        assert.strictEqual(isMarkdownTableLine(lines, 2), false);
    });

    test('recognizes escaped pipes as cell content', () => {
        const lines = [
            '| Name | Description |',
            '| --- | --- |',
            '| Alice | A \\| B |'
        ];

        assert.strictEqual(isMarkdownTableLine(lines, 2), true);
    });


    test('gets cell ranges from a table row', () => {
        const line = '| Apple | Banana | Cherry |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.deepStrictEqual(
            ranges.map(range => line.slice(
                range.startCharacter,
                range.endCharacter
            )),
            ['Apple', 'Banana', 'Cherry']
        );
    });

    test('gets cell ranges without outer pipes', () => {
        const line = 'Name | Age | City';
        const ranges = getMarkdownTableCellRanges(line);

        assert.deepStrictEqual(
            ranges.map(range => line.slice(
                range.startCharacter,
                range.endCharacter
            )),
            ['Name', 'Age', 'City']
        );
    });

    test('preserves empty cells', () => {
        const line = '| Apple |  | Cherry |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.deepStrictEqual(
            ranges.map(range => line.slice(
                range.startCharacter,
                range.endCharacter
            )),
            ['Apple', '', 'Cherry']
        );
    });

    test('does not split escaped pipes', () => {
        const line = '| A \\| B | C |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.deepStrictEqual(
            ranges.map(range => line.slice(
                range.startCharacter,
                range.endCharacter
            )),
            ['A \\| B', 'C']
        );
    });

    test('does not split pipes inside inline code', () => {
        const line = '| `A | B` | C |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.deepStrictEqual(
            ranges.map(range => line.slice(
                range.startCharacter,
                range.endCharacter
            )),
            ['`A | B`', 'C']
        );
    });

    test('gets the cell index from cursor position', () => {
        const line = '| Apple | Banana | Cherry |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.strictEqual(
            getMarkdownTableCellIndex(ranges, 3),
            0
        );
        assert.strictEqual(
            getMarkdownTableCellIndex(ranges, 12),
            1
        );
        assert.strictEqual(
            getMarkdownTableCellIndex(ranges, 22),
            2
        );
    });

    test('uses the right cell at a cell boundary', () => {
        const line = '| Apple | Banana |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.strictEqual(
            getMarkdownTableCellIndex(ranges, 8),
            1
        );
    });

    test('keeps a caret after typed text in the same cell', () => {
        const line = '| aaa | | |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.strictEqual(
            getMarkdownTableCellIndex(ranges, 4),
            0
        );
    });

    test('gets the same cell for cursor positions at its start, middle, and end', () => {
        const line = '| Apple | Banana |';
        const ranges = getMarkdownTableCellRanges(line);

        for (const character of [2, 4, 7]) {
            assert.strictEqual(
                getMarkdownTableCellIndex(ranges, character),
                0
            );
        }
    });

    test('assigns the position after a cell separator to the following cell', () => {
        const line = '| a | b | |';
        const ranges = getMarkdownTableCellRanges(line);

        assert.strictEqual(
            getMarkdownTableCellIndex(ranges, 5),
            1
        );
    });

    test('navigates between cells in both directions from any cursor position', () => {
        const lines = ['| Apple | Banana | Cherry |'];
        const tableLines = [0];

        for (const character of [2, 4, 7]) {
            assert.deepStrictEqual(
                getMarkdownTableCellPosition(
                    lines,
                    tableLines,
                    0,
                    character,
                    1
                ),
                { lineIndex: 0, cellIndex: 1 }
            );
        }

        assert.deepStrictEqual(
            getMarkdownTableCellPosition(
                lines,
                tableLines,
                0,
                13,
                -1
            ),
            { lineIndex: 0, cellIndex: 0 }
        );
    });

    test('moves between data rows and appends only from the last cell', () => {
        const lines = [
            '| A | B |',
            '| - | - |',
            '| one | two |',
            '| three | four |'
        ];
        const tableLines = [0, 2, 3];

        assert.deepStrictEqual(
            getMarkdownTableCellPosition(lines, tableLines, 2, 6, 1),
            { lineIndex: 2, cellIndex: 1 }
        );
        assert.deepStrictEqual(
            getMarkdownTableCellPosition(lines, tableLines, 3, 10, -1),
            { lineIndex: 3, cellIndex: 0 }
        );
        assert.strictEqual(
            getMarkdownTableCellPosition(lines, tableLines, 3, 10, 1),
            undefined
        );
    });

    test('does nothing before the first cell and preserves cell contents', () => {
        const lines = ['| Apple | Banana |'];
        const before = lines.join('\n');
        const tableLines = [0];
        const target = getMarkdownTableCellPosition(
            lines,
            tableLines,
            0,
            3,
            -1
        );

        assert.strictEqual(target, undefined);
        assert.strictEqual(lines.join('\n'), before);
    });
});
