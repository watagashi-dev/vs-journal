import * as assert from 'assert';
import { getCodeFenceCompletionContext } from '../services/codeFenceOptions';
import { getHighlightLanguageCompletionItems } from '../services/highlightLanguageCompletion';

suite('Code Fence Options', () => {
    test('offers options after a language and excludes completed options', () => {
        const context = getCodeFenceCompletionContext(
            ['```typescript wrap '],
            0,
            '```typescript wrap '.length
        );

        assert.ok(context);
        assert.strictEqual(context.kind, 'option');
        assert.strictEqual(context.prefix, '');
        assert.deepStrictEqual(Array.from(context.usedOptions), ['wrap']);
    });

    test('keeps an incomplete option as the completion prefix', () => {
        const line = '~~~go no-';
        const context = getCodeFenceCompletionContext(
            [line],
            0,
            line.length
        );

        assert.ok(context);
        assert.strictEqual(context.kind, 'option');
        assert.strictEqual(context.prefix, 'no-');
    });

    test('offers matching language names after the first character', () => {
        const context = getCodeFenceCompletionContext(['```j'], 0, 4);

        assert.ok(context);
        assert.deepStrictEqual(context, {
            kind: 'language',
            prefix: 'j',
            suffixLength: 0
        });
        assert.deepStrictEqual(getHighlightLanguageCompletionItems(''), []);
        assert.ok(
            getHighlightLanguageCompletionItems(context.prefix)
                .some(language => language.id === 'javascript')
        );
        assert.ok(
            getHighlightLanguageCompletionItems('js')
                .some(language => language.id === 'js')
        );
    });

    test('replaces the complete language token when the cursor is inside it', () => {
        const context = getCodeFenceCompletionContext(
            ['```python'],
            0,
            5
        );

        assert.deepStrictEqual(context, {
            kind: 'language',
            prefix: 'py',
            suffixLength: 4
        });
    });

    test('does not offer options without a language or in a code block body', () => {
        assert.strictEqual(
            getCodeFenceCompletionContext(['``` '], 0, 4),
            undefined
        );
        assert.strictEqual(
            getCodeFenceCompletionContext(['```ts', 'const value = 1;'], 1, 5),
            undefined
        );
    });

    test('does not offer options on a closing fence', () => {
        assert.strictEqual(
            getCodeFenceCompletionContext(['```ts', '```'], 1, 3),
            undefined
        );
    });
});
