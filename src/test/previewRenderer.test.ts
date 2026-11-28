import * as assert from 'assert';
import * as vscode from 'vscode';
import { createMarkdownIt } from '../preview/previewRenderer';

function createRenderer(baseUri?: vscode.Uri) {
    const webview = {
        asWebviewUri: (uri: vscode.Uri) => uri
    } as vscode.Webview;

    return createMarkdownIt(webview, baseUri, {
        caseSensitive: true,
        highlightKeyword: undefined
    });
}

suite('Preview Renderer Tests', () => {
    test('preserves source lines and documented code-fence options', () => {
        const markdown = [
            '# Heading',
            '',
            '```typescript wrap linenumber notab',
            'const value = 1;',
            '```'
        ].join('\n');

        const html = createRenderer().render(markdown);

        assert.ok(html.includes('<h1 data-start-line="0"'));
        assert.ok(html.includes('data-start-line="2"'));
        assert.ok(html.includes('data-wrap="true"'));
        assert.ok(html.includes('data-linenumber="true"'));
        assert.ok(!html.includes('class="vjs-code-tab"'));
    });

    test('renders local link targets as decoded data-href values', () => {
        const html = createRenderer().render('[open](notes/a%20b.md)');

        assert.ok(html.includes('data-href="notes/a b.md"'));
        assert.ok(!html.includes('href="notes/a%20b.md"'));
    });

    test('applies comma-separated image options after the alt separator', () => {
        const baseUri = vscode.Uri.file('/notes/note.md');
        const html = createRenderer(baseUri).render(
            '![Screenshot|width=400,height=300](image.png)'
        );

        assert.ok(html.includes('alt="Screenshot"'));
        assert.ok(html.includes('width="400"'));
        assert.ok(html.includes('height="300"'));
    });
});
