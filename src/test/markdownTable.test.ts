
import * as assert from 'assert';
import {
    getMarkdownTableCellRanges,
    getMarkdownTableCellIndex,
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
});
