import * as assert from 'assert';
import {
    createMarkdownTableInsertion,
    createMarkdownTableTemplate,
    parseMarkdownTableColumnCount
} from '../services/markdownTableInsertion';
import { isMarkdownTableLine } from '../services/markdownTable';

suite('Markdown Table Insertion Helpers', () => {
    test('generates a one-column table', () => {
        assert.strictEqual(
            createMarkdownTableTemplate(1),
            '|  |\n| --- |\n|  |'
        );
    });

    test('generates a three-column table', () => {
        assert.strictEqual(
            createMarkdownTableTemplate(3),
            '|  |  |  |\n| --- | --- | --- |\n|  |  |  |'
        );
    });

    test('generates a twenty-column table', () => {
        const table = createMarkdownTableTemplate(20).split('\n');
        assert.strictEqual((table[0].match(/\|/g) ?? []).length, 21);
        assert.strictEqual((table[1].match(/\|/g) ?? []).length, 21);
        assert.strictEqual((table[2].match(/\|/g) ?? []).length, 21);
    });

    test('accepts blank input as the default and validates integer bounds', () => {
        assert.strictEqual(parseMarkdownTableColumnCount(''), 3);
        assert.strictEqual(parseMarkdownTableColumnCount('  '), 3);
        assert.strictEqual(parseMarkdownTableColumnCount('1'), 1);
        assert.strictEqual(parseMarkdownTableColumnCount('20'), 20);
        for (const value of ['abc', '1.5', '0', '-1', '21']) {
            assert.strictEqual(parseMarkdownTableColumnCount(value), undefined);
        }
    });

    test('places the cursor at the first header cell and preserves EOL', () => {
        const insertion = createMarkdownTableInsertion(
            'before after',
            7,
            createMarkdownTableTemplate(3),
            '\r\n'
        );
        assert.strictEqual(
            insertion.text,
            '\r\n|  |  |  |\r\n| --- | --- | --- |\r\n|  |  |  |\r\n'
        );
        assert.strictEqual(insertion.cursorOffset, 4);
        assert.strictEqual(
            insertion.text.slice(insertion.cursorOffset),
            ' |  |  |\r\n| --- | --- | --- |\r\n|  |  |  |\r\n'
        );
    });

    test('inserts without extra newlines at an empty line', () => {
        const insertion = createMarkdownTableInsertion(
            '',
            0,
            createMarkdownTableTemplate(1),
            '\n'
        );
        assert.strictEqual(insertion.text, '|  |\n| --- |\n|  |');
        assert.strictEqual(insertion.cursorOffset, 2);
    });

    test('identifies an existing table at the cursor line', () => {
        const lines = ['| A | B |', '| --- | --- |', '|  |  |'];
        assert.strictEqual(isMarkdownTableLine(lines, 0), true);
        assert.strictEqual(isMarkdownTableLine(lines, 1), true);
        assert.strictEqual(isMarkdownTableLine(lines, 2), true);
        assert.strictEqual(isMarkdownTableLine(['plain text'], 0), false);
    });
});
