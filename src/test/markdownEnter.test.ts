import * as assert from 'assert';
import {
    getMarkdownEnterResult,
    getMarkdownTableEnterResult,
    getMarkdownListIndentEdit,
    getOrderedListNormalizeEditsAfterOutdent,
    getOrderedListNormalizeTargetLine,
    getOrderedListNormalizeEdits,
    isMarkdownListLine
} from '../services/markdownEnter';

suite('Markdown Enter Helpers', () => {
    test('inserts an empty row after a middle data row and keeps the cell column', () => {
        const lines = [
            '| Name | Age | City |',
            '| --- | --- | --- |',
            '| Tanaka | 30 | Tokyo |',
            '| Sato | 25 | Osaka |',
            '| Suzuki | 40 | Nagoya |',
            ''
        ];
        const result = getMarkdownTableEnterResult(lines, 3, 10);

        assert.ok(result);
        assert.strictEqual(result.cursorLine, 4);
        assert.strictEqual(result.cursorCharacter, 4);
        assert.strictEqual(result.edits[0].text, '| | | |\n');
    });

    test('inserts after the first and middle data rows while preserving row text', () => {
        const lines = [
            '| A | B |', '| - | - |', '| one | two |', '| last | row |', ''
        ];

        assert.strictEqual(
            getMarkdownTableEnterResult(lines, 2, 4)?.cursorLine,
            3
        );
        assert.ok(getMarkdownTableEnterResult(lines, 3, 6));
        assert.strictEqual(lines[2], '| one | two |');
        assert.strictEqual(lines[3], '| last | row |');
    });

    test('exits the table only when Enter is at the end of the last row', () => {
        const lines = [
            '| A | B |', '| - | - |', '| one | two |', '| last | row |', ''
        ];

        assert.ok(getMarkdownTableEnterResult(lines, 3, 8));
        assert.strictEqual(
            getMarkdownTableEnterResult(lines, 3, lines[3].length),
            undefined
        );
    });

    test('inserts after the delimiter when Enter is in the header', () => {
        const result = getMarkdownTableEnterResult(
            ['| A | B |', '| - | - |', '| one | two |', ''],
            0,
            2
        );

        assert.ok(result);
        assert.strictEqual(result.cursorLine, 2);
        assert.strictEqual(result.edits[0].text, '| | |\n');
    });

    test('starts in the first cell when Enter is at the end of a table row', () => {
        const withOuterPipes = getMarkdownTableEnterResult(
            ['| A | B |', '| - | - |', '| one | two |', '| next | row |', ''],
            2,
            '| one | two |'.length
        );
        const withoutOuterPipes = getMarkdownTableEnterResult(
            ['A | B', '--- | ---', 'one | two', 'next | row', ''],
            2,
            'one | two'.length
        );

        assert.strictEqual(withOuterPipes?.cursorCharacter, 2);
        assert.strictEqual(withoutOuterPipes?.cursorCharacter, 0);
    });

    test('ignores delimiter rows and supports tables without outer pipes', () => {
        assert.strictEqual(
            getMarkdownTableEnterResult(
                ['| A | B |', '| - | - |', '| one | two |', ''],
                1,
                3
            ),
            undefined
        );
        const result = getMarkdownTableEnterResult(
            ['A | B', '--- | ---', 'one | two', 'more | data', ''],
            2,
            6
        );
        assert.ok(result);
        assert.strictEqual(result.edits[0].text, '  |  \n');
        assert.strictEqual(result.cursorCharacter, 3);
    });

    test('continues unordered lists', () => {
        assert.deepStrictEqual(
            getMarkdownEnterResult(['- item', ''], 1),
            {
                edits: [{
                    line: 1,
                    startCharacter: 0,
                    endCharacter: 0,
                    text: '- '
                }],
                cursorLine: 1,
                cursorCharacter: 2
            }
        );
    });

    test('increments ordered lists and preserves delimiter style', () => {
        const result = getMarkdownEnterResult(['009) item', ''], 1);

        assert.ok(result);
        assert.strictEqual(result.edits[0].text, '010) ');
        assert.strictEqual(result.cursorCharacter, 5);
    });

    test('renumbers following items in the same ordered list after insertion', () => {
        const result = getMarkdownEnterResult(
            ['1. first', '2. second', '', '3. third'],
            2
        );

        assert.ok(result);
        assert.deepStrictEqual(result.edits.slice(1), [
            { line: 3, startCharacter: 0, endCharacter: 1, text: '4' }
        ]);
    });

    test('renumbers following items when exiting an empty ordered-list item', () => {
        const result = getMarkdownEnterResult(
            ['1. first', '2. ', '', '3. third'],
            2
        );

        assert.ok(result);
        assert.deepStrictEqual(result.edits.slice(2), [
            { line: 3, startCharacter: 0, endCharacter: 1, text: '2' }
        ]);
    });

    test('does not renumber nested or separate ordered lists', () => {
        const nested = getMarkdownEnterResult(
            ['1. parent', '   1. nested', '   2. nested next', '   ', '2. sibling'],
            3
        );
        const separate = getMarkdownEnterResult(
            ['1. first', '', 'Paragraph', '', '2. separate', ''],
            5
        );

        assert.ok(nested);
        assert.strictEqual(nested.edits.length, 1);
        assert.ok(separate);
        assert.strictEqual(separate.edits.length, 1);
    });

    test('indents and outdents list lines by tab size', () => {
        assert.deepStrictEqual(
            getMarkdownListIndentEdit('  - item', 4, false),
            { startCharacter: 0, endCharacter: 0, text: '    ' }
        );
        assert.deepStrictEqual(
            getMarkdownListIndentEdit('      - item', 4, true),
            { startCharacter: 0, endCharacter: 4, text: '' }
        );
        assert.deepStrictEqual(
            getMarkdownListIndentEdit('2. nested item', 4, false),
            { startCharacter: 0, endCharacter: 1, text: '    1' }
        );
    });

    test('renumbers following ordered items after a list item is deleted', () => {
        assert.deepStrictEqual(
            getOrderedListNormalizeEdits(['1. first', '3. third', ''], 1),
            [{ line: 1, startCharacter: 0, endCharacter: 1, text: '2' }]
        );
        assert.deepStrictEqual(
            getOrderedListNormalizeEdits(['5. first', '7. third', ''], 1),
            [{ line: 1, startCharacter: 0, endCharacter: 1, text: '6' }]
        );
    });

    test('renumbers the parent list after indenting an item into a nested list', () => {
        assert.deepStrictEqual(
            getOrderedListNormalizeEdits(
                ['1. first', '2. second', '    1. nested', '4. fourth', ''],
                2,
                true
            ),
            [{ line: 3, startCharacter: 0, endCharacter: 1, text: '3' }]
        );
    });

    test('renumbers the outer list after outdenting an ordered item', () => {
        assert.deepStrictEqual(
            getOrderedListNormalizeEdits(
                ['1. first', '    1. nested', '3. third', ''],
                2,
                true
            ),
            [{ line: 2, startCharacter: 0, endCharacter: 1, text: '2' }]
        );
    });

    test('renumbers the nested list after outdenting an ordered item', () => {
        assert.deepStrictEqual(
            getOrderedListNormalizeEdits(
                ['1. first', '    1. nested', '    3. nested third', '2. second', ''],
                1
            ),
            [{ line: 2, startCharacter: 4, endCharacter: 5, text: '2' }]
        );
    });

    test('renumbers the remaining nested items after outdenting the first item', () => {
        assert.deepStrictEqual(
            getOrderedListNormalizeEditsAfterOutdent(
                ['1. first', '    1. nested', '    2. nested next', '    3. nested last', ''],
                1
            ),
            [
                { line: 2, startCharacter: 4, endCharacter: 5, text: '1' },
                { line: 3, startCharacter: 4, endCharacter: 5, text: '2' }
            ]
        );
    });

    test('uses the moved line as the normalization target after indenting', () => {
        assert.strictEqual(
            getOrderedListNormalizeTargetLine(1, 4, 'indent'),
            1
        );
    });

    test('uses the moved line as the normalization target after outdenting', () => {
        assert.strictEqual(
            getOrderedListNormalizeTargetLine(1, 4, 'outdent'),
            1
        );
    });

    test('normalizes the last line after indenting', () => {
        assert.strictEqual(
            getOrderedListNormalizeTargetLine(2, 3, 'indent'),
            2
        );
    });

    test('normalizes the last line after outdenting', () => {
        assert.strictEqual(
            getOrderedListNormalizeTargetLine(2, 3, 'outdent'),
            2
        );
    });

    test('recognizes list lines and ignores fenced code', () => {
        assert.strictEqual(isMarkdownListLine(['- item'], 0), true);
        assert.strictEqual(isMarkdownListLine(['```', '- item', '```'], 1), false);
    });

    test('starts a fresh unchecked task-list item', () => {
        const result = getMarkdownEnterResult(['- [x] done', ''], 1);

        assert.ok(result);
        assert.strictEqual(result.edits[0].text, '- [ ] ');
    });

    test('does not treat a checkbox-looking phrase as a task marker', () => {
        const result = getMarkdownEnterResult(['- inspect [x] in the log', ''], 1);

        assert.ok(result);
        assert.strictEqual(result.edits[0].text, '- ');
    });

    test('continues nested block quotes and list items', () => {
        const result = getMarkdownEnterResult(['> > - [ ] task', ''], 1);

        assert.ok(result);
        assert.strictEqual(result.edits[0].text, '> > - [ ] ');
    });

    test('continues standalone block quotes', () => {
        const result = getMarkdownEnterResult(['> quoted text', ''], 1);

        assert.ok(result);
        assert.strictEqual(result.edits[0].text, '> ');
    });

    test('removes an empty list item and exits the list', () => {
        const result = getMarkdownEnterResult(['- item', '- ', ''], 2);

        assert.ok(result);
        assert.deepStrictEqual(result.edits, [
            {
                line: 1,
                startCharacter: 0,
                endCharacter: 2,
                text: ''
            },
            {
                line: 2,
                startCharacter: 0,
                endCharacter: 0,
                text: ''
            }
        ]);
        assert.strictEqual(result.cursorCharacter, 0);
    });

    test('removes an empty quote and exits the quote', () => {
        const result = getMarkdownEnterResult(['> quoted text', '> ', ''], 2);

        assert.ok(result);
        assert.strictEqual(result.edits[0].line, 1);
        assert.strictEqual(result.edits[0].text, '');
    });

    test('does not continue list markers inside a fenced code block', () => {
        assert.strictEqual(
            getMarkdownEnterResult(['~~~markdown', '- item', ''], 2),
            undefined
        );
    });
});
