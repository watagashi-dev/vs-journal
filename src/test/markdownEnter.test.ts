import * as assert from 'assert';
import {
    getMarkdownEnterResult,
    getMarkdownListIndentEdit,
    getOrderedListNormalizeEdits,
    isMarkdownListLine
} from '../services/markdownEnter';

suite('Markdown Enter Helpers', () => {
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
