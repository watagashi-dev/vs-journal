import * as assert from 'assert';
import * as path from 'path';
import {
    clearCursorLine,
    getCursorLine,
    setCursorLine
} from '../state';

suite('Transient State Tests', () => {
    test('clearCursorLine removes the stored line for the file', () => {
        const filePath = path.resolve(__dirname, '../../package.json');

        setCursorLine(filePath, 17);
        assert.strictEqual(getCursorLine(filePath), 17);

        clearCursorLine(filePath);

        assert.strictEqual(getCursorLine(filePath), undefined);
    });
});
