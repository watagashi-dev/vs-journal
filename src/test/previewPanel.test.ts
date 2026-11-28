import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { FileMeta } from '../models/FileMeta';
import {
    schedulePreviewRefresh,
    setExtensionContext,
    setPreviewState,
    updatePreviewPanel
} from '../preview/previewPanel';

suite('Preview Panel Tests', function () {
    this.timeout(15000);

    test('renders unsaved TextDocument content', async () => {
        const savedContent = '# Saved preview content';
        const unsavedContent = '# Unsaved preview marker';
        const document = await vscode.workspace.openTextDocument({
            language: 'markdown',
            content: savedContent
        });
        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            document.uri,
            new vscode.Range(
                document.positionAt(0),
                document.positionAt(document.getText().length)
            ),
            unsavedContent
        );
        await vscode.workspace.applyEdit(edit);

        assert.strictEqual(document.isDirty, true);

        const extensionPath = path.resolve(__dirname, '../..');
        setExtensionContext({ extensionPath } as vscode.ExtensionContext);
        const panel = {
            title: '',
            visible: true,
            webview: {
                cspSource: 'vscode-webview://test',
                html: '',
                asWebviewUri: (uri: vscode.Uri) => uri
            }
        } as unknown as vscode.WebviewPanel;
        const meta: FileMeta = {
            filePath: document.uri.fsPath,
            fileName: 'note.md',
            title: 'note',
            tags: [],
            headings: [],
            ctime: 0,
            mtime: 0,
            size: savedContent.length
        };
        setPreviewState(panel, {
            files: [meta],
            context: { kind: 'file' }
        });

        await updatePreviewPanel(panel, [meta]);

        assert.ok(panel.webview.html.includes('Unsaved preview marker'));
        assert.ok(!panel.webview.html.includes('Saved preview content'));

        const editedContent = '# Updated unsaved preview marker';
        const followUpEdit = new vscode.WorkspaceEdit();
        followUpEdit.replace(
            document.uri,
            new vscode.Range(
                document.positionAt(0),
                document.positionAt(document.getText().length)
            ),
            editedContent
        );
        await vscode.workspace.applyEdit(followUpEdit);
        schedulePreviewRefresh(panel, document.uri.fsPath);
        await new Promise(resolve => setTimeout(resolve, 300));

        assert.ok(panel.webview.html.includes('Updated unsaved preview marker'));
        assert.ok(!panel.webview.html.includes('Unsaved preview marker'));
    });
});
